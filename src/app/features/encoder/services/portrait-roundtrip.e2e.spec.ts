import { TestBed } from '@angular/core/testing';
import { DEFAULT_BINARY_CONFIG, DEFAULT_TILE_CONFIG } from '../../../core/models/encoder-config.model';
import { BinaryQRPayload, TileQRPayload } from '../../../core/models/qr-payload.model';
import { IntegrityService } from '../../../core/services/integrity.service';
import { BinaryReconstructionService } from '../../reconstruction/services/binary-reconstruction.service';
import { TileReconstructionService } from '../../reconstruction/services/tile-reconstruction.service';
import { QrCollectionService } from '../../decoder/services/qr-collection.service';
import { PayloadValidatorService } from '../../decoder/services/payload-validator.service';
import { QrScannerService } from '../../decoder/services/qr-scanner.service';
import { BinaryEncoderService } from './binary-encoder.service';
import { PayloadSerializerService } from './payload-serializer.service';
import { QrGeneratorService } from './qr-generator.service';
import { TileEncoderService } from './tile-encoder.service';

declare const fetch: typeof window.fetch;

async function loadPortraitFile(): Promise<File> {
  const res = await fetch('/test-fixtures/portrait.jpg');
  if (!res.ok) {
    throw new Error('Portrait fixture not available to Karma. Falling back to generated image.');
  }
  const blob = await res.blob();
  return new File([blob], 'portrait.jpg', { type: 'image/jpeg' });
}

async function makeFallbackPortrait(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f4efe4';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#0a2540';
  ctx.fillRect(0, 240, 512, 16);
  ctx.beginPath();
  ctx.arc(256, 200, 90, 0, Math.PI * 2);
  ctx.fillStyle = '#8d5524';
  ctx.fill();
  ctx.fillStyle = '#0a2540';
  ctx.fillRect(180, 300, 152, 140);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/jpeg', 0.92)
  );
  return new File([blob], 'portrait.jpg', { type: 'image/jpeg' });
}

describe('Portrait encode/decode quality', () => {
  let binaryEncoder: BinaryEncoderService;
  let tileEncoder: TileEncoderService;
  let qrGenerator: QrGeneratorService;
  let scanner: QrScannerService;
  let collection: QrCollectionService;
  let binaryReconstruction: BinaryReconstructionService;
  let tileReconstruction: TileReconstructionService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        BinaryEncoderService,
        TileEncoderService,
        QrGeneratorService,
        PayloadSerializerService,
        QrScannerService,
        QrCollectionService,
        PayloadValidatorService,
        BinaryReconstructionService,
        TileReconstructionService,
        IntegrityService
      ]
    });
    binaryEncoder = TestBed.inject(BinaryEncoderService);
    tileEncoder = TestBed.inject(TileEncoderService);
    qrGenerator = TestBed.inject(QrGeneratorService);
    scanner = TestBed.inject(QrScannerService);
    collection = TestBed.inject(QrCollectionService);
    binaryReconstruction = TestBed.inject(BinaryReconstructionService);
    tileReconstruction = TestBed.inject(TileReconstructionService);
  });

  async function getPortrait(): Promise<File> {
    try {
      return await loadPortraitFile();
    } catch {
      return makeFallbackPortrait();
    }
  }

  it('binary mode reconstructs a recognizable full-frame image', async () => {
    const file = await getPortrait();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const encoded = await binaryEncoder.encode({
      file,
      bytes,
      config: { ...DEFAULT_BINARY_CONFIG }
    });
    expect(encoded.payloads.length).toBeGreaterThan(0);
    expect(encoded.payloads.length).toBeLessThanOrEqual(DEFAULT_BINARY_CONFIG.maxQrCount);

    const codes = await qrGenerator.generateMany(encoded.payloads, {
      errorCorrection: DEFAULT_BINARY_CONFIG.errorCorrection,
      size: DEFAULT_BINARY_CONFIG.qrSize,
      margin: DEFAULT_BINARY_CONFIG.qrMargin
    });
    const scanned = await scanner.scanFiles(
      codes.map((c, i) => new File([c.blob], `b-${i}.png`, { type: 'image/png' }))
    );
    expect(scanned.every((s) => s.success))
      .withContext(scanned.filter((s) => !s.success).map((s) => s.error).join('; '))
      .toBeTrue();

    const session = [...collection.buildSessions(scanned).sessions.values()][0];
    const result = await binaryReconstruction.reconstruct(
      collection.getOrderedPayloads(session) as BinaryQRPayload[]
    );
    expect(result.success).toBeTrue();
    expect(result.integrityVerified).toBeTrue();
    expect(result.blob).toBeTruthy();

    // Reconstructed image should be large enough to look complete (not a tiny stamp).
    const url = result.previewUrl!;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('preview load failed'));
      image.src = url;
    });
    expect(Math.min(img.naturalWidth, img.naturalHeight)).toBeGreaterThanOrEqual(180);
    URL.revokeObjectURL(url);
  }, 180000);

  it('tile mode reconstructs a full canvas with all tiles placed', async () => {
    const file = await getPortrait();
    const encoded = await tileEncoder.encode({
      file,
      config: { ...DEFAULT_TILE_CONFIG, rows: 2, columns: 4 }
    });
    expect(encoded.qrCount).toBeLessThanOrEqual(DEFAULT_TILE_CONFIG.maxQrCount);

    const codes = await qrGenerator.generateMany(encoded.payloads, {
      errorCorrection: DEFAULT_TILE_CONFIG.errorCorrection,
      size: DEFAULT_TILE_CONFIG.qrSize,
      margin: DEFAULT_TILE_CONFIG.qrMargin
    });
    const scanned = await scanner.scanFiles(
      codes.map((c, i) => new File([c.blob], `t-${i}.png`, { type: 'image/png' }))
    );
    expect(scanned.every((s) => s.success))
      .withContext(scanned.filter((s) => !s.success).map((s) => s.error).join('; '))
      .toBeTrue();

    const session = [...collection.buildSessions(scanned).sessions.values()][0];
    const result = await tileReconstruction.reconstruct(
      collection.getOrderedPayloads(session) as TileQRPayload[]
    );
    expect(result.success).toBeTrue();
    expect(result.width).toBe(encoded.width);
    expect(result.height).toBe(encoded.height);
    if (result.previewUrl) {
      URL.revokeObjectURL(result.previewUrl);
    }
  }, 180000);
});
