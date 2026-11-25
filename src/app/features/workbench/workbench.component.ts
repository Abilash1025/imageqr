import { CommonModule } from '@angular/common';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  BinaryEncoderConfig,
  DEFAULT_BINARY_CONFIG,
  DEFAULT_TILE_CONFIG,
  TileEncoderConfig
} from '../../core/models/encoder-config.model';
import {
  BinaryQRPayload,
  EncodingMode,
  GeneratedQRCode,
  TileQRPayload
} from '../../core/models/qr-payload.model';
import { QRSession, ScanSummary } from '../../core/models/qr-session.model';
import { EncodeResultSummary, ReconstructionResult } from '../../core/models/reconstruction-result.model';
import { FileSessionService } from '../../core/services/file-session.service';
import { NotificationService } from '../../core/services/notification.service';
import { FileUploadComponent } from '../../shared/components/file-upload/file-upload.component';
import { ImagePreviewComponent } from '../../shared/components/image-preview/image-preview.component';
import { ProgressIndicatorComponent } from '../../shared/components/progress-indicator/progress-indicator.component';
import { QrPreviewComponent } from '../../shared/components/qr-preview/qr-preview.component';
import {
  abbreviateSessionId,
  downloadBlob,
  formatBytes,
  revokeObjectUrl,
  validateImageFile
} from '../../shared/utils/file.util';
import { loadImageFromFile } from '../../shared/utils/image.util';
import { BinaryEncoderService } from '../encoder/services/binary-encoder.service';
import { QrGeneratorService } from '../encoder/services/qr-generator.service';
import { TileEncoderService } from '../encoder/services/tile-encoder.service';
import { ZipExportService } from '../encoder/services/zip-export.service';
import { QrCollectionService } from '../decoder/services/qr-collection.service';
import { QrScannerService } from '../decoder/services/qr-scanner.service';
import { BinaryReconstructionService } from '../reconstruction/services/binary-reconstruction.service';
import { TileReconstructionService } from '../reconstruction/services/tile-reconstruction.service';

@Component({
  selector: 'app-workbench',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    FileUploadComponent,
    ImagePreviewComponent,
    ProgressIndicatorComponent,
    QrPreviewComponent
  ],
  templateUrl: './workbench.component.html',
  styleUrl: './workbench.component.css'
})
export class WorkbenchComponent implements OnDestroy {
  private readonly binaryEncoder = inject(BinaryEncoderService);
  private readonly tileEncoder = inject(TileEncoderService);
  private readonly qrGenerator = inject(QrGeneratorService);
  private readonly zipExport = inject(ZipExportService);
  private readonly scanner = inject(QrScannerService);
  private readonly collection = inject(QrCollectionService);
  private readonly binaryReconstruction = inject(BinaryReconstructionService);
  private readonly tileReconstruction = inject(TileReconstructionService);
  private readonly notifications = inject(NotificationService);
  private readonly fileSession = inject(FileSessionService);

  readonly formatBytes = formatBytes;
  readonly abbreviateSessionId = abbreviateSessionId;

  readonly encodingMode = signal<EncodingMode>('BINARY');
  readonly binaryConfig = signal<BinaryEncoderConfig>({ ...DEFAULT_BINARY_CONFIG });
  readonly tileConfig = signal<TileEncoderConfig>({ ...DEFAULT_TILE_CONFIG });

  readonly file = signal<File | null>(null);
  readonly previewUrl = signal<string | null>(null);
  readonly dimensions = signal<{ width: number; height: number } | null>(null);
  readonly fittedPreviewUrl = signal<string | null>(null);
  readonly codes = signal<GeneratedQRCode[]>([]);
  readonly summary = signal<EncodeResultSummary | null>(null);

  readonly scanSummary = signal<ScanSummary | null>(null);
  readonly sessions = signal<QRSession[]>([]);
  readonly selectedSession = signal<QRSession | null>(null);
  readonly result = signal<ReconstructionResult | null>(null);
  readonly allowIncompletePreview = signal(false);

  readonly processing = signal(false);
  readonly progressCurrent = signal(0);
  readonly progressTotal = signal(0);
  readonly progressMessage = signal('');
  readonly cancelRequested = signal(false);

  readonly statusSession = computed(
    () => this.summary()?.sessionId ?? this.selectedSession()?.sessionId ?? null
  );

  readonly statusQrCount = computed(() => {
    if (this.codes().length) {
      return this.codes().length;
    }
    const s = this.selectedSession();
    return s ? `${s.receivedCodes}/${s.totalCodes}` : '—';
  });

  readonly statusIntegrity = computed(() => {
    const r = this.result();
    if (r?.exactByteMatch) {
      return 'Verified';
    }
    if (r?.success) {
      return 'Visual OK';
    }
    if (r && !r.success) {
      return 'Failed';
    }
    if (this.summary()?.mode === 'BINARY') {
      return 'SHA-256 ready';
    }
    if (this.summary()) {
      return 'Visual tiles';
    }
    if (this.selectedSession()?.isComplete) {
      return 'Ready to rebuild';
    }
    return 'Idle';
  });

