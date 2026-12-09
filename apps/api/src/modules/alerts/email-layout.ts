/**
 * The frame every operator email is drawn in (2026-12-09): the IPO pipeline's
 * approval notice and every operator alert share it, so they look like one
 * product. Pure, so each email can be tested and rendered apart from the mailer.
 *
 * Email-client safe: tables and inline styles only, no web fonts, no CSS
 * classes and no CSS variables (Outlook and Gmail drop them). No footer line
 * and no admin link — the operator asked for both to go.
 */

/** Brand and neutral colours, written out because email clients ignore CSS variables. */
export const C = {
  brand: '#3c2e7e', gold: '#ffcb32', ink: '#181a2e', muted: '#5c6187', line: '#e6e7ef', page: '#f4f4f8', soft: '#f8f8fb',
  smeBg: '#fff4d1', smeInk: '#6b4f00', mbBg: '#eeecf8', mbInk: '#3c2e7e', okInk: '#0c6b41', todoInk: '#8a5a00',
  badBg: '#fcebe8', badInk: '#b3372e', warnBg: '#fff4d1', warnInk: '#7a5800', okBg: '#e6f4ec', infoBg: '#eeecf8', infoInk: '#3c2e7e',
} as const;

export const FONT = 'font-family:Arial,Helvetica,sans-serif;';

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Text with blank lines or single line breaks becomes one <div> per line, escaped. */
export function paragraphs(text: string, style = `${FONT}font-size:14px;line-height:1.6;color:${C.ink};`): string {
  return text.split(/\n+/).map((l) => l.trim()).filter(Boolean)
    .map((l, i) => `<div style="${style}${i ? 'margin-top:10px;' : ''}">${esc(l)}</div>`).join('');
}

/** A rounded label, e.g. "Action needed" or "SME". */
export const pill = (text: string, bg: string, ink: string) =>
  `<span style="${FONT}display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:bold;background:${bg};color:${ink};">${esc(text)}</span>`;

/**
 * The whole document: page background, a 600px card, the brand header with a
 * gold rule and a small label under the name, then `rows` (already `<tr>`s).
 */
export function emailShell(o: { title: string; label: string; rows: string }): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.title)}</title></head>`
    + `<body style="margin:0;padding:0;background:${C.page};">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};"><tr><td align="center" style="padding:24px 12px;">`
    + `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${C.line};border-radius:12px;overflow:hidden;">`
    + `<tr><td style="background:${C.brand};padding:18px 28px;border-bottom:3px solid ${C.gold};">`
    + `<div style="${FONT}font-size:18px;font-weight:bold;color:#ffffff;letter-spacing:.2px;">Investoyard</div>`
    + `<div style="${FONT}font-size:12px;font-weight:bold;color:${C.gold};text-transform:uppercase;letter-spacing:1px;margin-top:2px;">${esc(o.label)}</div>`
    + `</td></tr>`
    + o.rows
    + `</table></td></tr></table></body></html>`;
}

/** The grey band at the foot of a card, for a note such as a disclaimer. */
export const noteRow = (text: string) =>
  `<tr><td style="background:${C.soft};border-top:1px solid ${C.line};padding:16px 28px;">`
  + `<div style="${FONT}font-size:12px;line-height:1.55;color:${C.muted};">${esc(text)}</div></td></tr>`;

/** "9 Dec 2026, 10:00 am IST" — alerts are read in India whatever the server says. */
export function istStamp(d: Date): string {
  const s = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(d);
  return `${s.replace(/\s?(am|pm)$/i, (m) => ` ${m.trim().toLowerCase()}`)} IST`;
}
