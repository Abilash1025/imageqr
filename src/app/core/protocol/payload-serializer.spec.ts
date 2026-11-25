import {
  BinaryQRPayload,
  PROTOCOL_APP_ID,
  PROTOCOL_VERSION,
  TileQRPayload
} from '../models/qr-payload.model';
import { deserializeFromQrText, serializeToQrText } from './payload-serializer';
import { crc32Hex } from '../../shared/utils/binary.util';

describe('payload serializer', () => {
  const sessionId = '0123456789abcdef0123456789abcdef';

  it('round-trips a binary payload', () => {
    const data = new Uint8Array([9, 8, 7, 6, 5]);
    const payload: BinaryQRPayload = {
      version: PROTOCOL_VERSION,
      appId: PROTOCOL_APP_ID,
      type: 'BINARY',
      sessionId,
      index: 0,
      total: 2,
      data,
      checksum: crc32Hex(data),
      meta: {
        fileName: 'sample.png',
        mimeType: 'image/png',
        originalSize: 5,
        fileHash: 'a'.repeat(64),
        compressed: false,
        uncompressedSize: 5
      }
    };

    const text = serializeToQrText(payload);
    const decoded = deserializeFromQrText(text);
    expect(decoded.type).toBe('BINARY');
    expect(decoded.sessionId).toBe(sessionId);
    expect(decoded.index).toBe(0);
    expect(Array.from(decoded.data)).toEqual([9, 8, 7, 6, 5]);
    if (decoded.type === 'BINARY') {
      expect(decoded.meta.fileName).toBe('sample.png');
      expect(decoded.meta.fileHash).toBe('a'.repeat(64));
    }
  });

  it('round-trips a tile payload with secondary parts', () => {
    const data = new Uint8Array([1, 2, 3]);
    const payload: TileQRPayload = {
      version: PROTOCOL_VERSION,
      appId: PROTOCOL_APP_ID,
      type: 'TILE',
      sessionId,
      index: 3,
      total: 8,
      data,
      checksum: crc32Hex(data),
      meta: {
        fileName: 'photo.jpg',
        mimeType: 'image/jpeg',
        imageWidth: 100,
        imageHeight: 80,
        rows: 2,
        columns: 2,
        tileId: 1,
        tileRow: 0,
        tileColumn: 1,
        tileWidth: 50,
        tileHeight: 40,
        tileFormat: 'image/jpeg',
        quality: 0.72,
        partIndex: 0,
        totalParts: 2
      }
    };

    const decoded = deserializeFromQrText(serializeToQrText(payload));
    expect(decoded.type).toBe('TILE');
    if (decoded.type === 'TILE') {
      expect(decoded.meta.tileId).toBe(1);
      expect(decoded.meta.partIndex).toBe(0);
      expect(decoded.meta.totalParts).toBe(2);
    }
  });

  it('rejects invalid magic', () => {
    expect(() => deserializeFromQrText('not-a-payload')).toThrow();
  });
});
