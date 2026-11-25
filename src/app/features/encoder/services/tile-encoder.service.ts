import { Injectable } from '@angular/core';
import {
  MAX_QR_COUNT,
  TileEncoderConfig
} from '../../../core/models/encoder-config.model';
import {
  EncodeProgress,
  PROTOCOL_APP_ID,
  PROTOCOL_VERSION,
  TileQRPayload
} from '../../../core/models/qr-payload.model';
import { maxSafeQrTextChars } from '../../../core/protocol/qr-capacity';
import { serializeToQrText } from '../../../core/protocol/payload-serializer';
import { crc32Hex } from '../../../shared/utils/binary.util';
import { createSessionId } from '../../../shared/utils/file.util';
import {
  canvasToBlob,
  computeTileRects,
  loadImageFromFile
} from '../../../shared/utils/image.util';

export interface TileEncodeInput {
  file: File;
  config: TileEncoderConfig;
}

export interface TileEncodeOutput {
  sessionId: string;
  payloads: TileQRPayload[];
  width: number;
  height: number;
  tileCount: number;
  qrCount: number;
  qualityNotes: string[];
}

@Injectable({ providedIn: 'root' })
export class TileEncoderService {
  private clampMaxQr(config: TileEncoderConfig): number {
    return Math.min(MAX_QR_COUNT, Math.max(1, config.maxQrCount || MAX_QR_COUNT));
  }

  private async exportTileBytes(
    sourceCanvas: HTMLCanvasElement,
    rect: { x: number; y: number; width: number; height: number },
    outW: number,
    outH: number,
    quality: number
  ): Promise<Uint8Array> {
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = Math.max(1, outW);
    tileCanvas.height = Math.max(1, outH);
    const tileCtx = tileCanvas.getContext('2d');
    if (!tileCtx) {
      throw new Error('Unable to create tile canvas.');
    }
    tileCtx.imageSmoothingEnabled = true;
    tileCtx.imageSmoothingQuality = 'high';
    tileCtx.drawImage(
      sourceCanvas,
      rect.x,
      rect.y,
      rect.width,
      rect.height,
      0,
      0,
      tileCanvas.width,
      tileCanvas.height
    );
    const blob = await canvasToBlob(tileCanvas, 'image/jpeg', quality);
    return new Uint8Array(await blob.arrayBuffer());
  }

  private async fitTileToSingleQr(
    sourceCanvas: HTMLCanvasElement,
    rect: { x: number; y: number; width: number; height: number },
    startQuality: number,
    sessionId: string,
    metaBase: TileQRPayload['meta']
  ): Promise<{ bytes: Uint8Array; width: number; height: number; quality: number; notes: string[] }> {
    const notes: string[] = [];
    const maxChars = maxSafeQrTextChars('L');
    let quality = Math.min(startQuality, 0.85);
    let scale = 1;
    let bestWire = Number.POSITIVE_INFINITY;

    for (let attempt = 0; attempt < 18; attempt++) {
      const outW = Math.max(8, Math.round(rect.width * scale));
      const outH = Math.max(8, Math.round(rect.height * scale));
      const bytes = await this.exportTileBytes(sourceCanvas, rect, outW, outH, quality);

      const probe: TileQRPayload = {
        version: PROTOCOL_VERSION,
        appId: PROTOCOL_APP_ID,
        type: 'TILE',
        sessionId,
        index: 0,
        total: 1,
        data: bytes,
        checksum: crc32Hex(bytes),
        meta: {
          ...metaBase,
          fileName: metaBase.fileName.slice(0, 24),
          tileWidth: outW,
          tileHeight: outH,
          tileFormat: 'image/jpeg',
          quality,
          partIndex: 0,
          totalParts: 1
        }
      };

      const wire = serializeToQrText(probe);
      bestWire = Math.min(bestWire, wire.length);
      if (wire.length <= maxChars) {
        if (scale < 1 || quality < startQuality) {
          notes.push(
            `Tile ${metaBase.tileId}: ${outW}×${outH} @ ${Math.round(quality * 100)}% JPEG (${wire.length} chars).`
          );
        }
        return { bytes, width: outW, height: outH, quality, notes };
      }

      if (quality > 0.3) {
        quality = Math.max(0.25, quality - 0.08);
      } else {
        scale = Math.max(0.12, scale * 0.72);
        quality = 0.5;
      }
    }

    throw new Error(
      `Tile ${metaBase.tileId} could not fit one QR (best ${bestWire} chars, limit ${maxChars}).`
    );
  }

