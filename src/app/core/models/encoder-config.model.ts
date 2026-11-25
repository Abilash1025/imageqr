import { EncodingMode, QrErrorCorrection, TileOutputFormat } from './qr-payload.model';

export interface BinaryEncoderConfig {
  chunkSize: number;
  compressionEnabled: boolean;
  errorCorrection: QrErrorCorrection;
  qrSize: number;
  qrMargin: number;
  /** Cap on generated QR codes. */
  maxQrCount: number;
  /** When enabled, downscale/recompress the image so it fits in maxQrCount QRs. */
  autoFitToMaxQr: boolean;
  /** Prefer at least this many pixels on the short edge after auto-fit. */
  minFitEdgePx: number;
}

export interface TileEncoderConfig {
  rows: number;
  columns: number;
  tileFormat: TileOutputFormat;
  jpegQuality: number;
  errorCorrection: QrErrorCorrection;
  qrSize: number;
  qrMargin: number;
  secondaryChunkSize: number;
  maxTileEdgePx: number;
  /** Cap on generated QR codes. */
  maxQrCount: number;
}

export interface EncoderSettings {
  mode: EncodingMode;
  binary: BinaryEncoderConfig;
  tile: TileEncoderConfig;
}

/** Hard ceiling for QR generation. */
export const MAX_QR_COUNT = 32;

/**
 * Default budget for a complete-looking photo reconstruction.
 * 8 was too low for real portraits (~100KB+); 24 × ~1.2KB ≈ usable image.
 */
export const DEFAULT_MAX_QR_COUNT = 32;

export const DEFAULT_BINARY_CONFIG: BinaryEncoderConfig = {
  chunkSize: 1100,
  compressionEnabled: true,
  errorCorrection: 'L',
  qrSize: 768,
  qrMargin: 4,
  maxQrCount: DEFAULT_MAX_QR_COUNT,
  autoFitToMaxQr: true,
  minFitEdgePx: 220
};

export const DEFAULT_TILE_CONFIG: TileEncoderConfig = {
  rows: 2,
  columns: 4,
  tileFormat: 'image/jpeg',
  jpegQuality: 0.65,
  errorCorrection: 'L',
  qrSize: 768,
  qrMargin: 4,
  secondaryChunkSize: 1000,
  maxTileEdgePx: 160,
  maxQrCount: DEFAULT_MAX_QR_COUNT
};

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const SUPPORTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
