import { TestBed } from '@angular/core/testing';
import { DEFAULT_BINARY_CONFIG, DEFAULT_TILE_CONFIG } from '../../../core/models/encoder-config.model';
import { BinaryQRPayload, TileQRPayload } from '../../../core/models/qr-payload.model';
import { IntegrityService } from '../../../core/services/integrity.service';
import { canvasToBlob } from '../../../shared/utils/image.util';
import { BinaryReconstructionService } from '../../reconstruction/services/binary-reconstruction.service';
import { TileReconstructionService } from '../../reconstruction/services/tile-reconstruction.service';
import { QrCollectionService } from '../../decoder/services/qr-collection.service';
import { PayloadValidatorService } from '../../decoder/services/payload-validator.service';
import { QrScannerService } from '../../decoder/services/qr-scanner.service';
import { BinaryEncoderService } from './binary-encoder.service';
import { PayloadSerializerService } from './payload-serializer.service';
import { QrGeneratorService } from './qr-generator.service';
import { TileEncoderService } from './tile-encoder.service';

async function makeTestImageFile(
  width: number,
  height: number,
  name = 'sample.png'
): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('no canvas');
  }
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#0a2540');
  gradient.addColorStop(0.5, '#1f6feb');
  gradient.addColorStop(1, '#f4efe4');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('ImageQR', 12, 36);
  const blob = await canvasToBlob(canvas, 'image/png');
  return new File([blob], name, { type: 'image/png' });
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

describe('Encode → QR → Decode → Reconstruct e2e', () => {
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

  it('binary mode round-trips through real QR images with SHA-256 match', async () => {
    const file = await makeTestImageFile(160, 120, 'binary-sample.png');
    const bytes = new Uint8Array(await file.arrayBuffer());

    const encoded = await binaryEncoder.encode({
      file,
      bytes,
      config: {
        ...DEFAULT_BINARY_CONFIG,
        maxQrCount: 8,
        autoFitToMaxQr: true,
        errorCorrection: 'L',
        qrSize: 512,
        qrMargin: 4
      }
    });

    expect(encoded.payloads.length).toBeGreaterThan(0);
    expect(encoded.payloads.length).toBeLessThanOrEqual(8);

    const codes = await qrGenerator.generateMany(encoded.payloads, {
      errorCorrection: 'L',
      size: 512,
      margin: 4
    });
    expect(codes.length).toBe(encoded.payloads.length);

    const qrFiles = shuffle(
      codes.map(
        (code, i) =>
          new File([code.blob], `qr-${i}.png`, { type: 'image/png' })
      )
    );

    const scanned = await scanner.scanFiles(qrFiles);
    const ok = scanned.filter((s) => s.success);
    expect(ok.length)
      .withContext(`scan failures: ${scanned.filter((s) => !s.success).map((s) => s.error).join('; ')}`)
      .toBe(codes.length);

    const built = collection.buildSessions(scanned);
    expect(built.sessions.size).toBe(1);
    const session = [...built.sessions.values()][0];
    expect(session.isComplete).toBeTrue();

    const payloads = collection.getOrderedPayloads(session) as BinaryQRPayload[];
    const result = await binaryReconstruction.reconstruct(payloads);
    expect(result.success).toBeTrue();
    expect(result.integrityVerified).toBeTrue();
    expect(result.exactByteMatch).toBeTrue();
    expect(result.actualHash).toBe(encoded.fileHash);
  }, 120000);

  it('tile mode round-trips through real QR images', async () => {
    const file = await makeTestImageFile(200, 120, 'tile-sample.png');

    const encoded = await tileEncoder.encode({
      file,
      config: {
        ...DEFAULT_TILE_CONFIG,
        rows: 2,
        columns: 2,
        maxQrCount: 8,
        maxTileEdgePx: 120,
        jpegQuality: 0.45,
        errorCorrection: 'L',
        qrSize: 768,
        qrMargin: 4
      }
    });

    expect(encoded.payloads.length).toBeGreaterThan(0);
    expect(encoded.payloads.length).toBeLessThanOrEqual(8);

    const codes = await qrGenerator.generateMany(encoded.payloads, {
      errorCorrection: 'L',
      size: 768,
      margin: 4
    });

    const qrFiles = shuffle(
      codes.map((code, i) => new File([code.blob], `tile-qr-${i}.png`, { type: 'image/png' }))
    );
    const scanned = await scanner.scanFiles(qrFiles);
    const ok = scanned.filter((s) => s.success);
    expect(ok.length)
      .withContext(`scan failures: ${scanned.filter((s) => !s.success).map((s) => s.error).join('; ')}`)
      .toBe(codes.length);

    const built = collection.buildSessions(scanned);
    const session = [...built.sessions.values()][0];
    expect(session.isComplete).toBeTrue();

    const payloads = collection.getOrderedPayloads(session) as TileQRPayload[];
    const result = await tileReconstruction.reconstruct(payloads);
    expect(result.success).toBeTrue();
    expect(result.blob).toBeTruthy();
    expect(result.previewUrl).toBeTruthy();
    if (result.previewUrl) {
      URL.revokeObjectURL(result.previewUrl);
    }
  }, 120000);
});
