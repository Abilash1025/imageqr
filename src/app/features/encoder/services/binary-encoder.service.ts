import { Injectable } from '@angular/core';
import { zlibSync } from 'fflate';
import {
  BinaryEncoderConfig,
  MAX_QR_COUNT
} from '../../../core/models/encoder-config.model';
import {
  BinaryQRPayload,
  EncodeProgress,
  PROTOCOL_APP_ID,
  PROTOCOL_VERSION
} from '../../../core/models/qr-payload.model';
import { IntegrityService } from '../../../core/services/integrity.service';
import {
  estimateBinaryDataChunkBudget,
  estimateBinaryMetaOverhead,
  maxSafeQrTextChars,
  recommendChunkSize
} from '../../../core/protocol/qr-capacity';
import { serializeToQrText } from '../../../core/protocol/payload-serializer';
import { crc32Hex, splitBytes } from '../../../shared/utils/binary.util';
import { createSessionId } from '../../../shared/utils/file.util';
import { fitImageBytesToBudget } from '../../../shared/utils/image-fit.util';

export interface BinaryEncodeInput {
  file: File;
  bytes: Uint8Array;
  config: BinaryEncoderConfig;
}

export interface BinaryEncodeOutput {
  sessionId: string;
  payloads: BinaryQRPayload[];
  fileHash: string;
  compressionEnabled: boolean;
  originalSize: number;
  encodedSize: number;
  chunkCount: number;
  qualityNotes: string[];
  encodedFileName: string;
  encodedMimeType: string;
  fittedPreviewUrl?: string;
  fittedWidth?: number;
  fittedHeight?: number;
}

@Injectable({ providedIn: 'root' })
export class BinaryEncoderService {
  constructor(private readonly integrity: IntegrityService) {}

  resolveChunkSize(fileName: string, mimeType: string, config: BinaryEncoderConfig): number {
    const overhead = estimateBinaryMetaOverhead(fileName, mimeType);
    const recommended = recommendChunkSize(config.errorCorrection, overhead);
    const requested = config.chunkSize > 0 ? config.chunkSize : recommended;
    return Math.min(requested, recommended);
  }

  private clampMaxQr(config: BinaryEncoderConfig): number {
    return Math.min(MAX_QR_COUNT, Math.max(1, config.maxQrCount || MAX_QR_COUNT));
  }

  /** Approximate total payload budget across maxQr codes with compact follow-up chunks. */
  private estimateTotalBudget(
    fileName: string,
    mimeType: string,
    config: BinaryEncoderConfig,
    maxQr: number
  ): number {
    const first = estimateBinaryDataChunkBudget(config.errorCorrection, fileName, mimeType, true);
    const rest = estimateBinaryDataChunkBudget(config.errorCorrection, fileName, mimeType, false);
    if (maxQr <= 1) {
      return first;
    }
    return first + rest * (maxQr - 1);
  }

