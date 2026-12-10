/**
 * Reading a DRHP's cover pages (2026-12-09).
 *
 * Sir asked for each pipeline company's issue size and BRLMs. SEBI's lists and
 * NSE's offer-document feed carry neither; the DRHP's first two pages carry both,
 * plus the registrar, the exchanges, the promoters and the company's website.
 *
 * Operator decisions (2026-12-09): download the PDF to read it and throw it away
 * (nothing is kept or re-hosted); read only RECENT filings (last 12 months) of
 * companies NOT yet in the IPO catalogue; Claude turns the cover text into fields,
 * because the BRLM and offer tables are laid out a dozen different ways.
 *
 * Everything here is pure, so it is tested apart from the network and the model:
 * the ZIP reader (NSE ships SME drafts as a ZIP of the DRHP plus its abridged
 * prospectus), and the defence around the model's JSON — a figure the document
 * does not state must come back absent, never guessed.
 */
import { inflateRawSync } from 'zlib';
import type { PipelineDetails } from '@investoyard/shared-types';

/* ── ZIP ─────────────────────────────────────────────────────────────── */

interface ZipEntry { name: string; method: number; compSize: number; size: number; localOffset: number }

/** The entries of a ZIP, read from its central directory (sizes there are always right, even with data descriptors). */
export function zipEntries(buf: Buffer): ZipEntry[] {
  // End of central directory: signature 0x06054b50, within the last 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a ZIP file (no central directory).');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: ZipEntry[] = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged ZIP central directory.');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    out.push({ name, method, compSize, size, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function entryData(buf: Buffer, e: ZipEntry): Buffer {
  const p = e.localOffset;
  if (buf.readUInt32LE(p) !== 0x04034b50) throw new Error(`Damaged ZIP entry ${e.name}.`);
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const raw = buf.subarray(start, start + e.compSize);
  if (e.method === 0) return Buffer.from(raw);
  if (e.method === 8) return inflateRawSync(raw);
  throw new Error(`Unsupported ZIP compression (${e.method}) in ${e.name}.`);
}

/**
 * The offer document inside an NSE ZIP: the LARGEST PDF that is not the
 * abridged prospectus (NSE packs the draft and its abridged version together).
 */
export function pickPdfFromZip(buf: Buffer): { name: string; data: Buffer } {
  const pdfs = zipEntries(buf).filter((e) => /\.pdf$/i.test(e.name) && !e.name.endsWith('/'));
  if (!pdfs.length) throw new Error('The ZIP holds no PDF.');
  const main = pdfs.filter((e) => !/abridg/i.test(e.name));
  const pick = (main.length ? main : pdfs).sort((a, b) => b.size - a.size)[0];
  return { name: pick.name, data: entryData(buf, pick) };
}

export const isZip = (b: Buffer) => b.length > 4 && b.readUInt32LE(0) === 0x04034b50;
export const isPdf = (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-';

/* ── the model ──────────────────────────────────────────────────────── */

export const DRHP_SYSTEM = [
  'You read the cover pages of an Indian IPO offer document (DRHP, UDRHP, RHP or prospectus) and return JSON only.',
  'Return ONLY what the text states. A figure shown as [●], [•] or left blank is NOT stated — leave that field out. Never calculate, estimate or guess.',
  'Share counts are plain integers (19,700,000 or 1,97,00,000 → 19700000). Rupee amounts are in CRORE (₹ 500 million → 50; ₹ 1,200 lakh → 12; ₹ 250 crore → 250).',
  'If an offer component is stated BOTH as shares and as rupees, give both.',
  'brlms: the book running lead managers (or lead manager on an SME issue) — company names only, no contact people, no "Limited" dropped, in the order printed.',
  'registrar: the registrar to the offer, company name only.',
  'website: the issuer company\'s own website as printed (not a lead manager\'s or registrar\'s).',
  'promoters: the individuals or entities named as the promoters of the company.',
  'exchanges: the stock exchanges the shares are proposed to be listed on, as "NSE", "BSE", "NSE Emerge" or "BSE SME".',
  'faceValue: face value per share in rupees.',
  'mechanism: "book built" or "fixed price".',
].join('\n');

export const DRHP_USER = (text: string) => [
  'Cover pages of the offer document:',
  '"""',
  text,
  '"""',
  '',
  'Return JSON with these keys (omit any the text does not state):',
  '{"company": string, "fresh": {"shares": int, "crore": number}, "ofs": {"shares": int, "crore": number}, "total": {"shares": int, "crore": number},',
  ' "brlms": [string], "registrar": string, "website": string, "promoters": [string], "exchanges": [string], "faceValue": number, "mechanism": string}',
].join('\n');

const num = (v: unknown, max: number): number | undefined => {
  const n = typeof v === 'string' ? Number(v.replace(/[,\s₹]/g, '')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
};
const str = (v: unknown, max = 160): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s || /^\[?[●•.\-–—]*\]?$/.test(s) || s.length > max) return undefined;
  return s;
};
const list = (v: unknown, maxItems: number): string[] =>
  Array.isArray(v) ? [...new Set(v.map((x) => str(x)).filter((x): x is string => !!x))].slice(0, maxItems) : [];

function leg(v: unknown): { shares?: number; crore?: number } | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const shares = num(o.shares, 5e10);
  const crore = num(o.crore, 5e5);
  if (shares === undefined && crore === undefined) return undefined;
  return { ...(shares !== undefined ? { shares: Math.round(shares) } : {}), ...(crore !== undefined ? { crore: Math.round(crore * 100) / 100 } : {}) };
}

/** A website as a clean https origin, or nothing. */
export function cleanWebsite(v: unknown): string | undefined {
  const s = str(v, 200);
  if (!s) return undefined;
  const raw = s.replace(/^(website\s*:?\s*)/i, '').split(/[\s;,]/)[0];
  if (raw.includes('@')) return undefined; // an email address, not a website
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return undefined;
    return `https://${u.hostname.toLowerCase()}`;
  } catch { return undefined; }
}

const EXCHANGES = ['NSE', 'BSE', 'NSE Emerge', 'BSE SME'];

/**
 * The model's answer → stored details. Tolerates a fenced block or prose around
 * the JSON; drops every malformed field rather than writing it through.
 */
export function parseDrhpJson(text: string): Omit<PipelineDetails, 'doc' | 'readAt'> {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The model returned no JSON.');
  let o: Record<string, unknown>;
  try { o = JSON.parse(m[0]); } catch { throw new Error('The model returned malformed JSON.'); }
  const mech = str(o.mechanism)?.toLowerCase();
  const out: Omit<PipelineDetails, 'doc' | 'readAt'> = {
    company: str(o.company),
    fresh: leg(o.fresh),
    ofs: leg(o.ofs),
    total: leg(o.total),
    brlms: list(o.brlms, 10),
    registrar: str(o.registrar),
    website: cleanWebsite(o.website),
    promoters: list(o.promoters, 12),
    exchanges: list(o.exchanges, 4).filter((x) => EXCHANGES.includes(x)),
    faceValue: num(o.faceValue, 10_000),
    mechanism: mech === 'book built' || mech === 'fixed price' ? mech : undefined,
  };
  for (const k of Object.keys(out) as (keyof typeof out)[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** The text of the first pages, trimmed for the model: whitespace collapsed, capped. */
export function coverText(pages: string[], maxChars = 14_000): string {
  return pages.map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n').slice(0, maxChars);
}
