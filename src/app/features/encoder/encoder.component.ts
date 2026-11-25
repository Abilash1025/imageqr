import { CommonModule } from '@angular/common';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_BINARY_CONFIG,
  DEFAULT_TILE_CONFIG,
  BinaryEncoderConfig,
  TileEncoderConfig
} from '../../core/models/encoder-config.model';
import { EncodingMode, GeneratedQRCode } from '../../core/models/qr-payload.model';
import { EncodeResultSummary } from '../../core/models/reconstruction-result.model';
import { FileSessionService } from '../../core/services/file-session.service';
import { NotificationService } from '../../core/services/notification.service';
import {
  estimateBinaryMetaOverhead,
  estimateTileMetaOverhead,
  recommendChunkSize
} from '../../core/protocol/qr-capacity';
import { FileUploadComponent } from '../../shared/components/file-upload/file-upload.component';
import { ImagePreviewComponent } from '../../shared/components/image-preview/image-preview.component';
import { ProgressIndicatorComponent } from '../../shared/components/progress-indicator/progress-indicator.component';
import { QrPreviewComponent } from '../../shared/components/qr-preview/qr-preview.component';
import { formatBytes, revokeObjectUrl, validateImageFile } from '../../shared/utils/file.util';
import { loadImageFromFile } from '../../shared/utils/image.util';
import { BinaryEncoderService } from './services/binary-encoder.service';
import { QrGeneratorService } from './services/qr-generator.service';
import { TileEncoderService } from './services/tile-encoder.service';
import { ZipExportService } from './services/zip-export.service';

@Component({
  selector: 'app-encoder',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    FileUploadComponent,
    ImagePreviewComponent,
    ProgressIndicatorComponent,
    QrPreviewComponent
  ],
  templateUrl: './encoder.component.html',
  styleUrl: './encoder.component.css'
})
export class EncoderComponent implements OnDestroy {
  private readonly binaryEncoder = inject(BinaryEncoderService);
  private readonly tileEncoder = inject(TileEncoderService);
  private readonly qrGenerator = inject(QrGeneratorService);
  private readonly zipExport = inject(ZipExportService);
  private readonly notifications = inject(NotificationService);
  private readonly fileSession = inject(FileSessionService);

  readonly formatBytes = formatBytes;

  clampMaxQr(value: number): number {
    return Math.min(32, Math.max(1, Number(value) || 32));
  }

  readonly file = signal<File | null>(null);
  readonly previewUrl = signal<string | null>(null);
  readonly dimensions = signal<{ width: number; height: number } | null>(null);
  readonly mode = signal<EncodingMode>('BINARY');
  readonly binaryConfig = signal<BinaryEncoderConfig>({ ...DEFAULT_BINARY_CONFIG });
  readonly tileConfig = signal<TileEncoderConfig>({ ...DEFAULT_TILE_CONFIG });

  readonly processing = signal(false);
  readonly progressCurrent = signal(0);
  readonly progressTotal = signal(0);
  readonly progressMessage = signal('');
  readonly cancelRequested = signal(false);

  readonly codes = signal<GeneratedQRCode[]>([]);
  readonly summary = signal<EncodeResultSummary | null>(null);
  readonly fittedPreviewUrl = signal<string | null>(null);

  readonly recommendedBinaryChunk = computed(() => {
    const f = this.file();
    const cfg = this.binaryConfig();
    if (!f) {
      return recommendChunkSize(cfg.errorCorrection, estimateBinaryMetaOverhead('image.png', 'image/png'));
    }
    return recommendChunkSize(cfg.errorCorrection, estimateBinaryMetaOverhead(f.name, f.type));
  });

  readonly recommendedTileChunk = computed(() => {
    const f = this.file();
    const cfg = this.tileConfig();
    if (!f) {
      return recommendChunkSize(cfg.errorCorrection, estimateTileMetaOverhead('image.png', 'image/png'));
    }
    return recommendChunkSize(cfg.errorCorrection, estimateTileMetaOverhead(f.name, f.type));
  });