  isIntegrityOk(): boolean {
    const v = this.statusIntegrity();
    return v === 'Verified' || v === 'SHA-256 ready' || v === 'Visual OK';
  }

  isIntegrityWarn(): boolean {
    const v = this.statusIntegrity();
    return v === 'Ready to rebuild' || v === 'Idle' || v === 'Visual tiles';
  }

  integrityIcon(): string {
    switch (this.statusIntegrity()) {
      case 'Verified':
      case 'SHA-256 ready':
      case 'Visual OK':
        return 'bi-check-circle-fill';
      case 'Failed':
        return 'bi-x-circle-fill';
      case 'Ready to rebuild':
        return 'bi-hourglass-split';
      case 'Visual tiles':
        return 'bi-grid-3x3-gap';
      case 'Idle':
        return 'bi-dash-circle';
      default: {
        const _exhaustive: never = this.statusIntegrity() as never;
        return _exhaustive;
      }
    }
  }

  integrityLabel(): string {
    switch (this.statusIntegrity()) {
      case 'Verified':
        return 'Verified · All checksums match';
      case 'SHA-256 ready':
        return 'SHA-256 ready';
      case 'Visual OK':
        return 'Visual reconstruction OK';
      case 'Failed':
        return 'Failed';
      case 'Ready to rebuild':
        return 'Ready to rebuild';
      case 'Visual tiles':
        return 'Visual tiles ready';
      case 'Idle':
        return 'Idle';
      default: {
        const _exhaustive: never = this.statusIntegrity() as never;
        return _exhaustive;
      }
    }
  }

  formatLabel(file: File): string {
    const type = file.type?.toUpperCase() || '';
    if (type.includes('JPEG') || type.includes('JPG') || /\.jpe?g$/i.test(file.name)) {
      return 'JPEG';
    }
    if (type.includes('PNG') || /\.png$/i.test(file.name)) {
      return 'PNG';
    }
    if (type.includes('WEBP') || /\.webp$/i.test(file.name)) {
      return 'WEBP';
    }
    return type.replace('IMAGE/', '') || 'IMAGE';
  }

  async copySession(): Promise<void> {
    const id = this.statusSession();
    if (!id) {
      return;
    }
    try {
      await navigator.clipboard.writeText(id);
      this.notifications.success('Session ID copied.');
    } catch {
      this.notifications.warning('Could not copy session ID.');
    }
  }

  clampMaxQr(value: number): number {
    return Math.min(32, Math.max(1, Number(value) || 32));
  }

  updateBinary<K extends keyof BinaryEncoderConfig>(key: K, value: BinaryEncoderConfig[K]): void {
    this.binaryConfig.update((cfg) => ({ ...cfg, [key]: value }));
  }

  updateTile<K extends keyof TileEncoderConfig>(key: K, value: TileEncoderConfig[K]): void {
    this.tileConfig.update((cfg) => ({ ...cfg, [key]: value }));
  }

