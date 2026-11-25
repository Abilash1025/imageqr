import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { GeneratedQRCode } from '../../../core/models/qr-payload.model';
import { abbreviateSessionId, downloadBlob } from '../../utils/file.util';

@Component({
  selector: 'app-qr-preview',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './qr-preview.component.html',
  styleUrl: './qr-preview.component.css'
})
export class QrPreviewComponent {
  @Input({ required: true }) code!: GeneratedQRCode;
  @Output() download = new EventEmitter<GeneratedQRCode>();

  abbreviate = abbreviateSessionId;

  onDownload(): void {
    downloadBlob(this.code.blob, `qr-${String(this.code.index + 1).padStart(4, '0')}.png`);
    this.download.emit(this.code);
  }
}