  async encode(
    input: TileEncodeInput,
    onProgress?: (progress: EncodeProgress) => void,
    shouldCancel?: () => boolean
  ): Promise<TileEncodeOutput> {
    const maxQr = this.clampMaxQr(input.config);
    let { rows, columns } = input.config;

    if (rows < 1 || columns < 1) {
      throw new Error('Rows and columns must be at least 1.');
    }

    if (rows * columns > maxQr) {
      columns = Math.min(columns, maxQr);
      rows = Math.max(1, Math.floor(maxQr / columns));
      if (rows * columns > maxQr) {
        columns = maxQr;
        rows = 1;
      }
    }

    onProgress?.({
      phase: 'load',
      current: 0,
      total: 1,
      message: 'Loading image into canvas…'
    });

    const loaded = await loadImageFromFile(input.file);
    const qualityNotes: string[] = [];

    if (rows !== input.config.rows || columns !== input.config.columns) {
      qualityNotes.push(
        `Grid adjusted to ${rows}×${columns} so tile count stays within max ${maxQr} QR codes.`
      );
    }

    try {
      const { width, height, image } = loaded;

      // Build a working canvas sized so the full portrait stays complete and each
      // tile can fit a scannable QR without extreme crushing.
      const targetTileEdge = Math.min(Math.max(input.config.maxTileEdgePx, 96), 180);
      const aspect = width / Math.max(1, height);
      let workW = columns * targetTileEdge;
      let workH = Math.max(rows * 80, Math.round(workW / aspect));
      if (workH / rows > targetTileEdge * 1.4) {
        workH = rows * targetTileEdge;
        workW = Math.max(columns * 80, Math.round(workH * aspect));
      }
      // Never upscale beyond original.
      const down = Math.min(1, workW / width, workH / height);
      workW = Math.max(columns * 48, Math.round(width * down));
      workH = Math.max(rows * 48, Math.round(height * down));

      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = workW;
      sourceCanvas.height = workH;
      const sourceCtx = sourceCanvas.getContext('2d');
      if (!sourceCtx) {
        throw new Error('Canvas is not available in this browser.');
      }
      sourceCtx.imageSmoothingEnabled = true;
      sourceCtx.imageSmoothingQuality = 'high';
      sourceCtx.drawImage(image, 0, 0, workW, workH);

      qualityNotes.push(
        `Working canvas ${workW}×${workH} (from ${width}×${height}) so reconstruction stays a complete full-frame image.`
      );

      const rects = computeTileRects(workW, workH, rows, columns);
      const sessionId = createSessionId();
      const payloads: TileQRPayload[] = [];

      for (let t = 0; t < rects.length; t++) {
        if (shouldCancel?.()) {
          throw new Error('Encoding was cancelled.');
        }

        const rect = rects[t];
        const fitted = await this.fitTileToSingleQr(
          sourceCanvas,
          rect,
          input.config.jpegQuality,
          sessionId,
          {
            fileName: input.file.name,
            mimeType: input.file.type || 'image/jpeg',
            imageWidth: workW,
            imageHeight: workH,
            rows,
            columns,
            tileId: rect.tileId,
            tileRow: rect.row,
            tileColumn: rect.column,
            tileWidth: rect.width,
            tileHeight: rect.height,
            tileFormat: 'image/jpeg',
            quality: input.config.jpegQuality,
            partIndex: 0,
            totalParts: 1
          }
        );
        qualityNotes.push(...fitted.notes);

        payloads.push({
          version: PROTOCOL_VERSION,
          appId: PROTOCOL_APP_ID,
          type: 'TILE',
          sessionId,
          index: t,
          total: rects.length,
          data: fitted.bytes,
          checksum: crc32Hex(fitted.bytes),
          meta: {
            fileName: input.file.name,
            mimeType: input.file.type || 'image/jpeg',
            imageWidth: workW,
            imageHeight: workH,
            rows,
            columns,
            tileId: rect.tileId,
            tileRow: rect.row,
            tileColumn: rect.column,
            tileWidth: fitted.width,
            tileHeight: fitted.height,
            tileFormat: 'image/jpeg',
            quality: fitted.quality,
            partIndex: 0,
            totalParts: 1
          }
        });

        onProgress?.({
          phase: 'tile',
          current: t + 1,
          total: rects.length,
          message: `Encoded tile ${t + 1} of ${rects.length}`
        });
        await new Promise((r) => setTimeout(r, 0));
      }

      if (payloads.length > maxQr) {
        throw new Error(
          `Tile encoding produced ${payloads.length} QR codes, exceeding max ${maxQr}.`
        );
      }

      payloads.forEach((p, i) => {
        p.index = i;
        p.total = payloads.length;
      });

      qualityNotes.push(`Generated ${payloads.length} of max ${maxQr} QR codes.`);

      return {
        sessionId,
        payloads,
        width: workW,
        height: workH,
        tileCount: rects.length,
        qrCount: payloads.length,
        qualityNotes
      };
    } finally {
      URL.revokeObjectURL(loaded.objectUrl);
    }
  }
}
