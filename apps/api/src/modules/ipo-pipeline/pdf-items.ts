/* eslint-disable @typescript-eslint/no-var-requires */
import type { PdfItem } from './sebi-parse';

/**
 * A PDF's text as positioned items — what `parseSebiStatus` reads. Same pdfjs
 * build and the same no-canvas posture as `nse-parsers/extract-text.ts`: text
 * only, nothing drawn (the "Cannot polyfill DOMMatrix" notice is harmless).
 */
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js') as {
  getDocument(src: { data: Uint8Array; disableFontFace?: boolean; verbosity?: number }): { promise: Promise<any> };
};

export async function pdfItems(buf: Buffer | Uint8Array): Promise<PdfItem[]> {
  // pdfjs refuses a Node Buffer, so copy into a plain Uint8Array.
  const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).slice();
  const doc = await pdfjs.getDocument({ data, disableFontFace: true, verbosity: 0 }).promise;
  const out: PdfItem[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    for (const it of tc.items as { str: string; transform: number[] }[]) {
      const s = String(it.str ?? '');
      if (!s.trim()) continue;
      out.push({ p, x: Math.round(it.transform[4] * 10) / 10, y: Math.round(it.transform[5] * 10) / 10, s });
    }
  }
  return out;
}

/**
 * The plain text of a PDF's first `n` pages, one string per page (2026-12-09,
 * for reading a DRHP's cover). pdfjs parses only the pages asked for, so a
 * 430-page prospectus costs no more than its cover.
 */
export async function pdfFirstPages(buf: Buffer | Uint8Array, n: number): Promise<string[]> {
  const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).slice();
  const doc = await pdfjs.getDocument({ data, disableFontFace: true, verbosity: 0 }).promise;
  const out: string[] = [];
  try {
    for (let p = 1; p <= Math.min(n, doc.numPages); p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      out.push((tc.items as { str: string }[]).map((i) => i.str).join(' '));
    }
  } finally {
    await doc.destroy?.();
  }
  return out;
}
