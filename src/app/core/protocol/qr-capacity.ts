import { QrErrorCorrection } from '../models/qr-payload.model';

/** Approximate binary-mode capacity (bytes) for QR version 40 by ECC. */
const VERSION_40_BYTE_CAPACITY: Record<QrErrorCorrection, number> = {
  L: 2953,
  M: 2331,
  Q: 1663,
  H: 1273
};

/**
 * Tuned for jsQR on ImageQR PNGs rendered at 768px+ with ECC L and multi-scale scan.
 * Empirically reliable around 1800–2000 chars at 768px.
 */
export const MAX_SAFE_QR_TEXT_CHARS = 1600;

/**
 * Maximum size of the raw binary protocol message that can fit in a QR
 * after Base64URL expansion, capped for jsQR reliability.
 */
export function maxProtocolBytes(errorCorrection: QrErrorCorrection): number {
  const theoretical = Math.floor(VERSION_40_BYTE_CAPACITY[errorCorrection] * 0.75 * 0.96);
  const jsQrSafe = Math.floor(MAX_SAFE_QR_TEXT_CHARS * 0.75);
  return Math.min(theoretical, jsQrSafe);
}

export function maxSafeQrTextChars(_errorCorrection: QrErrorCorrection): number {
  return MAX_SAFE_QR_TEXT_CHARS;
}

export function estimateBinaryMetaOverhead(fileName: string, mimeType: string): number {
  // Full meta on first chunk; later chunks use compact empty meta (~0) + header.
  return 48 + 40 + Math.min(fileName.length, 32) + Math.min(mimeType.length, 32);
}

export function estimateBinaryDataChunkBudget(
  errorCorrection: QrErrorCorrection,
  fileName: string,
  mimeType: string,
  isFirstChunk: boolean
): number {
  const max = maxProtocolBytes(errorCorrection);
  const overhead = isFirstChunk
    ? estimateBinaryMetaOverhead(fileName, mimeType)
    : 40; // header-only compact chunk
  return Math.max(64, max - overhead);
}

export function estimateTileMetaOverhead(fileName: string, mimeType: string): number {
  return 48 + 56 + Math.min(fileName.length, 24) + Math.min(mimeType.length, 24);
}

export function recommendChunkSize(
  errorCorrection: QrErrorCorrection,
  metaOverhead: number
): number {
  const max = maxProtocolBytes(errorCorrection);
  const size = max - metaOverhead;
  if (size < 48) {
    throw new Error(
      'QR capacity is too small for the selected error-correction level and metadata. Choose a lower ECC level.'
    );
  }
  return size;
}