  async onFilesSelected(files: File[]): Promise<void> {
    const selected = files[0];
    if (!selected) {
      return;
    }
    const error = validateImageFile(selected);
    if (error) {
      this.notifications.error(error);
      return;
    }

    this.clearResult();
    revokeObjectUrl(this.previewUrl());

    try {
      const loaded = await loadImageFromFile(selected);
      this.file.set(selected);
      this.previewUrl.set(loaded.objectUrl);
      this.dimensions.set({ width: loaded.width, height: loaded.height });

      const bin = this.binaryConfig();
      const recommended = this.binaryEncoder.resolveChunkSize(selected.name, selected.type, bin);
      this.binaryConfig.set({ ...bin, chunkSize: recommended });

      const tile = this.tileConfig();
      this.tileConfig.set({
        ...tile,
        secondaryChunkSize: Math.min(tile.secondaryChunkSize, this.recommendedTileChunk())
      });
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'Failed to load image.');
    }
  }

  removeFile(): void {
    revokeObjectUrl(this.previewUrl());
    this.file.set(null);
    this.previewUrl.set(null);
    this.dimensions.set(null);
    this.clearResult();
  }

  setMode(mode: EncodingMode): void {
    this.mode.set(mode);
  }

  updateBinary<K extends keyof BinaryEncoderConfig>(key: K, value: BinaryEncoderConfig[K]): void {
    this.binaryConfig.update((cfg) => ({ ...cfg, [key]: value }));
  }

  updateTile<K extends keyof TileEncoderConfig>(key: K, value: TileEncoderConfig[K]): void {
    this.tileConfig.update((cfg) => ({ ...cfg, [key]: value }));
  }

  cancel(): void {
    this.cancelRequested.set(true);
  }

  async generate(): Promise<void> {
    const file = this.file();
    if (!file) {
      this.notifications.warning('Upload an image before generating QR codes.');
      return;
    }

    this.processing.set(true);
    this.cancelRequested.set(false);
    this.clearResult();
    this.progressMessage.set('Starting…');
    this.progressCurrent.set(0);
    this.progressTotal.set(1);

    try {
      const shouldCancel = () => this.cancelRequested();
      const mode = this.mode();

      if (mode === 'BINARY') {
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
          (current, total) => {
            this.progressMessage.set(`Generating QR ${current} of ${total}`);
            this.progressCurrent.set(current);
            this.progressTotal.set(total);
          },
          shouldCancel
        );

        revokeObjectUrl(this.fittedPreviewUrl());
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
        this.finish(summary, codes);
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
          (current, total) => {
            this.progressMessage.set(`Generating QR ${current} of ${total}`);
            this.progressCurrent.set(current);
            this.progressTotal.set(total);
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
        this.finish(summary, codes);
      }
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'Encoding failed.');
    } finally {
      this.processing.set(false);
      this.cancelRequested.set(false);
    }
  }

  private finish(summary: EncodeResultSummary, codes: GeneratedQRCode[]): void {
    this.summary.set(summary);
    this.codes.set(codes);
    this.fileSession.setEncodeResult(summary, codes);
    this.notifications.success(`Generated ${codes.length} QR codes.`);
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

  async downloadPdf(): Promise<void> {
    const summary = this.summary();
    const codes = this.codes();
    if (!summary || !codes.length) {
      return;
    }
    try {
      await this.zipExport.downloadPrintablePdf(codes, summary);
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'PDF export failed.');
    }
  }

  clearResult(): void {
    this.codes.set([]);
    this.summary.set(null);
    revokeObjectUrl(this.fittedPreviewUrl());
    this.fittedPreviewUrl.set(null);
  }

  startNew(): void {
    this.removeFile();
  }

  ngOnDestroy(): void {
    revokeObjectUrl(this.previewUrl());
    revokeObjectUrl(this.fittedPreviewUrl());
  }
}
