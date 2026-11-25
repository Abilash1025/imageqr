import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-file-upload',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './file-upload.component.html',
  styleUrl: './file-upload.component.css'
})
export class FileUploadComponent {
  @Input() multiple = false;
  @Input() accept = 'image/png,image/jpeg,image/webp';
  @Input() title = 'Drop images here';
  @Input() subtitle = 'or click to browse';
  @Input() disabled = false;
  @Input() webkitdirectory = false;

  @Output() filesSelected = new EventEmitter<File[]>();

  dragging = false;

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (!this.disabled) {
      this.dragging = true;
    }
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragging = false;
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging = false;
    if (this.disabled) {
      return;
    }
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length) {
      this.filesSelected.emit(this.multiple ? files : [files[0]]);
    }
  }

  onInputChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (files.length) {
      this.filesSelected.emit(this.multiple ? files : [files[0]]);
    }
    input.value = '';
  }
}
