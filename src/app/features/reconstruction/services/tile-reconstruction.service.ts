import { Injectable } from '@angular/core';
import { TileQRPayload } from '../../../core/models/qr-payload.model';
import { ReconstructionResult } from '../../../core/models/reconstruction-result.model';
import { concatUint8, crc32Hex } from '../../../shared/utils/binary.util';
import { canvasToBlob, loadImageFromBlob } from '../../../shared/utils/image.util';

@Injectable({ providedIn: 'root' })
export class TileReconstructionService {
  async reconstruct(
    payloads: TileQRPayload[],
    options?: { allowIncomplete?: boolean }
  ): Promise<ReconstructionResult> {
    if (payloads.length === 0) {
      return this.fail('No tile payloads provided.');
    }

    const sorted = [...payloads].sort((a, b) => a.index - b.index);
    const meta0 = sorted[0].meta;
    const sessionId = sorted[0].sessionId;
    const qualityNotes: string[] = [
      'Tile mode produces a visual reconstruction. Byte-for-byte SHA-256 match with the original file is not expected when JPEG compression or tile resizing was used.'
    ];

    for (const payload of sorted) {
      if (payload.sessionId !== sessionId) {
        return this.fail('Mixed session IDs in tile payloads.');
      }
      if (payload.type !== 'TILE') {
        return this.fail('Non-tile payload found in tile reconstruction.');
      }
      if (crc32Hex(payload.data) !== payload.checksum) {
        return this.fail(`Checksum failed for QR index ${payload.index + 1}.`);
      }
    }

    const byTile = new Map<number, TileQRPayload[]>();
    for (const payload of sorted) {
      const list = byTile.get(payload.meta.tileId) ?? [];
      list.push(payload);
      byTile.set(payload.meta.tileId, list);
    }

    const expectedTiles = meta0.rows * meta0.columns;
    const missingTiles: number[] = [];
    for (let tileId = 0; tileId < expectedTiles; tileId++) {
      const parts = byTile.get(tileId);
      if (!parts || parts.length === 0) {
        missingTiles.push(tileId);
        continue;
      }
      const totalParts = parts[0].meta.totalParts;
      if (parts.length !== totalParts && !options?.allowIncomplete) {
        return this.fail(
          `Tile ${tileId} is missing secondary chunks (have ${parts.length}, need ${totalParts}).`
        );
      }
    }

    if (missingTiles.length && !options?.allowIncomplete) {
      return this.fail(
        `Missing tiles: ${missingTiles.map((n) => String(n).padStart(3, '0')).join(', ')}`
      );
    }

    if (missingTiles.length) {
      qualityNotes.push(
        `Incomplete preview: missing tiles ${missingTiles.map((n) => String(n).padStart(3, '0')).join(', ')}.`
      );
    }

    const canvas = document.createElement('canvas');
    canvas.width = meta0.imageWidth;
    canvas.height = meta0.imageHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return this.fail('Canvas is not available.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#f4efe4';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const [tileId, parts] of byTile.entries()) {
      const ordered = [...parts].sort((a, b) => a.meta.partIndex - b.meta.partIndex);
      const totalParts = ordered[0].meta.totalParts;
      if (ordered.length !== totalParts) {
        continue;
      }
      for (let i = 0; i < ordered.length; i++) {
        if (ordered[i].meta.partIndex !== i) {
          return this.fail(`Tile ${tileId} has a secondary chunk sequence gap.`);
        }
      }

      const bytes = concatUint8(ordered.map((p) => p.data));
      const tileMeta = ordered[0].meta;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: tileMeta.tileFormat });
      try {
        const image = await loadImageFromBlob(blob);
        const cellW = Math.floor(meta0.imageWidth / meta0.columns);
        const cellH = Math.floor(meta0.imageHeight / meta0.rows);
        // Use exact rect math consistent with encoder
        const x = Math.floor((tileMeta.tileColumn * meta0.imageWidth) / meta0.columns);
        const xNext = Math.floor(((tileMeta.tileColumn + 1) * meta0.imageWidth) / meta0.columns);
        const y = Math.floor((tileMeta.tileRow * meta0.imageHeight) / meta0.rows);
        const yNext = Math.floor(((tileMeta.tileRow + 1) * meta0.imageHeight) / meta0.rows);
        const destW = Math.max(1, xNext - x);
        const destH = Math.max(1, yNext - y);
        ctx.drawImage(image, x, y, destW, destH);
        void cellW;
        void cellH;
      } catch {
        return this.fail(`Failed to decode image data for tile ${tileId}.`);
      }
    }

    const exportType = meta0.mimeType.startsWith('image/') ? meta0.mimeType : 'image/png';
    const blob = await canvasToBlob(
      canvas,
      exportType === 'image/jpeg' ? 'image/jpeg' : 'image/png',
      exportType === 'image/jpeg' ? 0.92 : undefined
    );
    const previewUrl = URL.createObjectURL(blob);

    return {
      success: missingTiles.length === 0,
      integrityVerified: false,
      exactByteMatch: false,
      mode: 'TILE',
      fileName: this.reconstructedName(meta0.fileName, exportType),
      mimeType: blob.type,
      fileSize: blob.size,
      width: meta0.imageWidth,
      height: meta0.imageHeight,
      blob,
      previewUrl,
      qualityNotes
    };
  }

  private reconstructedName(original: string, mime: string): string {
    const base = original.replace(/\.[^.]+$/, '');
    const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
    return `${base}-reconstructed.${ext}`;
  }

  private fail(message: string): ReconstructionResult {
    return {
      success: false,
      integrityVerified: false,
      exactByteMatch: false,
      mode: 'TILE',
      fileName: '',
      mimeType: '',
      fileSize: 0,
      errorMessage: message
    };
  }
}
