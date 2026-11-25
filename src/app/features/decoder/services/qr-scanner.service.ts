import { Injectable } from '@angular/core';
import jsQR from 'jsqr';
import { DecodedQRItem } from '../../../core/models/qr-session.model';
import { PayloadSerializerService } from '../../encoder/services/payload-serializer.service';
import { loadImageFromFile } from '../../../shared/utils/image.util';

@Injectable({ providedIn: 'root' })
export class QrScannerService {
  constructor(private readonly serializer: PayloadSerializerService) {}

  private tryDecode(imageData: ImageData): string | null {
    const result = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'attemptBoth'
    });
    return result?.data || null;
  }

  private scanAtScale(
    image: CanvasImageSource,
    srcW: number,
    srcH: number,
    scale: number
  ): string | null {
    const width = Math.max(32, Math.round(srcW * scale));
    const height = Math.max(32, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return null;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, width, height);
    return this.tryDecode(ctx.getImageData(0, 0, width, height));
  }

  private extractQrText(image: HTMLImageElement): string | null {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;

    // Prefer upscaling small QR renders; also try slight downscales.
    const targetScales = [1, 1.5, 2, 2.5, 0.85, 0.7];
    const scales = new Set<number>();
    for (const s of targetScales) {
      scales.add(s);
    }
    // Ensure we try around 512–800px on the long edge for dense codes.
    const longEdge = Math.max(width, height);
    if (longEdge > 0) {
      for (const target of [512, 640, 768, 896]) {
        scales.add(target / longEdge);
      }
    }

    for (const scale of [...scales].sort((a, b) => b - a)) {
      if (scale <= 0) {
        continue;
      }
      const text = this.scanAtScale(image, width, height, scale);
      if (text) {
        return text;
      }
    }
    return null;
  }

  async scanFile(file: File): Promise<DecodedQRItem> {
    let objectUrl: string | undefined;
    try {
      const loaded = await loadImageFromFile(file);
      objectUrl = loaded.objectUrl;
      const text = this.extractQrText(loaded.image);

      if (!text) {
        return {
          sourceName: file.name,
          success: false,
          error: 'No QR code detected in this image. Try regenerating at a larger QR size.'
        };
      }

      try {
        const payload = this.serializer.deserialize(text);
        return { sourceName: file.name, success: true, payload };
      } catch (error) {
        return {
          sourceName: file.name,
          success: false,
          error: error instanceof Error ? error.message : 'Invalid ImageQR payload.'
        };
      }
    } catch (error) {
      return {
        sourceName: file.name,
        success: false,
        error: error instanceof Error ? error.message : 'Failed to scan image.'
      };
    } finally {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }

  async scanFiles(
    files: File[],
    onProgress?: (current: number, total: number) => void,
    shouldCancel?: () => boolean
  ): Promise<DecodedQRItem[]> {
    const results: DecodedQRItem[] = [];
    const batchSize = 2;
    for (let i = 0; i < files.length; i += batchSize) {
      if (shouldCancel?.()) {
        throw new Error('Scanning was cancelled.');
      }
      const batch = files.slice(i, i + batchSize);
      const batchResults = await Promise.all(batch.map((f) => this.scanFile(f)));
      results.push(...batchResults);
      onProgress?.(Math.min(i + batch.length, files.length), files.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    return results;
  }
}
