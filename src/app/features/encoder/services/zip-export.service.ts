import { Injectable } from '@angular/core';
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import { GeneratedQRCode } from '../../../core/models/qr-payload.model';
import { EncodeResultSummary } from '../../../core/models/reconstruction-result.model';
import { buildQrSetBaseName, downloadBlob } from '../../../shared/utils/file.util';

@Injectable({ providedIn: 'root' })
export class ZipExportService {
  async downloadAllAsZip(codes: GeneratedQRCode[], summary: EncodeResultSummary): Promise<void> {
    const baseName = buildQrSetBaseName(summary.fileName);
    const zip = new JSZip();
    const folder = zip.folder(baseName);
    if (!folder) {
      throw new Error('Unable to create ZIP folder.');
    }

    const manifest = {
      app: 'ImageQR',
      protocolVersion: 1,
      sessionId: summary.sessionId,
      mode: summary.mode,
      fileName: summary.fileName,
      mimeType: summary.mimeType,
      fileSize: summary.fileSize,
      fileHash: summary.fileHash,
      qrCount: codes.length,
      chunkOrTileCount: summary.chunkOrTileCount,
      compressionEnabled: summary.compressionEnabled,
      qualityNotes: summary.qualityNotes,
      generatedAt: new Date().toISOString()
    };
    folder.file('manifest.json', JSON.stringify(manifest, null, 2));

    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      const name = `qr-${String(code.index + 1).padStart(4, '0')}-of-${code.total}.png`;
      folder.file(name, code.blob);
      if (i % 25 === 24) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    downloadBlob(blob, `${baseName}.zip`);
  }

  async downloadPrintablePdf(codes: GeneratedQRCode[], summary: EncodeResultSummary): Promise<void> {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 36;
    const cols = 3;
    const gap = 12;
    const cellW = (pageWidth - margin * 2 - gap * (cols - 1)) / cols;
    const cellH = cellW + 28;
    let col = 0;
    let y = margin;

    pdf.setFontSize(12);
    pdf.text(`ImageQR session ${summary.sessionId.slice(0, 8)} — ${codes.length} codes`, margin, y);
    y += 24;

    for (let i = 0; i < codes.length; i++) {
      if (y + cellH > pageHeight - margin) {
        pdf.addPage();
        y = margin;
        col = 0;
      }
      const x = margin + col * (cellW + gap);
      pdf.addImage(codes[i].dataUrl, 'PNG', x, y, cellW, cellW);
      pdf.setFontSize(9);
      pdf.text(`${i + 1}/${codes.length}`, x, y + cellW + 12);

      col++;
      if (col >= cols) {
        col = 0;
        y += cellH;
      }

      if (i % 20 === 19) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    pdf.save(`imageqr-${summary.sessionId.slice(0, 8)}.pdf`);
  }
}
