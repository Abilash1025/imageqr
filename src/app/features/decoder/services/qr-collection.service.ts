import { Injectable } from '@angular/core';
import { QRPayload } from '../../../core/models/qr-payload.model';
import { DecodedQRItem, QRSession, QRSessionSlot, ScanSummary } from '../../../core/models/qr-session.model';
import { PayloadValidatorService } from './payload-validator.service';

@Injectable({ providedIn: 'root' })
export class QrCollectionService {
  constructor(private readonly validator: PayloadValidatorService) {}

  buildSessions(items: DecodedQRItem[]): {
    summary: ScanSummary;
    sessions: Map<string, QRSession>;
    annotated: DecodedQRItem[];
  } {
    const sessions = new Map<string, Map<number, { payload: QRPayload; duplicates: number }>>();
    let failed = 0;
    let invalid = 0;
    let scanned = 0;
    let duplicates = 0;
    const annotated: DecodedQRItem[] = [];

    for (const item of items) {
      if (!item.success || !item.payload) {
        failed++;
        annotated.push(item);
        continue;
      }

      try {
        this.validator.validate(item.payload);
      } catch (error) {
        invalid++;
        annotated.push({
          ...item,
          success: false,
          error: error instanceof Error ? error.message : 'Invalid payload'
        });
        continue;
      }

      scanned++;
      const payload = item.payload;
      if (!sessions.has(payload.sessionId)) {
        sessions.set(payload.sessionId, new Map());
      }
      const map = sessions.get(payload.sessionId)!;
      const existing = map.get(payload.index);
      if (existing) {
        existing.duplicates += 1;
        duplicates++;
        annotated.push({ ...item, isDuplicate: true });
      } else {
        map.set(payload.index, { payload, duplicates: 0 });
        annotated.push(item);
      }
    }

    const built = new Map<string, QRSession>();
    for (const [sessionId, indexMap] of sessions.entries()) {
      const allPayloads = [...indexMap.values()].map((v) => v.payload);
      const anyPayload =
        allPayloads.find((p) => p.type === 'BINARY' && !!p.meta.fileHash) ??
        allPayloads.find((p) => p.type === 'TILE') ??
        allPayloads[0];
      if (!anyPayload) {
        continue;
      }
      const total = anyPayload.total;
      const slots: QRSessionSlot[] = [];
      const missing: number[] = [];
      const duplicateCodes: number[] = [];
      let received = 0;

      for (let i = 0; i < total; i++) {
        const entry = indexMap.get(i);
        if (!entry) {
          missing.push(i);
          slots.push({ index: i, status: 'missing', duplicateCount: 0 });
        } else {
          received++;
          if (entry.duplicates > 0) {
            duplicateCodes.push(i);
          }
          slots.push({
            index: i,
            status: entry.duplicates > 0 ? 'duplicate' : 'received',
            payload: entry.payload,
            duplicateCount: entry.duplicates
          });
        }
      }

      const fileName =
        anyPayload.type === 'BINARY' ? anyPayload.meta.fileName : anyPayload.meta.fileName;
      const mimeType =
        anyPayload.type === 'BINARY' ? anyPayload.meta.mimeType : anyPayload.meta.mimeType;

      built.set(sessionId, {
        sessionId,
        mode: anyPayload.type,
        totalCodes: total,
        receivedCodes: received,
        missingCodes: missing,
        duplicateCodes,
        invalidCount: 0,
        isComplete: missing.length === 0,
        slots,
        metaSummary:
          anyPayload.type === 'BINARY'
            ? `Binary · ${total} chunks · ${fileName}`
            : `Tile · ${anyPayload.meta.rows}×${anyPayload.meta.columns} · ${fileName}`,
        fileName,
        mimeType
      });
    }

    return {
      summary: {
        uploaded: items.length,
        scanned,
        failed,
        duplicates,
        invalid,
        sessions: [...built.keys()]
      },
      sessions: built,
      annotated
    };
  }

  getOrderedPayloads(session: QRSession): QRPayload[] {
    if (!session.isComplete) {
      throw new Error('Session is incomplete. Missing QR codes must be supplied first.');
    }
    return session.slots.map((slot) => {
      if (!slot.payload) {
        throw new Error(`Missing payload at index ${slot.index}.`);
      }
      return slot.payload;
    });
  }
}
