import { MAX_UPLOAD_BYTES, SUPPORTED_IMAGE_TYPES } from '../../core/models/encoder-config.model';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function abbreviateSessionId(sessionId: string): string {
  if (sessionId.length <= 10) {
    return sessionId;
  }
  return `${sessionId.slice(0, 6)}…${sessionId.slice(-4)}`;
}

export function createSessionId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, '');
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function validateImageFile(file: File): string | null {
  if (!SUPPORTED_IMAGE_TYPES.includes(file.type as (typeof SUPPORTED_IMAGE_TYPES)[number])) {
    return 'Unsupported file type. Please upload PNG, JPG, JPEG, or WEBP.';
  }
  if (file.size <= 0) {
    return 'The selected file is empty.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `File is too large. Maximum supported size is ${formatBytes(MAX_UPLOAD_BYTES)}.`;
  }
  return null;
}

export function revokeObjectUrl(url: string | null | undefined): void {
  if (url) {
    URL.revokeObjectURL(url);
  }
}

export async function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return file.arrayBuffer();
}

const MAX_BASE_NAME_LENGTH = 60;
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Strips characters that are invalid in file names on Windows, macOS, or Linux. */
export function sanitizeFileStem(name: string): string {
  const stem = name
    .replace(/\.[^.]+$/, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\-]+|[.\-]+$/g, '')
    .slice(0, MAX_BASE_NAME_LENGTH)
    .replace(/[.\-]+$/g, '');
  if (!stem || WINDOWS_RESERVED_NAME.test(stem)) {
    return 'image';
  }
  return stem;
}

/**
 * Base name for a QR set download, e.g. `holiday-photo_qr-set_2026-11-27_0100`.
 * Used for both the ZIP file and the folder inside it.
 */
export function buildQrSetBaseName(sourceFileName: string, now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `${sanitizeFileStem(sourceFileName)}_qr-set_${stamp}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
