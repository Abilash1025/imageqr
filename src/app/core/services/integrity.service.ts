import { Injectable } from '@angular/core';
import { hexFromBytes } from '../../shared/utils/binary.util';

@Injectable({ providedIn: 'root' })
export class IntegrityService {
  async sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
    const source = data instanceof Uint8Array ? data : new Uint8Array(data);
    const copy = new Uint8Array(source.byteLength);
    copy.set(source);
    const digest = await crypto.subtle.digest('SHA-256', copy);
    return hexFromBytes(new Uint8Array(digest));
  }

  async verifySha256(data: ArrayBuffer | Uint8Array, expectedHex: string): Promise<boolean> {
    const actual = await this.sha256Hex(data);
    return actual.toLowerCase() === expectedHex.toLowerCase();
  }
}
