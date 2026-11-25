import { EncodingMode } from './qr-payload.model';

export interface ReconstructionResult {
  success: boolean;
  integrityVerified: boolean;
  exactByteMatch: boolean;
  mode: EncodingMode;
  fileName: string;
  mimeType: string;
  fileSize: number;
  width?: number;
  height?: number;
  blob?: Blob;
  previewUrl?: string;
  expectedHash?: string;
  actualHash?: string;
  compressionApplied?: boolean;
  qualityNotes?: string[];
  errorMessage?: string;
}

export interface EncodeResultSummary {
  sessionId: string;
  mode: EncodingMode;
  fileName: string;
  fileSize: number;
  mimeType: string;
  qrCount: number;
  chunkOrTileCount: number;
  compressionEnabled: boolean;
  fileHash: string;
  width?: number;
  height?: number;
  qualityNotes: string[];
}