  async onEncodeFiles(files: File[]): Promise<void> {
    const selected = files[0];
    if (!selected) {
      return;
    }
    const error = validateImageFile(selected);
    if (error) {
      this.notifications.error(error);
      return;
    }
    this.clearEncodeResult();
    revokeObjectUrl(this.previewUrl());
    try {
      const loaded = await loadImageFromFile(selected);
      this.file.set(selected);
      this.previewUrl.set(loaded.objectUrl);
      this.dimensions.set({ width: loaded.width, height: loaded.height });
      const bin = this.binaryConfig();
      const recommended = this.binaryEncoder.resolveChunkSize(selected.name, selected.type, bin);
      this.binaryConfig.set({ ...bin, chunkSize: recommended });
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'Failed to load image.');
    }
  }

  removeSource(): void {
    revokeObjectUrl(this.previewUrl());
    this.file.set(null);
    this.previewUrl.set(null);
    this.dimensions.set(null);
    this.clearEncodeResult();
  }

  cancel(): void {
    this.cancelRequested.set(true);
  }

  async generate(): Promise<void> {
    const file = this.file();
    if (!file) {
      this.notifications.warning('Upload a source image first.');
      return;
    }
    this.processing.set(true);
    this.cancelRequested.set(false);
    this.clearEncodeResult();
    this.clearDecodeResult();
    this.progressMessage.set('Starting…');
    this.progressCurrent.set(0);
    this.progressTotal.set(1);

    try {
      const shouldCancel = () => this.cancelRequested();
      if (this.encodingMode() === 'BINARY') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const encoded = await this.binaryEncoder.encode(
          { file, bytes, config: this.binaryConfig() },
          (p) => {
            this.progressMessage.set(p.message);
            this.progressCurrent.set(p.current);
            this.progressTotal.set(p.total);
          },
          shouldCancel
        );
        const codes = await this.qrGenerator.generateMany(
          encoded.payloads,
          {
            errorCorrection: this.binaryConfig().errorCorrection,
            size: this.binaryConfig().qrSize,
            margin: this.binaryConfig().qrMargin
          },
          (c, t) => {
            this.progressMessage.set(`Generating QR ${c} of ${t}`);
            this.progressCurrent.set(c);
            this.progressTotal.set(t);
          },
          shouldCancel
        );
        this.fittedPreviewUrl.set(encoded.fittedPreviewUrl ?? null);
        const summary: EncodeResultSummary = {
          sessionId: encoded.sessionId,
          mode: 'BINARY',
          fileName: encoded.encodedFileName,
          fileSize: encoded.encodedSize,
          mimeType: encoded.encodedMimeType,
          qrCount: codes.length,
          chunkOrTileCount: encoded.chunkCount,
          compressionEnabled: encoded.compressionEnabled,
          fileHash: encoded.fileHash,
          width: encoded.fittedWidth,
          height: encoded.fittedHeight,
          qualityNotes: encoded.qualityNotes
        };
        this.summary.set(summary);
        this.codes.set(codes);
        this.fileSession.setEncodeResult(summary, codes);
        this.notifications.success(`Generated ${codes.length} QR codes.`);
      } else {
        const encoded = await this.tileEncoder.encode(
          { file, config: this.tileConfig() },
          (p) => {
            this.progressMessage.set(p.message);
            this.progressCurrent.set(p.current);
            this.progressTotal.set(p.total);
          },
          shouldCancel
        );
        const codes = await this.qrGenerator.generateMany(
          encoded.payloads,
          {
            errorCorrection: this.tileConfig().errorCorrection,
            size: this.tileConfig().qrSize,
            margin: this.tileConfig().qrMargin
          },
          (c, t) => {
            this.progressMessage.set(`Generating QR ${c} of ${t}`);
            this.progressCurrent.set(c);
            this.progressTotal.set(t);
          },
          shouldCancel
        );
        const summary: EncodeResultSummary = {
          sessionId: encoded.sessionId,
          mode: 'TILE',
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type,
          qrCount: codes.length,
          chunkOrTileCount: encoded.tileCount,
          compressionEnabled: false,
          fileHash: '',
          width: encoded.width,
          height: encoded.height,
          qualityNotes: encoded.qualityNotes
        };
        this.summary.set(summary);
        this.codes.set(codes);
        this.fileSession.setEncodeResult(summary, codes);
        this.notifications.success(`Generated ${codes.length} QR codes.`);
      }
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'Encoding failed.');
    } finally {
      this.processing.set(false);
      this.cancelRequested.set(false);
    }
  }

  async downloadZip(): Promise<void> {
    const summary = this.summary();
    const codes = this.codes();
    if (!summary || !codes.length) {
      return;
    }
    try {
      await this.zipExport.downloadAllAsZip(codes, summary);
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'ZIP export failed.');
    }
  }

  async onDecodeFiles(files: File[]): Promise<void> {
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

    this.clearEncodeResult();
    this.clearDecodeResult();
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
        this.selectedSession.set(sessionList[0]);
      } else {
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
    this.selectedSession.set(this.sessions().find((s) => s.sessionId === sessionId) ?? null);
    this.clearDecodeResultOnly();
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
      this.notifications.error(`Missing QR codes: ${this.missingLabel(session.missingCodes)}`);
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
      const result =
        session.mode === 'BINARY'
          ? await this.binaryReconstruction.reconstruct(payloads as BinaryQRPayload[])
          : await this.tileReconstruction.reconstruct(payloads as TileQRPayload[], {
              allowIncomplete: this.allowIncompletePreview()
            });
      revokeObjectUrl(this.result()?.previewUrl);
      this.result.set(result);
      if (result.success) {
        this.notifications.success(
          result.exactByteMatch ? 'SHA-256 verified.' : 'Visual reconstruction complete.'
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

  private clearEncodeResult(): void {
    this.codes.set([]);
    this.summary.set(null);
    revokeObjectUrl(this.fittedPreviewUrl());
    this.fittedPreviewUrl.set(null);
  }

  private clearDecodeResultOnly(): void {
    revokeObjectUrl(this.result()?.previewUrl);
    this.result.set(null);
  }

  private clearDecodeResult(): void {
    this.clearDecodeResultOnly();
    this.scanSummary.set(null);
    this.sessions.set([]);
    this.selectedSession.set(null);
  }

  ngOnDestroy(): void {
    revokeObjectUrl(this.previewUrl());
    revokeObjectUrl(this.fittedPreviewUrl());
    revokeObjectUrl(this.result()?.previewUrl);
  }
}
