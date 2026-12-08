import { CommonModule } from '@angular/common';
import { Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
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
import { WorkbenchActionsService } from '../../core/services/workbench-actions.service';
import { FileUploadComponent } from '../../shared/components/file-upload/file-upload.component';
import { ImagePreviewComponent } from '../../shared/components/image-preview/image-preview.component';
import { ProgressIndicatorComponent } from '../../shared/components/progress-indicator/progress-indicator.component';
import { QrPreviewComponent } from '../../shared/components/qr-preview/qr-preview.component';
import {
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
import { ZipImportService } from '../decoder/services/zip-import.service';
import { BinaryReconstructionService } from '../reconstruction/services/binary-reconstruction.service';
import { TileReconstructionService } from '../reconstruction/services/tile-reconstruction.service';

/** Column that owns a message: 1 = source, 2 = QR set gallery, 3 = reconstructed output. */
export type NoticeZone = 'source' | 'gallery' | 'output';

export type NoticeKind = 'success' | 'warning' | 'danger';

/** Message shown inside a column (the app has no floating toasts). */
export interface SectionNotice {
  kind: NoticeKind;
  text: string;
}

export interface NextStepHint {
  icon: string;
  text: string;
  tone: 'idle' | 'busy' | 'ok' | 'warn' | 'fail';
}

/** Phone shell views from the mobile mockup (Create / Rebuild / About). */
export type MobileView = 'create' | 'rebuild' | 'about';

/** Create-flow step in the mobile shell: 1 Source, 2 Modules, 3 Output. */
export type CreateStep = 1 | 2 | 3;

export interface MobileDockAction {
  label: string;
  disabled: boolean;
  kind: 'generate' | 'goto-output' | 'clear' | 'reconstruct' | 'download';
}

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
  private readonly zipImport = inject(ZipImportService);
  private readonly binaryReconstruction = inject(BinaryReconstructionService);
  private readonly tileReconstruction = inject(TileReconstructionService);
  private readonly fileSession = inject(FileSessionService);
  private readonly actions = inject(WorkbenchActionsService);

  readonly formatBytes = formatBytes;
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

  /** Messages per column, rendered inside the column that owns them. */
  readonly notices = signal<Record<NoticeZone, SectionNotice[]>>({
    source: [],
    gallery: [],
    output: []
  });
  readonly processing = signal(false);
  /** Which column owns the current operation, so progress renders there. */
  readonly processingZone = signal<'encode' | 'scan' | 'rebuild' | null>(null);
  readonly progressCurrent = signal(0);
  readonly progressTotal = signal(0);
  readonly progressMessage = signal('');
  readonly cancelRequested = signal(false);

  /** Live / last-completed QR throughput in modules per second. */
  readonly frequencyQps = signal<number | null>(null);
  private opStartMs = 0;

  /** Mobile shell: Create / Rebuild / About (desktop ignores these). */
  readonly mobileView = signal<MobileView>('create');
  /** Mobile Create flow step (1 Source · 2 Modules · 3 Output). */
  readonly createStep = signal<CreateStep>(1);

  readonly canOpenModulesStep = computed(
    () => this.codes().length > 0 || this.sessions().length > 0
  );

  readonly canOpenOutputStep = computed(
    () => !!this.summary() || !!this.result() || !!this.fittedPreviewUrl()
  );

  /** Primary CTA in the fixed mobile dock, matching the mockup labels. */
  readonly mobileDockAction = computed<MobileDockAction>(() => {
    if (this.processing()) {
      return { label: 'Working…', disabled: true, kind: 'generate' };
    }

    if (this.mobileView() === 'rebuild') {
      const result = this.result();
      if (result?.success && result.blob) {
        return { label: 'Download reconstructed image', disabled: false, kind: 'download' };
      }
      const session = this.selectedSession();
      if (session) {
        const canRebuild =
          session.isComplete || (session.mode === 'TILE' && this.allowIncompletePreview());
        return {
          label: 'Reconstruct image',
          disabled: !canRebuild,
          kind: 'reconstruct'
        };
      }
      return { label: 'Upload QR modules or ZIP', disabled: true, kind: 'reconstruct' };
    }

    const step = this.createStep();
    if (step === 1) {
      return {
        label: 'Generate QR set',
        disabled: !this.file(),
        kind: 'generate'
      };
    }
    if (step === 2) {
      return {
        label: 'See reconstructed output',
        disabled: !this.canOpenOutputStep(),
        kind: 'goto-output'
      };
    }
    return { label: 'Start a new image', disabled: false, kind: 'clear' };
  });

  readonly statusFrequency = computed(() => {
    const qps = this.frequencyQps();
    if (qps == null || !Number.isFinite(qps)) {
      return '—';
    }
    if (qps >= 100) {
      return `${Math.round(qps)} QR/s`;
    }
    if (qps >= 10) {
      return `${qps.toFixed(1)} QR/s`;
    }
    return `${qps.toFixed(2)} QR/s`;
  });

  readonly statusQrCount = computed(() => {
    if (this.codes().length) {
      return this.codes().length;
    }
    const s = this.selectedSession();
    return s ? `${s.receivedCodes}/${s.totalCodes}` : '—';
  });

  /** True when there is anything for "Clear all" to reset. */
  private readonly hasContent = computed(
    () => !!this.file() || this.codes().length > 0 || this.sessions().length > 0 || !!this.result()
  );

  constructor() {
    // The header's "Clear all" button is enabled only when there is something to clear and nothing running.
    effect(() => this.actions.canClear.set(this.hasContent() && !this.processing()));
    this.actions.clearRequested$.pipe(takeUntilDestroyed()).subscribe(() => this.clearAll());
  }

  setMobileView(view: MobileView): void {
    this.mobileView.set(view);
    if (view === 'create' && this.createStep() === 1 && this.codes().length) {
      this.createStep.set(2);
    }
    // Rebuild is a separate upload flow: never reuse the Create QR set / encoded preview.
    // Create state stays in memory so switching back to Create still works.
    if (view === 'rebuild') {
      this.clearNotices('gallery', 'output');
    }
  }

  /** Mobile Rebuild (and desktop when empty): show the QR/ZIP drop zone. */
  showDecodeUpload(): boolean {
    if (this.mobileView() === 'rebuild') {
      return !this.selectedSession();
    }
    return !this.codes().length;
  }

  /** Generated QR gallery from Create — hidden on Rebuild so that tab stays a clean upload screen. */
  showEncodeGallery(): boolean {
    return this.codes().length > 0 && this.mobileView() !== 'rebuild';
  }

  /** Decode session tiles — used on Rebuild after upload, or on desktop when there is no encode gallery. */
  showDecodeSession(): boolean {
    if (!this.selectedSession()) {
      return false;
    }
    return this.mobileView() === 'rebuild' || !this.codes().length;
  }

  /** Encoded preview from Create (not a reconstruct). Hidden on Rebuild. */
  showEncodeOutputPreview(): boolean {
    return this.mobileView() !== 'rebuild' && !this.result() && (!!this.fittedPreviewUrl() || !!this.summary());
  }

  setCreateStep(step: CreateStep): void {
    if (step === 2 && !this.canOpenModulesStep()) {
      return;
    }
    if (step === 3 && !this.canOpenOutputStep()) {
      return;
    }
    this.mobileView.set('create');
    this.createStep.set(step);
  }

  runMobileDockAction(): void {
    const action = this.mobileDockAction();
    if (action.disabled) {
      return;
    }
    switch (action.kind) {
      case 'generate':
        void this.generate();
        break;
      case 'goto-output':
        this.setCreateStep(3);
        break;
      case 'clear':
        this.clearAll();
        break;
      case 'reconstruct':
        void this.reconstruct();
        break;
      case 'download':
        this.downloadResult();
        break;
      default: {
        const _exhaustive: never = action.kind;
        return _exhaustive;
      }
    }
  }

  /** Plain-language hint for the user's next action, derived from current state. */
  readonly nextStep = computed<NextStepHint>(() => {
    if (this.processing()) {
      return { icon: 'bi-hourglass-split', text: 'Working… please wait', tone: 'busy' };
    }

    const r = this.result();
    if (r) {
      return r.success
        ? { icon: 'bi-download', text: 'Download your reconstructed image', tone: 'ok' }
        : { icon: 'bi-x-circle-fill', text: 'Rebuild failed. Check the QR modules', tone: 'fail' };
    }

    const session = this.selectedSession();
    if (session) {
      const canRebuild = session.isComplete || (session.mode === 'TILE' && this.allowIncompletePreview());
      return canRebuild
        ? { icon: 'bi-arrow-repeat', text: 'Click Reconstruct image', tone: 'ok' }
        : {
            icon: 'bi-upload',
            text: `Upload missing QR modules: ${this.missingLabel(session.missingCodes)}`,
            tone: 'warn'
          };
    }

    if (this.sessions().length > 1) {
      return { icon: 'bi-list-check', text: 'Pick a session in column 2', tone: 'warn' };
    }

    if (this.codes().length) {
      return { icon: 'bi-file-zip', text: 'Download the ZIP to keep your QR set', tone: 'ok' };
    }

    if (this.file()) {
      return { icon: 'bi-qr-code', text: 'Click Generate QR set', tone: 'ok' };
    }

    return {
      icon: 'bi-cloud-arrow-up',
      text: 'Upload an image to encode, or QR modules to decode',
      tone: 'idle'
    };
  });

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

  noticeIcon(kind: NoticeKind): string {
    switch (kind) {
      case 'success':
        return 'bi-check-circle-fill';
      case 'warning':
        return 'bi-exclamation-triangle-fill';
      case 'danger':
        return 'bi-x-octagon-fill';
      default: {
        const _exhaustive: never = kind;
        return _exhaustive;
      }
    }
  }

  noticesFor(zone: NoticeZone): SectionNotice[] {
    return this.notices()[zone];
  }

  dismissNotice(zone: NoticeZone, index: number): void {
    this.notices.update((all) => ({ ...all, [zone]: all[zone].filter((_, i) => i !== index) }));
  }

  private notify(zone: NoticeZone, kind: NoticeKind, text: string): void {
    this.notices.update((all) =>
      all[zone].some((n) => n.kind === kind && n.text === text)
        ? all
        : { ...all, [zone]: [...all[zone], { kind, text }] }
    );
  }

  private clearNotices(...zones: NoticeZone[]): void {
    this.notices.update((all) => {
      const next = { ...all };
      for (const zone of zones) {
        next[zone] = [];
      }
      return next;
    });
  }

  private summarizeList(items: string[], max = 3): string {
    const shown = items.slice(0, max).join(', ');
    return items.length > max ? `${shown} and ${items.length - max} more` : shown;
  }

  private errorText(err: unknown, fallback: string): string {
    return err instanceof Error && err.message ? err.message : fallback;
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
    this.clearNotices('source');
    const error = validateImageFile(selected);
    if (error) {
      this.notify('source', 'danger', error);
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
      console.error('Failed to load source image', err);
      this.notify('source', 'danger', this.errorText(err, 'Failed to load image.'));
    }
  }

  removeSource(): void {
    revokeObjectUrl(this.previewUrl());
    this.file.set(null);
    this.previewUrl.set(null);
    this.dimensions.set(null);
    this.clearNotices('source');
    this.clearEncodeResult();
  }

  cancel(): void {
    this.cancelRequested.set(true);
  }

  async generate(): Promise<void> {
    const file = this.file();
    if (!file) {
      this.notify('source', 'warning', 'Upload a source image first.');
      return;
    }
    this.processing.set(true);
    this.processingZone.set('encode');
    this.cancelRequested.set(false);
    this.clearNotices('source');
    this.clearEncodeResult();
    this.clearDecodeResult();
    this.beginFrequencyTracking();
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
            this.tickFrequency(p.current);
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
            this.tickFrequency(c);
          },
          shouldCancel
        );
        this.tickFrequency(codes.length);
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
        this.notify('gallery', 'success', `Generated ${codes.length} QR modules.`);
      } else {
        const encoded = await this.tileEncoder.encode(
          { file, config: this.tileConfig() },
          (p) => {
            this.progressMessage.set(p.message);
            this.progressCurrent.set(p.current);
            this.progressTotal.set(p.total);
            this.tickFrequency(p.current);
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
            this.tickFrequency(c);
          },
          shouldCancel
        );
        this.tickFrequency(codes.length);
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
        this.notify('gallery', 'success', `Generated ${codes.length} QR modules.`);
      }
      this.mobileView.set('create');
      this.createStep.set(2);
    } catch (err) {
      console.error('Encoding failed', err);
      this.notify('source', 'danger', this.errorText(err, 'Encoding failed.'));
    } finally {
      this.processing.set(false);
      this.processingZone.set(null);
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
      console.error('ZIP export failed', err);
      this.notify('gallery', 'danger', this.errorText(err, 'ZIP export failed.'));
    }
  }

  async onDecodeFiles(files: File[]): Promise<void> {
    if (!files.length) {
      return;
    }

    // Rebuild (mobile) must keep the Create QR set intact; only reset decode/output state.
    // Desktop decode still clears encode when starting a fresh scan from an empty gallery.
    if (this.mobileView() === 'rebuild') {
      this.clearDecodeResult();
    } else {
      this.clearEncodeResult();
      this.clearDecodeResult();
    }
    this.processing.set(true);
    this.processingZone.set('scan');
    this.cancelRequested.set(false);
    this.beginFrequencyTracking();
    this.progressMessage.set('Preparing decode files…');
    this.progressCurrent.set(0);
    this.progressTotal.set(1);

    try {
      const { images, zipCount, skipped } = await this.zipImport.expandToImageFiles(files);
      if (skipped.length) {
        this.notify('gallery', 'warning', `Skipped: ${this.summarizeList(skipped)}`);
      }

      const invalid: string[] = [];
      const validImages = images.filter((f) => {
        const err = validateImageFile(f);
        if (err) {
          invalid.push(`${f.name}: ${err}`);
          return false;
        }
        return true;
      });
      if (invalid.length) {
        this.notify('gallery', 'warning', this.summarizeList(invalid, 2));
      }

      if (!validImages.length) {
        this.notify(
          'gallery',
          'danger',
          zipCount
            ? 'No valid QR images found in the ZIP (or selection).'
            : 'No valid QR images selected. Upload PNG/JPG/WEBP files or an ImageQR ZIP.'
        );
        return;
      }

      this.progressMessage.set(
        zipCount ? `Scanning ${validImages.length} QR image(s) from ZIP…` : 'Scanning QR images…'
      );
      this.progressCurrent.set(0);
      this.progressTotal.set(validImages.length);

      const items = await this.scanner.scanFiles(
        validImages,
        (current, total) => {
          this.progressCurrent.set(current);
          this.progressTotal.set(total);
          this.progressMessage.set(`Scanned ${current} of ${total}`);
          this.tickFrequency(current);
        },
        () => this.cancelRequested()
      );
      this.tickFrequency(items.length);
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
        this.notify('gallery', 'warning', 'No valid ImageQR payloads were found.');
      } else {
        const sourceNote = zipCount ? ' from ZIP' : '';
        this.notify(
          'gallery',
          'success',
          `Scanned ${built.summary.scanned} valid QR payload(s)${sourceNote}.`
        );
      }
    } catch (err) {
      console.error('Scanning failed', err);
      this.notify('gallery', 'danger', this.errorText(err, 'Scanning failed.'));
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
    this.clearNotices('output');
    const session = this.selectedSession();
    if (!session) {
      this.notify('output', 'warning', 'Select a session first.');
      return;
    }
    if (!session.isComplete && !(session.mode === 'TILE' && this.allowIncompletePreview())) {
      this.notify('output', 'danger', `Missing QR codes: ${this.missingLabel(session.missingCodes)}`);
      return;
    }

    this.processing.set(true);
    this.processingZone.set('rebuild');
    this.beginFrequencyTracking();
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
      this.tickFrequency(Math.max(1, payloads.length));
      revokeObjectUrl(this.result()?.previewUrl);
      this.result.set(result);
      // Success and failure details render in the Reconstructed Output column itself
      // (status pill, metrics, and the result's own error alert).
      if (this.mobileView() === 'create') {
        this.createStep.set(3);
      }
    } catch (err) {
      console.error('Reconstruction failed', err);
      this.notify('output', 'danger', this.errorText(err, 'Reconstruction failed.'));
    } finally {
      this.processing.set(false);
      this.processingZone.set(null);
    }
  }

  downloadResult(): void {
    const result = this.result();
    if (!result?.blob) {
      return;
    }
    downloadBlob(result.blob, result.fileName || 'reconstructed-image');
  }

  private beginFrequencyTracking(): void {
    this.opStartMs = performance.now();
    this.frequencyQps.set(null);
  }

  private tickFrequency(completedUnits: number): void {
    const elapsedSec = (performance.now() - this.opStartMs) / 1000;
    if (elapsedSec <= 0 || completedUnits <= 0) {
      return;
    }
    this.frequencyQps.set(completedUnits / elapsedSec);
  }

  /** Resets the whole workbench: source image, QR modules/sessions, output and notices. */
  clearAll(): void {
    if (this.processing()) {
      return;
    }
    this.removeSource();
    this.clearDecodeResult();
    this.allowIncompletePreview.set(false);
    this.frequencyQps.set(null);
    this.mobileView.set('create');
    this.createStep.set(1);
  }

  private clearEncodeResult(): void {
    this.clearNotices('gallery');
    this.codes.set([]);
    this.summary.set(null);
    revokeObjectUrl(this.fittedPreviewUrl());
    this.fittedPreviewUrl.set(null);
  }

  private clearDecodeResultOnly(): void {
    revokeObjectUrl(this.result()?.previewUrl);
    this.result.set(null);
    this.clearNotices('output');
  }

  private clearDecodeResult(): void {
    this.clearDecodeResultOnly();
    this.clearNotices('gallery');
    this.scanSummary.set(null);
    this.sessions.set([]);
    this.selectedSession.set(null);
  }

  ngOnDestroy(): void {
    this.actions.canClear.set(false);
    revokeObjectUrl(this.previewUrl());
    revokeObjectUrl(this.fittedPreviewUrl());
    revokeObjectUrl(this.result()?.previewUrl);
  }
}
