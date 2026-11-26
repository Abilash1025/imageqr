import { Injectable } from '@angular/core';
import JSZip from 'jszip';
import { SUPPORTED_IMAGE_TYPES } from '../../../core/models/encoder-config.model';

const ZIP_TYPES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/x-zip',
  'multipart/x-zip'
]);

const EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp'
};

@Injectable({ providedIn: 'root' })
export class ZipImportService {
  isZipFile(file: File): boolean {
    if (ZIP_TYPES.has(file.type)) {
      return true;
    }
    return /\.zip$/i.test(file.name);
  }

  /**
   * Expand selected files: keep images as-is, extract image files from ZIPs.
   */
  async expandToImageFiles(files: File[]): Promise<{ images: File[]; zipCount: number; skipped: string[] }> {
    const images: File[] = [];
    const skipped: string[] = [];
    let zipCount = 0;

    for (const file of files) {
      if (this.isZipFile(file)) {
        zipCount += 1;
        const extracted = await this.extractImagesFromZip(file);
        if (!extracted.length) {
          skipped.push(`${file.name} (no QR images found)`);
        }
        images.push(...extracted);
        continue;
      }

      if (this.isSupportedImage(file)) {
        images.push(file);
      } else {
        skipped.push(file.name);
      }
    }

    return { images, zipCount, skipped };
  }

  async extractImagesFromZip(zipFile: File): Promise<File[]> {
    const zip = await JSZip.loadAsync(await zipFile.arrayBuffer());
    const out: File[] = [];
    const entries = Object.values(zip.files).filter((entry) => !entry.dir);

    for (const entry of entries) {
      const base = entry.name.split('/').pop() ?? entry.name;
      if (base.startsWith('.') || base.toLowerCase() === 'manifest.json') {
        continue;
      }
      const mime = this.mimeFromName(base);
      if (!mime) {
        continue;
      }
      const blob = await entry.async('blob');
      if (blob.size <= 0) {
        continue;
      }
      out.push(new File([blob], base, { type: mime, lastModified: Date.now() }));
    }

    // Stable order: qr-0001… before qr-0010… when zero-padded; else localeCompare.
    out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    return out;
  }

  private isSupportedImage(file: File): boolean {
    if (SUPPORTED_IMAGE_TYPES.includes(file.type as (typeof SUPPORTED_IMAGE_TYPES)[number])) {
      return true;
    }
    return !!this.mimeFromName(file.name);
  }

  private mimeFromName(name: string): string | null {
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const mime = EXT_MIME[ext];
    return mime ?? null;
  }
}
