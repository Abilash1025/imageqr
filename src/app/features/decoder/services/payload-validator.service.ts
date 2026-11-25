import { Injectable } from '@angular/core';
import { QRPayload } from '../../../core/models/qr-payload.model';
import { PROTOCOL_APP_ID, PROTOCOL_VERSION } from '../../../core/models/qr-payload.model';
import { crc32Hex } from '../../../shared/utils/binary.util';

@Injectable({ providedIn: 'root' })
export class PayloadValidatorService {
  validate(payload: QRPayload): void {
    if (payload.appId !== PROTOCOL_APP_ID) {
      throw new Error('Payload is not an ImageQR code.');
    }
    if (payload.version !== PROTOCOL_VERSION) {
      throw new Error(`Unsupported protocol version ${payload.version}.`);
    }
    if (!/^[a-f0-9]{32}$/i.test(payload.sessionId)) {
      throw new Error('Session ID format is invalid.');
    }
    if (payload.total < 1 || payload.total > 2500) {
      throw new Error('Total QR count is out of allowed range.');
    }
    if (payload.index < 0 || payload.index >= payload.total) {
      throw new Error('Chunk index is out of range.');
    }
    if (!payload.data?.length) {
      throw new Error('Payload data is missing.');
    }
    if (payload.data.length > 16 * 1024) {
      throw new Error('Payload data exceeds safety limit.');
    }
    const checksum = crc32Hex(payload.data);
    if (payload.checksum && payload.checksum !== checksum) {
      throw new Error('Per-chunk checksum validation failed.');
    }

    if (payload.type === 'BINARY') {
      const isCompact = payload.index > 0 && !payload.meta.fileHash;
      if (!isCompact) {
        if (!payload.meta.fileName || !payload.meta.mimeType || !payload.meta.fileHash) {
          throw new Error('Binary payload metadata is incomplete.');
        }
        if (payload.meta.originalSize < 0 || payload.meta.originalSize > 50 * 1024 * 1024) {
          throw new Error('Declared original size is invalid.');
        }
      }
    } else if (payload.type === 'TILE') {
      if (payload.meta.rows < 1 || payload.meta.columns < 1) {
        throw new Error('Tile grid metadata is invalid.');
      }
      if (payload.meta.partIndex < 0 || payload.meta.partIndex >= payload.meta.totalParts) {
        throw new Error('Tile secondary chunk index is invalid.');
      }
      if (payload.meta.imageWidth < 1 || payload.meta.imageHeight < 1) {
        throw new Error('Tile image dimensions are invalid.');
      }
    } else {
      const _exhaustive: never = payload;
      throw new Error(`Unsupported payload type: ${(_exhaustive as QRPayload).type}`);
    }
  }
}
