import { zlibSync } from 'fflate';
import {
  BinaryQRPayload,
  PROTOCOL_APP_ID,
  PROTOCOL_VERSION
} from '../models/qr-payload.model';
import { crc32Hex, splitBytes } from '../../shared/utils/binary.util';
import { deserializeFromQrText, serializeToQrText } from './payload-serializer';
import { unzlibSync } from 'fflate';

/**
 * Integration-style test that mirrors binary encode → serialize → shuffle →
 * deserialize → reconstruct without Angular TestBed or DOM QR rendering.
 */
describe('binary encode/decode integration', () => {
  it('preserves SHA-256 through serialize/deserialize round trip', async () => {
    const original = new Uint8Array(1200);
    for (let i = 0; i < original.length; i++) {
      original[i] = (i * 17) & 0xff;
    }

    const digest = await crypto.subtle.digest('SHA-256', original);
    const fileHash = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const compressed = zlibSync(original, { level: 6 });
    const working = compressed.length < original.length ? compressed : original;
    const compressedFlag = compressed.length < original.length;
    const chunks = splitBytes(working, 180);
    const sessionId = 'ffffffffffffffffffffffffffffffff';

    const payloads: BinaryQRPayload[] = chunks.map((chunk, index) => ({
      version: PROTOCOL_VERSION,
      appId: PROTOCOL_APP_ID,
      type: 'BINARY',
      sessionId,
      index,
      total: chunks.length,
      data: chunk,
      checksum: crc32Hex(chunk),
      meta: {
        fileName: 'integration.png',
        mimeType: 'image/png',
        originalSize: original.length,
        fileHash,
        compressed: compressedFlag,
        uncompressedSize: original.length
      }
    }));

    const texts = payloads.map((p) => serializeToQrText(p));
    // Decode in reverse order
    const decoded = texts
      .slice()
      .reverse()
      .map((t) => deserializeFromQrText(t))
      .sort((a, b) => a.index - b.index);

    expect(decoded.length).toBe(chunks.length);
    let combined = new Uint8Array(decoded.reduce((n, p) => n + p.data.length, 0));
    let offset = 0;
    for (const payload of decoded) {
      expect(payload.type).toBe('BINARY');
      combined.set(payload.data, offset);
      offset += payload.data.length;
    }

    if (compressedFlag) {
      combined = unzlibSync(combined);
    }

    const actualDigest = await crypto.subtle.digest('SHA-256', combined);
    const actualHash = Array.from(new Uint8Array(actualDigest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    expect(actualHash).toBe(fileHash);
    expect(Array.from(combined)).toEqual(Array.from(original));
  });
});
