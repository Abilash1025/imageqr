import { TestBed } from '@angular/core/testing';
import { DEFAULT_BINARY_CONFIG } from '../../../core/models/encoder-config.model';
import { IntegrityService } from '../../../core/services/integrity.service';
import { BinaryEncoderService } from './binary-encoder.service';

describe('BinaryEncoderService', () => {
  let service: BinaryEncoderService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [BinaryEncoderService, IntegrityService]
    });
    service = TestBed.inject(BinaryEncoderService);
  });

  it('rejects empty files', async () => {
    const file = new File([], 'empty.png', { type: 'image/png' });
    await expectAsync(
      service.encode({
        file,
        bytes: new Uint8Array([]),
        config: {
          ...DEFAULT_BINARY_CONFIG,
          compressionEnabled: false,
          autoFitToMaxQr: false,
          chunkSize: 100,
          maxQrCount: 8
        }
      })
    ).toBeRejected();
  });

  it('splits and numbers chunks correctly within max 8', async () => {
    const bytes = new Uint8Array(250);
    bytes.fill(7);
    const file = new File([bytes], 'demo.png', { type: 'image/png' });
    const result = await service.encode({
      file,
      bytes,
        config: {
        ...DEFAULT_BINARY_CONFIG,
        compressionEnabled: false,
        autoFitToMaxQr: false,
        chunkSize: 100,
        errorCorrection: 'L',
        maxQrCount: 8,
        minFitEdgePx: 64
      }
    });

    expect(result.chunkCount).toBe(3);
    expect(result.payloads.length).toBeLessThanOrEqual(8);
    expect(result.payloads.map((p) => p.index)).toEqual([0, 1, 2]);
    expect(result.payloads[0].total).toBe(3);
    expect(result.payloads[0].meta.fileName).toBe('demo.png');
    expect(result.payloads[0].meta.mimeType).toBe('image/png');
    expect(result.fileHash.length).toBe(64);
  });

  it('handles exact chunk boundaries', async () => {
    const bytes = new Uint8Array(200);
    const file = new File([bytes], 'exact.png', { type: 'image/png' });
    const result = await service.encode({
      file,
      bytes,
      config: {
        ...DEFAULT_BINARY_CONFIG,
        compressionEnabled: false,
        autoFitToMaxQr: false,
        chunkSize: 100,
        errorCorrection: 'L',
        maxQrCount: 8,
        minFitEdgePx: 64
      }
    });
    expect(result.chunkCount).toBe(2);
    expect(result.payloads[0].data.length).toBe(100);
    expect(result.payloads[1].data.length).toBe(100);
  });

  it('rejects oversized files when auto-fit is off', async () => {
    const bytes = new Uint8Array(20000);
    bytes.fill(1);
    const file = new File([bytes], 'big.png', { type: 'image/png' });
    await expectAsync(
      service.encode({
        file,
        bytes,
        config: {
          ...DEFAULT_BINARY_CONFIG,
          compressionEnabled: false,
          autoFitToMaxQr: false,
          chunkSize: 100,
          errorCorrection: 'L',
          maxQrCount: 8,
          minFitEdgePx: 64
        }
      })
    ).toBeRejectedWithError(/max is 8/i);
  });
});
