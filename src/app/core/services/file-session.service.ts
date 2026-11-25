import { Injectable, signal } from '@angular/core';
import { EncodeResultSummary } from '../models/reconstruction-result.model';
import { GeneratedQRCode } from '../models/qr-payload.model';
import { revokeObjectUrl } from '../../shared/utils/file.util';

@Injectable({ providedIn: 'root' })
export class FileSessionService {
  readonly lastEncodeSummary = signal<EncodeResultSummary | null>(null);
  readonly lastGeneratedCodes = signal<GeneratedQRCode[]>([]);

  setEncodeResult(summary: EncodeResultSummary, codes: GeneratedQRCode[]): void {
    this.clearGenerated();
    this.lastEncodeSummary.set(summary);
    this.lastGeneratedCodes.set(codes);
  }

  clearGenerated(): void {
    for (const code of this.lastGeneratedCodes()) {
      // data URLs don't need revoke; blobs are held in memory
      void code;
    }
    this.lastGeneratedCodes.set([]);
    this.lastEncodeSummary.set(null);
  }

  clearPreview(url: string | null | undefined): void {
    revokeObjectUrl(url);
  }
}
