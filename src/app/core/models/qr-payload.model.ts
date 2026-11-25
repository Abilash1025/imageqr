export type EncodingMode = 'BINARY' | 'TILE';

export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export type TileOutputFormat = 'image/png' | 'image/jpeg';

export const PROTOCOL_APP_ID = 'ImageQR';
export const PROTOCOL_VERSION = 1;
export const PROTOCOL_MAGIC = 'IQR\u0001';

export interface BinaryPayloadMeta {
  fileName: string;
  mimeType: string;
  originalSize: number;
  fileHash: string;
  compressed: boolean;
  uncompressedSize: number;
}

export interface TilePayloadMeta {
  fileName: string;
  mimeType: string;
  imageWidth: number;
  imageHeight: number;
  rows: number;
  columns: number;
  tileId: number;
  tileRow: number;
  tileColumn: number;
  tileWidth: number;
  tileHeight: number;
  tileFormat: TileOutputFormat;
  quality: number;
  partIndex: number;
  totalParts: number;
}

export interface BinaryQRPayload {
  version: number;
  appId: string;
  type: 'BINARY';
  sessionId: string;
  index: number;
  total: number;
  data: Uint8Array;
  checksum: string;
  meta: BinaryPayloadMeta;
}

export interface TileQRPayload {
  version: number;
  appId: string;
  type: 'TILE';
  sessionId: string;
  index: number;
  total: number;
  data: Uint8Array;
  checksum: string;
  meta: TilePayloadMeta;
}

export type QRPayload = BinaryQRPayload | TileQRPayload;

export interface GeneratedQRCode {
  index: number;
  total: number;
  sessionId: string;
  payload: QRPayload;
  dataUrl: string;
  blob: Blob;
  label: string;
}

export interface EncodeProgress {
  phase: string;
  current: number;
  total: number;
  message: string;
}
