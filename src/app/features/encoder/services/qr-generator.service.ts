import { Injectable } from '@angular/core';
import QRCode from 'qrcode';
import { GeneratedQRCode, QRPayload, QrErrorCorrection } from '../../../core/models/qr-payload.model';
import { PayloadSerializerService } from './payload-serializer.service';
import { maxSafeQrTextChars } from '../../../core/protocol/qr-capacity';

export interface QrRenderOptions {
  errorCorrection: QrErrorCorrection;
  size: number;
  margin: number;
}

@Injectable({ providedIn: 'root' })
export class QrGeneratorService {
  constructor(private readonly serializer: PayloadSerializerService) {}

  assertFits(payloadText: string, errorCorrection: QrErrorCorrection): void {
    const maxChars = maxSafeQrTextChars(errorCorrection);
    if (payloadText.length > maxChars) {
      throw new Error(
        `Encoded payload is ${payloadText.length} chars but the safe scan limit is ${maxChars}. Reduce chunk size.`
      );
    }
  }

  async generateOne(
    payload: QRPayload,
    options: QrRenderOptions
  ): Promise<GeneratedQRCode> {
    const text = this.serializer.serialize(payload);
    this.assertFits(text, options.errorCorrection);

    // Larger modules + quiet zone improve jsQR success rate for denser payloads.
    const size = Math.max(512, options.size || 768);
    const margin = Math.max(4, options.margin ?? 4);

    const dataUrl = await QRCode.toDataURL(text, {
      errorCorrectionLevel: options.errorCorrection,
      width: size,
      margin,
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    });

    const blob = await (await fetch(dataUrl)).blob();
    return {
      index: payload.index,
      total: payload.total,
      sessionId: payload.sessionId,
      payload,
      dataUrl,
      blob,
      label: `${String(payload.index + 1).padStart(3, '0')} / ${payload.total}`
    };
  }

  async generateMany(
    payloads: QRPayload[],
    options: QrRenderOptions,
    onProgress?: (current: number, total: number) => void,
    shouldCancel?: () => boolean
  ): Promise<GeneratedQRCode[]> {
    const results: GeneratedQRCode[] = [];
    for (let i = 0; i < payloads.length; i++) {
      if (shouldCancel?.()) {
        throw new Error('QR generation was cancelled.');
      }
      results.push(await this.generateOne(payloads[i], options));
      onProgress?.(i + 1, payloads.length);
      if (i % 2 === 1) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    return results;
  }
}
