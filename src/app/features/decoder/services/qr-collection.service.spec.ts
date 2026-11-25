import { TestBed } from '@angular/core/testing';
import {
  BinaryQRPayload,
  PROTOCOL_APP_ID,
  PROTOCOL_VERSION
} from '../../../core/models/qr-payload.model';
import { crc32Hex } from '../../../shared/utils/binary.util';
import { PayloadValidatorService } from './payload-validator.service';
import { QrCollectionService } from './qr-collection.service';

function makePayload(index: number, total: number, sessionId: string, data = new Uint8Array([index])): BinaryQRPayload {
  return {
    version: PROTOCOL_VERSION,
    appId: PROTOCOL_APP_ID,
    type: 'BINARY',
    sessionId,
    index,
    total,
    data,
    checksum: crc32Hex(data),
    meta: {
      fileName: 'a.png',
      mimeType: 'image/png',
      originalSize: total,
      fileHash: 'b'.repeat(64),
      compressed: false,
      uncompressedSize: total
    }
  };
}

describe('QrCollectionService', () => {
  let service: QrCollectionService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [QrCollectionService, PayloadValidatorService]
    });
    service = TestBed.inject(QrCollectionService);
  });

  it('detects duplicates and missing indexes from random order', () => {
    const sessionId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const items = [
      { sourceName: '2.png', success: true as const, payload: makePayload(1, 3, sessionId) },
      { sourceName: '0.png', success: true as const, payload: makePayload(0, 3, sessionId) },
      { sourceName: '0-dup.png', success: true as const, payload: makePayload(0, 3, sessionId) }
    ];

    const built = service.buildSessions(items);
    const session = built.sessions.get(sessionId)!;
    expect(session.receivedCodes).toBe(2);
    expect(session.missingCodes).toEqual([2]);
    expect(session.duplicateCodes).toEqual([0]);
    expect(built.summary.duplicates).toBe(1);
    expect(session.isComplete).toBeFalse();
  });

  it('keeps different sessions separate', () => {
    const a = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const b = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const items = [
      { sourceName: 'a.png', success: true as const, payload: makePayload(0, 1, a) },
      { sourceName: 'b.png', success: true as const, payload: makePayload(0, 1, b) }
    ];
    const built = service.buildSessions(items);
    expect(built.sessions.size).toBe(2);
  });
});
