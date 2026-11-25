import { TestBed } from '@angular/core/testing';
import {
  BinaryQRPayload,
  PROTOCOL_APP_ID,
  PROTOCOL_VERSION
} from '../../../core/models/qr-payload.model';
import { IntegrityService } from '../../../core/services/integrity.service';
import { crc32Hex } from '../../../shared/utils/binary.util';
import { BinaryReconstructionService } from './binary-reconstruction.service';

describe('BinaryReconstructionService', () => {
  let service: BinaryReconstructionService;
  let integrity: IntegrityService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [BinaryReconstructionService, IntegrityService]
    });
    service = TestBed.inject(BinaryReconstructionService);
    integrity = TestBed.inject(IntegrityService);
  });

  it('reconstructs ordered binary data and verifies SHA-256', async () => {
    const original = new Uint8Array([10, 20, 30, 40, 50]);
    const hash = await integrity.sha256Hex(original);
    const sessionId = 'cccccccccccccccccccccccccccccccc';
    const payloads: BinaryQRPayload[] = [
      {
        version: PROTOCOL_VERSION,
        appId: PROTOCOL_APP_ID,
        type: 'BINARY',
        sessionId,
        index: 1,
        total: 2,
        data: original.slice(3),
        checksum: crc32Hex(original.slice(3)),
        meta: {
          fileName: 'x.png',
          mimeType: 'image/png',
          originalSize: 5,
          fileHash: hash,
          compressed: false,
          uncompressedSize: 5
        }
      },
      {
        version: PROTOCOL_VERSION,
        appId: PROTOCOL_APP_ID,
        type: 'BINARY',
        sessionId,
        index: 0,
        total: 2,
        data: original.slice(0, 3),
        checksum: crc32Hex(original.slice(0, 3)),
        meta: {
          fileName: 'x.png',
          mimeType: 'image/png',
          originalSize: 5,
          fileHash: hash,
          compressed: false,
          uncompressedSize: 5
        }
      }
    ];

    const result = await service.reconstruct(payloads);
    expect(result.success).toBeTrue();
    expect(result.integrityVerified).toBeTrue();
    expect(result.exactByteMatch).toBeTrue();
    expect(result.fileSize).toBe(5);
  });

  it('detects missing chunks', async () => {
    const data = new Uint8Array([1]);
    const hash = await integrity.sha256Hex(data);
    const result = await service.reconstruct([
      {
        version: PROTOCOL_VERSION,
        appId: PROTOCOL_APP_ID,
        type: 'BINARY',
        sessionId: 'dddddddddddddddddddddddddddddddd',
        index: 0,
        total: 2,
        data,
        checksum: crc32Hex(data),
        meta: {
          fileName: 'x.png',
          mimeType: 'image/png',
          originalSize: 1,
          fileHash: hash,
          compressed: false,
          uncompressedSize: 1
        }
      }
    ]);
    expect(result.success).toBeFalse();
    expect(result.errorMessage).toContain('Expected 2');
  });

  it('detects checksum mismatch', async () => {
    const data = new Uint8Array([1, 2]);
    const hash = await integrity.sha256Hex(data);
    const result = await service.reconstruct([
      {
        version: PROTOCOL_VERSION,
        appId: PROTOCOL_APP_ID,
        type: 'BINARY',
        sessionId: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
        index: 0,
        total: 1,
        data,
        checksum: 'deadbeef',
        meta: {
          fileName: 'x.png',
          mimeType: 'image/png',
          originalSize: 2,
          fileHash: hash,
          compressed: false,
          uncompressedSize: 2
        }
      }
    ]);
    expect(result.success).toBeFalse();
    expect(result.errorMessage).toContain('Checksum');
  });
});
