/**
 * The "new DRHPs filed" email (operator, 2026-12-11): one notice per pass that
 * found new draft offer documents, one card per company with what Claude read
 * from the cover pages — issue size, BRLMs, registrar, website, promoters,
 * exchanges, face value, mechanism. Pure, so the wording is tested apart from
 * the mailer. Same frame as the approval email.
 *
 * Operator decisions, 2026-12-11:
 *  - DRHP (and updated DRHP) only; the RHP stage is not emailed.
 *  - A draft whose cover pages could not be read is still emailed after 24
 *    hours, without the details and saying so, so no filing is missed silently.
 *  - The company logo is shown beside the name when one was found.
 */

import { pipelineSizeText, type PipelineDetails } from '@investoyard/shared-types';
import { C, FONT, emailShell, esc, noteRow, pill } from '../alerts/email-layout';

export interface DrhpItem {
  company: string;
  board: string;
  /** the draft's filing date (YYYY-MM-DD) */
  filedOn: string | null;
  /** drhp | udrhp */
  kind: string;
  /** the draft itself: the PDF when SEBI gave one, else its filing page */
  docUrl: string | null;
  /** the catalogue IPO, when the company is already linked to one */
  ipoSymbol: string | null;
  logoUrl: string | null;
  /** what was read from the cover pages; null when they could not be read */
  details: PipelineDetails | null;
  /** why the cover pages could not be read, when that is the case */
  readError?: string | null;
}

export interface DrhpMail { subject: string; text: string; html: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string | null) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const [y, m, dd] = d.split('-').map(Number);
  return `${dd} ${MONTHS[m - 1]} ${y}`;
};

/** Only a plain web address becomes a link or an image. */
const safeUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);

export const DRHP_NOTE = 'Read by Claude from the cover pages. A draft usually states share counts only — the rupee size comes with the price band. Check the figures against the document before using them.';

/** The facts shown for one company, as label/value pairs; a fact the cover pages did not state is left out. */
export function drhpFacts(d: PipelineDetails | null): { label: string; value: string; link?: string }[] {
  if (!d) return [];
  const out: { label: string; value: string; link?: string }[] = [];
  const size = pipelineSizeText(d);
  if (size) out.push({ label: 'Issue size', value: size });
  if (d.brlms?.length) out.push({ label: d.brlms.length === 1 ? 'BRLM' : 'BRLMs', value: d.brlms.join(', ') });
  if (d.registrar) out.push({ label: 'Registrar', value: d.registrar });
  if (d.website) {
    const link = safeUrl(d.website) ?? safeUrl(`https://${d.website.replace(/^\/+/, '')}`);
    out.push({ label: 'Website', value: d.website, ...(link ? { link } : {}) });
  }
  if (d.promoters?.length) out.push({ label: 'Promoters', value: d.promoters.join(', ') });
  if (d.exchanges?.length) out.push({ label: 'Exchanges', value: d.exchanges.join(', ') });
  if (typeof d.faceValue === 'number' && d.faceValue > 0) out.push({ label: 'Face value', value: `₹${d.faceValue}` });
  if (d.mechanism) out.push({ label: 'Mechanism', value: d.mechanism === 'book built' ? 'Book built' : 'Fixed price' });
  return out;
}

const regulator = (i: DrhpItem) => (i.board === 'sme' ? 'NSE Emerge' : 'SEBI');
const draftWord = (i: DrhpItem) => (i.kind === 'udrhp' ? 'Updated DRHP' : 'DRHP');