  async encode(
    input: BinaryEncodeInput,
    onProgress?: (progress: EncodeProgress) => void,
    shouldCancel?: () => boolean
  ): Promise<BinaryEncodeOutput> {
    if (input.bytes.length === 0) {
      throw new Error('Cannot encode an empty file.');
    }

    const maxQr = this.clampMaxQr(input.config);
    const qualityNotes: string[] = [];

    let sourceBytes = input.bytes;
    let encodedFileName = input.file.name;
    let encodedMimeType = input.file.type || 'application/octet-stream';
    let fittedPreviewUrl: string | undefined;
    let fittedWidth: number | undefined;
    let fittedHeight: number | undefined;

    const budget = this.estimateTotalBudget(
      encodedFileName,
      encodedMimeType,
      input.config,
      maxQr
    );

    onProgress?.({
      phase: 'prepare',
      current: 0,
      total: 1,
      message: 'Preparing image for QR budget…'
    });

    let working = sourceBytes;
    let compressed = false;
    if (input.config.compressionEnabled) {
      const compressedBytes = zlibSync(sourceBytes, { level: 9 });
      if (compressedBytes.length < sourceBytes.length) {
        working = compressedBytes;
        compressed = true;
      }
    }

    const firstChunkBudget = estimateBinaryDataChunkBudget(
      input.config.errorCorrection,
      encodedFileName,
      encodedMimeType,
      true
    );
    const neededProbe = Math.ceil(working.length / Math.max(1, firstChunkBudget));

    if (neededProbe > maxQr) {
      if (!input.config.autoFitToMaxQr) {
        throw new Error(
          `This file needs about ${neededProbe} QR codes, but the max is ${maxQr}. Enable Auto-fit or raise Max QR codes.`
        );
      }

      onProgress?.({
        phase: 'fit',
        current: 0,
        total: 1,
        message: `Fitting image into max ${maxQr} QR codes…`
      });

      // Target slightly under the real split capacity so chunk count never exceeds maxQr.
      let fitTarget = Math.max(800, Math.floor(budget * 0.82));
      let fitted = await fitImageBytesToBudget(input.file, fitTarget, {
        minEdgePx: Math.min(180, input.config.minFitEdgePx || 220)
      });

      for (let attempt = 0; attempt < 4; attempt++) {
        let trial = fitted.bytes;
        if (input.config.compressionEnabled) {
          const compressedBytes = zlibSync(fitted.bytes, { level: 9 });
          if (compressedBytes.length < trial.length) {
            trial = compressedBytes;
          }
        }
        const follow = estimateBinaryDataChunkBudget(
          input.config.errorCorrection,
          fitted.fileName,
          fitted.mimeType,
          false
        );
        const resolved = this.resolveChunkSize(fitted.fileName, fitted.mimeType, input.config);
        const trialChunks = Math.ceil(trial.length / Math.max(1, Math.min(resolved, follow)));
        if (trialChunks <= maxQr) {
          break;
        }
        fitTarget = Math.floor(fitTarget * 0.78);
        fitted = await fitImageBytesToBudget(input.file, fitTarget, {
          minEdgePx: 120
        });
      }

      sourceBytes = fitted.bytes;
      encodedFileName = fitted.fileName;
      encodedMimeType = fitted.mimeType;
      fittedWidth = fitted.width;
      fittedHeight = fitted.height;
      const previewCopy = new Uint8Array(fitted.bytes.byteLength);
      previewCopy.set(fitted.bytes);
      fittedPreviewUrl = URL.createObjectURL(new Blob([previewCopy], { type: fitted.mimeType }));
      qualityNotes.push(...fitted.notes);
      qualityNotes.push(
        `Binary mode encodes a fitted image so reconstruction stays complete within ${maxQr} QR codes.`
      );

      working = sourceBytes;
      compressed = false;
      if (input.config.compressionEnabled) {
        const compressedBytes = zlibSync(sourceBytes, { level: 9 });
        if (compressedBytes.length < sourceBytes.length) {
          working = compressedBytes;
          compressed = true;
          qualityNotes.push(
            `Compression reduced fitted payload from ${sourceBytes.length} to ${compressedBytes.length} bytes.`
          );
        }
      }
    } else if (compressed) {
      qualityNotes.push(
        `Compression reduced payload from ${sourceBytes.length} to ${working.length} bytes.`
      );
    }

    onProgress?.({
      phase: 'hash',
      current: 0,
      total: 1,
      message: 'Calculating SHA-256 hash…'
    });
    const fileHash = await this.integrity.sha256Hex(sourceBytes);

    // Use compact follow-up chunk capacity for splitting.
    const followBudget = estimateBinaryDataChunkBudget(
      input.config.errorCorrection,
      encodedFileName,
      encodedMimeType,
      false
    );
    const chunkSize = Math.min(
      this.resolveChunkSize(encodedFileName, encodedMimeType, input.config),
      followBudget
    );

    const chunks = splitBytes(working, chunkSize);
    if (chunks.length === 0) {
      throw new Error('No chunks were produced from the file.');
    }
    if (chunks.length > maxQr) {
      throw new Error(
        `Encoding would produce ${chunks.length} QR codes, which exceeds the max of ${maxQr}. Raise Max QR codes.`
      );
    }

    qualityNotes.push(`Generating ${chunks.length} of max ${maxQr} QR codes.`);

    const sessionId = createSessionId();
    const payloads: BinaryQRPayload[] = [];

    for (let i = 0; i < chunks.length; i++) {
      if (shouldCancel?.()) {
        throw new Error('Encoding was cancelled.');
      }
      const chunk = chunks[i];
      const payload: BinaryQRPayload = {
        version: PROTOCOL_VERSION,
        appId: PROTOCOL_APP_ID,
        type: 'BINARY',
        sessionId,
        index: i,
        total: chunks.length,
        data: chunk,
        checksum: crc32Hex(chunk),
        meta: {
          fileName: encodedFileName,
          mimeType: encodedMimeType,
          originalSize: sourceBytes.length,
          fileHash,
          compressed,
          uncompressedSize: sourceBytes.length
        }
      };

      const wire = serializeToQrText(payload);
      const maxChars = maxSafeQrTextChars(input.config.errorCorrection);
      if (wire.length > maxChars) {
        throw new Error(
          `Chunk ${i + 1} is ${wire.length} chars (safe limit ${maxChars}). Raise Max QR codes or lower image size.`
        );
      }

      payloads.push(payload);
      onProgress?.({
        phase: 'chunk',
        current: i + 1,
        total: chunks.length,
        message: `Prepared chunk ${i + 1} of ${chunks.length}`
      });
      await new Promise((r) => setTimeout(r, 0));
    }

    return {
      sessionId,
      payloads,
      fileHash,
      compressionEnabled: compressed,
      originalSize: input.file.size,
      encodedSize: working.length,
      chunkCount: chunks.length,
      qualityNotes,
      encodedFileName,
      encodedMimeType,
      fittedPreviewUrl,
      fittedWidth,
      fittedHeight
    };
  }
}
