import { canvasToBlob, loadImageFromFile } from './image.util';

export interface FittedImageBytes {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
  width: number;
  height: number;
  notes: string[];
  wasModified: boolean;
}

function supportsWebpEncoding(): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    return canvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

async function encodeCanvas(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Uint8Array> {
  const blob = await canvasToBlob(canvas, mimeType, quality);
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Downscale + compress an image to fit `maxBytes`, maximizing visual size.
 * Prefers WebP when available, otherwise JPEG.
 */
export async function fitImageBytesToBudget(
  file: File,
  maxBytes: number,
  options?: { minEdgePx?: number }
): Promise<FittedImageBytes> {
  const notes: string[] = [];
  const loaded = await loadImageFromFile(file);
  const minEdge = options?.minEdgePx ?? 240;
  const useWebp = supportsWebpEncoding();
  const mimeType = useWebp ? 'image/webp' : 'image/jpeg';
  const ext = useWebp ? 'webp' : 'jpg';

  try {
    const { image, width, height } = loaded;
    let best: FittedImageBytes | null = null;

    // Binary-search scale to maximize size under budget at a solid quality.
    let low = 0.05;
    let high = Math.min(1, 720 / Math.max(width, height));
    let quality = useWebp ? 0.82 : 0.78;

    for (let pass = 0; pass < 2; pass++) {
      low = 0.05;
      high = Math.min(1, (pass === 0 ? 720 : 560) / Math.max(width, height));
      for (let i = 0; i < 12; i++) {
        const scale = (low + high) / 2;
        const outW = Math.max(32, Math.round(width * scale));
        const outH = Math.max(32, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas is not available in this browser.');
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, outW, outH);

        const bytes = await encodeCanvas(canvas, mimeType, quality);
        const candidate: FittedImageBytes = {
          bytes,
          mimeType,
          fileName: file.name.replace(/\.[^.]+$/, '') + `-fitted.${ext}`,
          width: outW,
          height: outH,
          notes: [],
          wasModified: true
        };

        if (bytes.length <= maxBytes) {
          best = candidate;
          low = scale; // try larger
        } else {
          high = scale; // too big
        }
      }

      if (best && Math.min(best.width, best.height) >= minEdge) {
        break;
      }
      // Second pass: lower quality to hit min edge if needed.
      quality = useWebp ? 0.62 : 0.55;
    }

    // Final fallback: keep shrinking until under budget.
    if (!best || best.bytes.length > maxBytes) {
      let scale = Math.min(1, 480 / Math.max(width, height));
      quality = 0.7;
      for (let attempt = 0; attempt < 30; attempt++) {
        const outW = Math.max(32, Math.round(width * scale));
        const outH = Math.max(32, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas is not available in this browser.');
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, outW, outH);
        const bytes = await encodeCanvas(canvas, mimeType, quality);
        best = {
          bytes,
          mimeType,
          fileName: file.name.replace(/\.[^.]+$/, '') + `-fitted.${ext}`,
          width: outW,
          height: outH,
          notes: [],
          wasModified: true
        };
        if (bytes.length <= maxBytes) {
          break;
        }
        if (quality > 0.35) {
          quality -= 0.08;
        } else {
          scale *= 0.82;
          quality = 0.6;
        }
      }
    }

    if (!best || best.bytes.length > maxBytes) {
      throw new Error(
        `Could not shrink the image enough to fit ${maxBytes} bytes across the max QR limit. Raise Max QR codes.`
      );
    }

    notes.push(
      `Fitted to ${best.width}×${best.height} ${mimeType === 'image/webp' ? 'WebP' : 'JPEG'} (${best.bytes.length} bytes) for the QR budget.`
    );
    if (Math.min(best.width, best.height) < minEdge) {
      notes.push(
        `Short edge is ${Math.min(best.width, best.height)}px (below preferred ${minEdge}px). Raise Max QR codes for sharper results.`
      );
    }
    return { ...best, notes };
  } finally {
    URL.revokeObjectURL(loaded.objectUrl);
  }
}