function card(i: DrhpItem, first: boolean): string {
  const sme = i.board === 'sme';
  const url = safeUrl(i.docUrl);
  const logo = safeUrl(i.logoUrl);
  const chip = pill(sme ? 'SME' : 'Mainboard', sme ? C.smeBg : C.mbBg, sme ? C.smeInk : C.mbInk);
  const when = day(i.filedOn) ?? 'date not published';
  const facts = drhpFacts(i.details);
  const name = `<div style="${FONT}font-size:17px;line-height:1.35;font-weight:bold;color:${C.ink};">${esc(i.company)}</div>`;
  const head = logo
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>`
      + `<td style="padding-right:12px;vertical-align:middle;"><img src="${esc(logo)}" alt="" width="44" style="display:block;width:44px;max-height:44px;height:auto;border:1px solid ${C.line};border-radius:8px;background:#ffffff;"></td>`
      + `<td style="vertical-align:middle;">${name}</td></tr></table>`
    : name;
  const status = i.ipoSymbol
    ? `<span style="color:${C.okInk};font-weight:bold;">&#10003; In the catalogue as ${esc(i.ipoSymbol)}</span>`
    : `<span style="color:${C.todoInk};font-weight:bold;">Not in the catalogue yet</span>`;
  const table = facts.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;border:1px solid ${C.line};border-radius:8px;">`
      + facts.map((f, k) => `<tr>`
        + `<td style="${FONT}font-size:12.5px;line-height:1.45;color:${C.muted};padding:8px 12px;width:110px;vertical-align:top;${k ? `border-top:1px solid ${C.line};` : ''}">${esc(f.label)}</td>`
        + `<td style="${FONT}font-size:13.5px;line-height:1.45;color:${C.ink};padding:8px 12px;vertical-align:top;${k ? `border-top:1px solid ${C.line};` : ''}">`
        + (f.link ? `<a href="${esc(f.link)}" target="_blank" style="color:${C.brand};">${esc(f.value)}</a>` : esc(f.value))
        + `</td></tr>`).join('')
      + `</table>`
    : `<div style="${FONT}font-size:13px;line-height:1.5;color:${C.warnInk};background:${C.warnBg};border-radius:8px;padding:10px 12px;margin-top:12px;">`
      + `The cover pages could not be read${i.readError ? ` (${esc(i.readError.slice(0, 140))})` : ''}. Open the draft for the details.</div>`;
  const button = url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr>`
      + `<td style="background:${C.brand};border-radius:6px;">`
      + `<a href="${esc(url)}" target="_blank" style="${FONT}display:inline-block;padding:9px 16px;font-size:13px;font-weight:bold;color:#ffffff;text-decoration:none;">View ${esc(draftWord(i))}</a>`
      + `</td></tr></table>`
    : '';
  return `<tr><td style="padding:18px 28px;${first ? '' : `border-top:1px solid ${C.line};`}">`
    + head
    + `<div style="${FONT}font-size:13px;line-height:1.5;color:${C.muted};margin-top:8px;">${chip}&nbsp;&nbsp;${esc(draftWord(i))} filed with <b style="color:${C.ink};">${regulator(i)}</b> &middot; ${esc(when)}</div>`
    + `<div style="${FONT}font-size:13.5px;line-height:1.5;margin-top:6px;">${status}</div>`
    + table
    + button
    + `</td></tr>`;
}

export function drhpEmail(items: DrhpItem[]): DrhpMail | null {
  const seen = new Set<string>();
  const list = items.filter((i) => { const k = `${i.board}|${i.company}`; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!list.length) return null;
  const n = list.length;
  const subject = `IPO pipeline: ${n} new DRHP${n === 1 ? '' : 's'} — ${list.slice(0, 2).map((i) => i.company).join(', ')}${n > 2 ? ` and ${n - 2} more` : ''}`;
  const intro = `${n === 1 ? 'A company has' : `${n} companies have`} filed a draft offer document.`;

  const text = [
    intro,
    ...list.map((i) => {
      const facts = drhpFacts(i.details);
      const head = `• ${i.company} (${i.board === 'sme' ? 'SME' : 'Mainboard'}) — ${draftWord(i)} filed with ${regulator(i)}, ${day(i.filedOn) ?? 'date not published'}; ${i.ipoSymbol ? `in the catalogue as ${i.ipoSymbol}` : 'not in the catalogue yet'}.`;
      const body = facts.length
        ? facts.map((f) => `  ${f.label}: ${f.value}`).join('\n')
        : `  The cover pages could not be read${i.readError ? ` (${i.readError.slice(0, 140)})` : ''}. Open the draft for the details.`;
      const url = safeUrl(i.docUrl);
      return `${head}\n${body}${url ? `\n  ${draftWord(i)}: ${url}` : ''}`;
    }),
    DRHP_NOTE,
  ].join('\n\n');

  const html = emailShell({
    title: subject,
    label: 'IPO pipeline',
    rows: `<tr><td style="padding:24px 28px 6px;">`
      + `<div style="${FONT}font-size:22px;line-height:1.3;font-weight:bold;color:${C.ink};">${n} new DRHP${n === 1 ? '' : 's'}</div>`
      + `<div style="${FONT}font-size:14px;line-height:1.55;color:${C.muted};margin-top:6px;">${esc(intro)}</div>`
      + `</td></tr>`
      + `<tr><td style="padding:10px 0 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">`
      + list.map((i, k) => card(i, k === 0)).join('')
      + `</table></td></tr>`
      + noteRow(DRHP_NOTE),
  });

  return { subject, text, html };
}
