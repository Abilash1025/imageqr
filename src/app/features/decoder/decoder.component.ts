import { CommonModule } from '@angular/common';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BinaryQRPayload, TileQRPayload } from '../../core/models/qr-payload.model';
import { QRSession, ScanSummary } from '../../core/models/qr-session.model';
import { ReconstructionResult } from '../../core/models/reconstruction-result.model';
import { NotificationService } from '../../core/services/notification.service';
import { FileUploadComponent } from '../../shared/components/file-upload/file-upload.component';
import { ImagePreviewComponent } from '../../shared/components/image-preview/image-preview.component';
import { ProgressIndicatorComponent } from '../../shared/components/progress-indicator/progress-indicator.component';
import { downloadBlob, formatBytes, revokeObjectUrl, validateImageFile } from '../../shared/utils/file.util';
import { QrCollectionService } from './services/qr-collection.service';
import { QrScannerService } from './services/qr-scanner.service';
import { BinaryReconstructionService } from '../reconstruction/services/binary-reconstruction.service';
import { TileReconstructionService } from '../reconstruction/services/tile-reconstruction.service';

@Component({
  selector: 'app-decoder',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    FileUploadComponent,
    ImagePreviewComponent,
    ProgressIndicatorComponent
  ],
  templateUrl: './decoder.component.html',
  styleUrl: './decoder.component.css'
})
export class DecoderComponent implements OnDestroy {
  private readonly scanner = inject(QrScannerService);
  private readonly collection = inject(QrCollectionService);
  private readonly binaryReconstruction = inject(BinaryReconstructionService);
  private readonly tileReconstruction = inject(TileReconstructionService);
  private readonly notifications = inject(NotificationService);

  readonly formatBytes = formatBytes;

  readonly processing = signal(false);
  readonly progressCurrent = signal(0);
  readonly progressTotal = signal(0);
  readonly progressMessage = signal('');
  readonly cancelRequested = signal(false);

  readonly scanSummary = signal<ScanSummary | null>(null);
  readonly sessions = signal<QRSession[]>([]);
  readonly selectedSessionId = signal<string | null>(null);
  readonly selectedSession = signal<QRSession | null>(null);
  readonly result = signal<ReconstructionResult | null>(null);
  readonly allowIncompletePreview = signal(false);

  async onFilesSelected(files: File[]): Promise<void> {
    const images = files.filter((f) => {
      const err = validateImageFile(f);
      if (err) {
        this.notifications.warning(`${f.name}: ${err}`);
        return false;
      }
      return true;
    });

    if (!images.length) {
      this.notifications.error('No valid QR images selected.');
      return;
    }

    this.clearResultOnly();
    this.processing.set(true);
    this.cancelRequested.set(false);
    this.progressMessage.set('Scanning QR images…');
    this.progressCurrent.set(0);
    this.progressTotal.set(images.length);

    try {
      const items = await this.scanner.scanFiles(
        images,
        (current, total) => {
          this.progressCurrent.set(current);
          this.progressTotal.set(total);
          this.progressMessage.set(`Scanned ${current} of ${total}`);
        },
        () => this.cancelRequested()
      );

      const built = this.collection.buildSessions(items);
      this.scanSummary.set(built.summary);
      const sessionList = [...built.sessions.values()];
      this.sessions.set(sessionList);

      if (sessionList.length === 1) {
        this.selectSession(sessionList[0].sessionId);
      } else {
        this.selectedSessionId.set(null);
        this.selectedSession.set(null);
      }

      if (built.summary.scanned === 0) {
        this.notifications.warning('No valid ImageQR payloads were found.');
      } else {
        this.notifications.success(`Scanned ${built.summary.scanned} valid QR payload(s).`);
      }
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'Scanning failed.');
    } finally {
      this.processing.set(false);
      this.cancelRequested.set(false);
    }
  }

  selectSession(sessionId: string): void {
    this.selectedSessionId.set(sessionId);
    const session = this.sessions().find((s) => s.sessionId === sessionId) ?? null;
    this.selectedSession.set(session);
    this.clearResultOnly();
  }

  cancel(): void {
    this.cancelRequested.set(true);
  }

  missingLabel(indexes: number[]): string {
    return indexes.map((i) => String(i + 1).padStart(3, '0')).join(', ');
  }

  async reconstruct(): Promise<void> {
    const session = this.selectedSession();
    if (!session) {
      this.notifications.warning('Select a session first.');
      return;
    }

    if (!session.isComplete && !(session.mode === 'TILE' && this.allowIncompletePreview())) {
      this.notifications.error(
        `Missing QR codes: ${this.missingLabel(session.missingCodes)}. Complete the set before reconstructing.`
      );
      return;
    }

    this.processing.set(true);
    this.progressMessage.set('Reconstructing…');
    this.progressCurrent.set(0);
    this.progressTotal.set(1);

    try {
      const payloads = session.isComplete
        ? this.collection.getOrderedPayloads(session)
        : session.slots.filter((s) => s.payload).map((s) => s.payload!);

      let result: ReconstructionResult;
      if (session.mode === 'BINARY') {
        result = await this.binaryReconstruction.reconstruct(payloads as BinaryQRPayload[]);
      } else {
        result = await this.tileReconstruction.reconstruct(payloads as TileQRPayload[], {
          allowIncomplete: this.allowIncompletePreview()
        });
      }

      const previous = this.result();
      revokeObjectUrl(previous?.previewUrl);
      this.result.set(result);

      if (result.success) {
        this.notifications.success(
          result.exactByteMatch
            ? 'Reconstruction succeeded with SHA-256 verification.'
            : 'Visual reconstruction completed.'
        );
      } else {
        this.notifications.error(result.errorMessage || 'Reconstruction failed.');
      }
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'Reconstruction failed.');
    } finally {
      this.processing.set(false);
    }
  }

  downloadResult(): void {
    const result = this.result();
    if (!result?.blob) {
      return;
    }
    downloadBlob(result.blob, result.fileName || 'reconstructed-image');
  }

  clearSession(): void {
    const previous = this.result();
    revokeObjectUrl(previous?.previewUrl);
    this.scanSummary.set(null);
    this.sessions.set([]);
    this.selectedSessionId.set(null);
    this.selectedSession.set(null);
    this.result.set(null);
  }

  private clearResultOnly(): void {
    const previous = this.result();
    revokeObjectUrl(previous?.previewUrl);
    this.result.set(null);
  }

  ngOnDestroy(): void {
    this.clearResultOnly();
  }
}
