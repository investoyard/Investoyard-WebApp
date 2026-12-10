/**
 * The email a broker receives with their application numbers (2026-12-10).
 * Pure, so it can be tested and previewed without sending.
 *
 * Contents are the operator's choice: From–To per range with its type, and the
 * IPO's basic details only. Drawn in the same frame as the operator alerts.
 */
import { SERIES_KIND_LABEL, formatSeriesNo, isSeriesKind, pipelineDate } from '@investoyard/shared-types';
import { C, FONT, emailShell, esc, paragraphs } from '../alerts/email-layout';

export interface SeriesEmailIpo {
  name: string;
  symbol: string;
  type: string; // mainboard | sme
  exchanges: string[];
  openDate: string | null; // YYYY-MM-DD
  closeDate: string | null;
  priceBandMin: number | null;
  priceBandMax: number | null;
  lotSize: number | null;
}

export interface SeriesEmailBlock { kind: string; member: string; from: number; to: number; width: number; count: number }

export interface SeriesEmailInput {
  brokerName: string;
  contactPerson?: string | null;
  ipo: SeriesEmailIpo;
  blocks: SeriesEmailBlock[];
  note?: string | null;
  /** Sir's own subject; blank = the standard one */
  subject?: string | null;
}

const kindLabel = (k: string) => (isSeriesKind(k) ? SERIES_KIND_LABEL[k] : k);
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** The IPO's basic details as label/value pairs; a missing value is left out, never guessed. */
export function ipoFacts(ipo: SeriesEmailIpo): [string, string][] {
  const out: [string, string][] = [['IPO', `${ipo.name} (${ipo.symbol})`]];
  out.push(['Board', ipo.type === 'sme' ? 'SME' : 'Mainboard']);
  if (ipo.openDate || ipo.closeDate) out.push(['Issue dates', `${pipelineDate(ipo.openDate)} – ${pipelineDate(ipo.closeDate)}`]);
  if (ipo.priceBandMax) {
    out.push(['Price', ipo.priceBandMin && ipo.priceBandMin !== ipo.priceBandMax ? `${inr(ipo.priceBandMin)} – ${inr(ipo.priceBandMax)}` : inr(ipo.priceBandMax)]);
  }
  if (ipo.lotSize) out.push(['Lot size', `${ipo.lotSize.toLocaleString('en-IN')} shares`]);
  if (ipo.exchanges?.length) out.push(['Exchanges', ipo.exchanges.join(', ')]);
  return out;
}

/** "Application numbers for Fibe Limited (FIBE) — 1,000 numbers" */
export const standardSubject = (ipo: { name: string; symbol: string }, total: number) =>
  `Application numbers for ${ipo.name} (${ipo.symbol}) — ${total.toLocaleString('en-IN')} numbers`;

export function seriesEmail(i: SeriesEmailInput): { subject: string; text: string; html: string } {
  const total = i.blocks.reduce((n, b) => n + b.count, 0);
  const subject = i.subject?.trim() || standardSubject(i.ipo, total);
  const hello = `Dear ${(i.contactPerson || i.brokerName).trim()},`;
  const intro = `Please find below the application numbers allotted to ${i.brokerName} for this IPO.`;
  const facts = ipoFacts(i.ipo);

  const text = [
    hello, '', intro, '',
    ...facts.map(([k, v]) => `${k}: ${v}`),
    '',
    'Application numbers:',
    ...i.blocks.map((b) => `${kindLabel(b.kind)}: ${formatSeriesNo(b.from, b.width)} to ${formatSeriesNo(b.to, b.width)} (${b.count.toLocaleString('en-IN')} numbers)`),
    ...(i.note?.trim() ? ['', i.note.trim()] : []),
  ].join('\n');

  const cell = `${FONT}font-size:14px;color:${C.ink};padding:9px 12px;border-bottom:1px solid ${C.line};`;
  const head = `${FONT}font-size:12px;font-weight:bold;color:${C.muted};text-transform:uppercase;letter-spacing:.5px;padding:8px 12px;background:${C.soft};border-bottom:1px solid ${C.line};text-align:left;`;
  const factRows = facts
    .map(([k, v]) => `<tr><td style="${FONT}font-size:13px;color:${C.muted};padding:4px 16px 4px 0;white-space:nowrap;vertical-align:top;">${esc(k)}</td>`
      + `<td style="${FONT}font-size:14px;color:${C.ink};padding:4px 0;font-weight:bold;">${esc(v)}</td></tr>`).join('');
  const blockRows = i.blocks.map((b) => `<tr>`
    + `<td style="${cell}">${esc(kindLabel(b.kind))}</td>`
    + `<td style="${cell}font-family:Consolas,Menlo,monospace;font-weight:bold;">${esc(formatSeriesNo(b.from, b.width))}</td>`
    + `<td style="${cell}font-family:Consolas,Menlo,monospace;font-weight:bold;">${esc(formatSeriesNo(b.to, b.width))}</td>`
    + `<td style="${cell}text-align:right;">${b.count.toLocaleString('en-IN')}</td></tr>`).join('');

  const rows = `<tr><td style="padding:24px 28px 8px;">`
    + paragraphs(`${hello}\n${intro}`)
    + `</td></tr>`
    + `<tr><td style="padding:8px 28px 4px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0">${factRows}</table></td></tr>`
    + `<tr><td style="padding:16px 28px 8px;">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.line};border-radius:8px;border-collapse:separate;overflow:hidden;">`
    + `<tr><th style="${head}">Type</th><th style="${head}">From</th><th style="${head}">To</th><th style="${head}text-align:right;">Count</th></tr>`
    + blockRows
    + `</table></td></tr>`
    + (i.note?.trim() ? `<tr><td style="padding:12px 28px 4px;">${paragraphs(i.note.trim())}</td></tr>` : '')
    + `<tr><td style="padding:8px 28px 24px;"></td></tr>`;

  return { subject, text, html: emailShell({ title: subject, label: 'Application numbers', rows }) };
}
