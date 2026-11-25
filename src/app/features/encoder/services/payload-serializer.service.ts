import { Injectable } from '@angular/core';
import { QRPayload } from '../../../core/models/qr-payload.model';
import {
  deserializeFromQrText,
  serializeToQrText,
  validatePayloadStructure
} from '../../../core/protocol/payload-serializer';

@Injectable({ providedIn: 'root' })
export class PayloadSerializerService {
  serialize(payload: QRPayload): string {
    validatePayloadStructure(payload);
    return serializeToQrText(payload);
  }

  deserialize(text: string): QRPayload {
    const payload = deserializeFromQrText(text);
    validatePayloadStructure(payload);
    return payload;
  }
}
