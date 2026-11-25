import { Injectable } from '@angular/core';
import { unzlibSync } from 'fflate';
import { BinaryQRPayload } from '../../../core/models/qr-payload.model';
import { ReconstructionResult } from '../../../core/models/reconstruction-result.model';
import { IntegrityService } from '../../../core/services/integrity.service';
import { concatUint8, crc32Hex } from '../../../shared/utils/binary.util';

@Injectable({ providedIn: 'root' })
export class BinaryReconstructionService {
  constructor(private readonly integrity: IntegrityService) {}

  async reconstruct(payloads: BinaryQRPayload[]): Promise<ReconstructionResult> {
    if (payloads.length === 0) {
      return this.fail('No binary payloads provided.');
    }

    const sorted = [...payloads].sort((a, b) => a.index - b.index);
    const total = sorted[0].total;
    const metaCarrier = sorted.find((p) => p.index === 0 && !!p.meta.fileHash) ?? sorted.find((p) => !!p.meta.fileHash);
    if (!metaCarrier?.meta.fileHash) {
      return this.fail('Missing QR #1 metadata chunk. Re-upload the first generated QR code.');
    }
    const meta = metaCarrier.meta;

    if (sorted.length !== total) {
      return this.fail(`Expected ${total} chunks but received ${sorted.length}.`);
    }

    for (let i = 0; i < sorted.length; i++) {
      const payload = sorted[i];
      if (payload.index !== i) {
        return this.fail(`Chunk sequence gap at index ${i}.`);
      }
      if (payload.sessionId !== sorted[0].sessionId) {
        return this.fail('Mixed session IDs in binary payloads.');
      }
      if (payload.type !== 'BINARY') {
        return this.fail('Non-binary payload found in binary reconstruction.');
      }
      if (crc32Hex(payload.data) !== payload.checksum) {
        return this.fail(`Checksum failed for chunk ${i + 1}.`);
      }
      if (payload.meta.fileHash && payload.meta.fileHash !== meta.fileHash) {
        return this.fail('Inconsistent file hash metadata across chunks.');
      }
    }

    let combined = concatUint8(sorted.map((p) => p.data));

    try {
      if (meta.compressed) {
        combined = unzlibSync(combined);
      }
    } catch {
      return this.fail('Failed to decompress reconstructed data.');
    }

    if (meta.uncompressedSize && combined.length !== meta.uncompressedSize) {
      return this.fail(
        `Reconstructed size ${combined.length} does not match expected ${meta.uncompressedSize}.`
      );
    }

    const actualHash = await this.integrity.sha256Hex(combined);
    const integrityVerified = actualHash.toLowerCase() === meta.fileHash.toLowerCase();
    if (!integrityVerified) {
      return {
        success: false,
        integrityVerified: false,
        exactByteMatch: false,
        mode: 'BINARY',
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        fileSize: combined.length,
        expectedHash: meta.fileHash,
        actualHash,
        errorMessage: 'SHA-256 hash mismatch. The reconstructed file does not match the original.'
      };
    }

    const copy = new Uint8Array(combined.byteLength);
    copy.set(combined);
    const blob = new Blob([copy], { type: meta.mimeType });
    const previewUrl = URL.createObjectURL(blob);

    return {
      success: true,
      integrityVerified: true,
      exactByteMatch: true,
      mode: 'BINARY',
      fileName: meta.fileName,
      mimeType: meta.mimeType,
      fileSize: combined.length,
      blob,
      previewUrl,
      expectedHash: meta.fileHash,
      actualHash,
      compressionApplied: meta.compressed,
      qualityNotes: meta.compressed
        ? ['Data was zlib-compressed during encoding and successfully decompressed.']
        : []
    };
  }

  private fail(message: string): ReconstructionResult {
    return {
      success: false,
      integrityVerified: false,
      exactByteMatch: false,
      mode: 'BINARY',
      fileName: '',
      mimeType: '',
      fileSize: 0,
      errorMessage: message
    };
  }
}
