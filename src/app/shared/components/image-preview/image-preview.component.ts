import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, Output, signal } from '@angular/core';

@Component({
  selector: 'app-image-preview',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './image-preview.component.html',
  styleUrl: './image-preview.component.css'
})
export class ImagePreviewComponent {
  @Input() src: string | null = null;
  @Input() alt = 'Preview';
  @Input() caption = '';
  /** Short label shown in the card header, e.g. "Source" or "Reconstructed". */
  @Input() label = '';
  /** Shows a remove button in the card header. */
  @Input() removable = false;
  @Output() removed = new EventEmitter<void>();

  readonly isOpen = signal(false);
  readonly naturalWidth = signal<number | null>(null);
  readonly naturalHeight = signal<number | null>(null);

  get dimensionsLabel(): string {
    const w = this.naturalWidth();
    const h = this.naturalHeight();
    return w && h ? `${w} × ${h} px` : '';
  }

  onImageLoad(event: Event): void {
    const img = event.target as HTMLImageElement;
    this.naturalWidth.set(img.naturalWidth || null);
    this.naturalHeight.set(img.naturalHeight || null);
  }

  open(): void {
    if (this.src) {
      this.isOpen.set(true);
    }
  }

  close(): void {
    this.isOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close();
  }
}
