import { EncodingMode, QRPayload } from './qr-payload.model';

export interface QRSessionSlot {
  index: number;
  status: 'missing' | 'received' | 'invalid' | 'duplicate';
  payload?: QRPayload;
  duplicateCount: number;
}

export interface QRSession {
  sessionId: string;
  mode: EncodingMode;
  totalCodes: number;
  receivedCodes: number;
  missingCodes: number[];
  duplicateCodes: number[];
  invalidCount: number;
  isComplete: boolean;
  slots: QRSessionSlot[];
  metaSummary: string;
  fileName?: string;
  mimeType?: string;
}

export interface ScanSummary {
  uploaded: number;
  scanned: number;
  failed: number;
  duplicates: number;
  invalid: number;
  sessions: string[];
}

export interface DecodedQRItem {
  sourceName: string;
  success: boolean;
  error?: string;
  payload?: QRPayload;
  isDuplicate?: boolean;
}
