/**
 * The "new approvals" email (2026-12-08): one notice per fetch that recorded
 * at least one new approval, listing each company once. Pure, so the wording
 * is tested apart from the mailer.
 *
 * It goes to the operator-alert recipients — this is news for the team that
 * enters IPOs, not a message to investors. Approval is not an endorsement, and
 * the email says what the next step is: add the IPO to the catalogue when it is
 * not there yet.
 *
 * DESIGNED HTML SINCE 2026-12-09 (operator: the plain version was hard to
 * read). One card per company, the draft behind a button rather than a bare
 * URL, and NO admin link and NO footer line — the operator asked for both to
 * go. Email-client safe: tables and inline styles only, no web fonts, no CSS
 * classes, so Outlook and Gmail render it the same way.
 */

export interface ApprovalItem {
  company: string;
  board: string;
  /** the approval day when the regulator gave one; NSE never does */
  approvedOn: string | null;
  /** the catalogue IPO, when the company is already linked to one */
  ipoSymbol: string | null;
  /** the newest draft offer document */
  docUrl: string | null;
}

export interface ApprovalMail { subject: string; text: string; html: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string | null) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const [y, m, dd] = d.split('-').map(Number);
  return `${dd} ${MONTHS[m - 1]} ${y}`;
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Only a plain web address becomes a link. */
const safeUrl = (u: string | null) => (u && /^https?:\/\//i.test(u) ? u : null);

const NOTE = '“Approved” means SEBI has issued its observations (Mainboard) or NSE has given its in-principle approval (SME). It is not an endorsement of the issue.';

/* Brand and neutral colours, written out because email clients ignore CSS variables. */
const C = {
  brand: '#3c2e7e', gold: '#ffcb32', ink: '#181a2e', muted: '#5c6187', line: '#e6e7ef', page: '#f4f4f8', soft: '#f8f8fb',
  smeBg: '#fff4d1', smeInk: '#6b4f00', mbBg: '#eeecf8', mbInk: '#3c2e7e', okInk: '#0c6b41', todoInk: '#8a5a00',
};
const FONT = "font-family:Arial,Helvetica,sans-serif;";

function card(i: ApprovalItem, first: boolean): string {
  const sme = i.board === 'sme';
  const reg = sme ? 'NSE Emerge' : 'SEBI';
  const when = day(i.approvedOn) ?? 'date not published';
  const url = safeUrl(i.docUrl);
  const chip = `<span style="${FONT}display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:bold;`
    + `background:${sme ? C.smeBg : C.mbBg};color:${sme ? C.smeInk : C.mbInk};">${sme ? 'SME' : 'Mainboard'}</span>`;
  const status = i.ipoSymbol
    ? `<span style="color:${C.okInk};font-weight:bold;">&#10003; In the catalogue as ${esc(i.ipoSymbol)}</span>`
    : `<span style="color:${C.todoInk};font-weight:bold;">Not in the catalogue yet</span><span style="color:${C.muted};"> &mdash; add it when its RHP arrives</span>`;
  const button = url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr>`
      + `<td style="background:${C.brand};border-radius:6px;">`
      + `<a href="${esc(url)}" target="_blank" style="${FONT}display:inline-block;padding:9px 16px;font-size:13px;font-weight:bold;color:#ffffff;text-decoration:none;">View draft offer document</a>`
      + `</td></tr></table>`
    : '';
  return `<tr><td style="padding:18px 28px;${first ? '' : `border-top:1px solid ${C.line};`}">`
    + `<div style="${FONT}font-size:17px;line-height:1.35;font-weight:bold;color:${C.ink};">${esc(i.company)}</div>`
    + `<div style="${FONT}font-size:13px;line-height:1.5;color:${C.muted};margin-top:6px;">${chip}&nbsp;&nbsp;Approved by <b style="color:${C.ink};">${reg}</b> &middot; ${esc(when)}</div>`
    + `<div style="${FONT}font-size:13.5px;line-height:1.5;margin-top:8px;">${status}</div>`
    + button
    + `</td></tr>`;
}

export function approvalEmail(items: ApprovalItem[]): ApprovalMail | null {
  const seen = new Set<string>();
  const list = items.filter((i) => { const k = `${i.board}|${i.company}`; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!list.length) return null;
  const n = list.length;
  const subject = `IPO pipeline: ${n} new approval${n === 1 ? '' : 's'} — ${list.slice(0, 2).map((i) => i.company).join(', ')}${n > 2 ? ` and ${n - 2} more` : ''}`;
  const intro = `${n === 1 ? 'A company' : `${n} companies`} in the IPO pipeline ${n === 1 ? 'has' : 'have'} been approved.`;

  const lines = list.map((i) => {
    const reg = i.board === 'sme' ? 'NSE Emerge' : 'SEBI';
    const when = day(i.approvedOn) ?? 'date not published';
    const where = i.ipoSymbol ? `in the catalogue as ${i.ipoSymbol}` : 'not in the catalogue yet — add it when its RHP arrives';
    const url = safeUrl(i.docUrl);
    return `• ${i.company} (${i.board === 'sme' ? 'SME' : 'Mainboard'}) — approved by ${reg}, ${when}; ${where}.${url ? `\n  Draft: ${url}` : ''}`;
  });
  const text = `${intro}\n\n${lines.join('\n')}\n\n${NOTE}`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>`
    + `<body style="margin:0;padding:0;background:${C.page};">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};"><tr><td align="center" style="padding:24px 12px;">`
    + `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${C.line};border-radius:12px;overflow:hidden;">`
    // header
    + `<tr><td style="background:${C.brand};padding:18px 28px;border-bottom:3px solid ${C.gold};">`
    + `<div style="${FONT}font-size:18px;font-weight:bold;color:#ffffff;letter-spacing:.2px;">Investoyard</div>`
    + `<div style="${FONT}font-size:12px;font-weight:bold;color:${C.gold};text-transform:uppercase;letter-spacing:1px;margin-top:2px;">IPO pipeline</div>`
    + `</td></tr>`
    // title + intro
    + `<tr><td style="padding:24px 28px 6px;">`
    + `<div style="${FONT}font-size:22px;line-height:1.3;font-weight:bold;color:${C.ink};">${n} new approval${n === 1 ? '' : 's'}</div>`
    + `<div style="${FONT}font-size:14px;line-height:1.55;color:${C.muted};margin-top:6px;">${esc(intro)}</div>`
    + `</td></tr>`
    // companies
    + `<tr><td style="padding:10px 0 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">`
    + list.map((i, k) => card(i, k === 0)).join('')
    + `</table></td></tr>`
    // note
    + `<tr><td style="background:${C.soft};border-top:1px solid ${C.line};padding:16px 28px;">`
    + `<div style="${FONT}font-size:12px;line-height:1.55;color:${C.muted};">${esc(NOTE)}</div>`
    + `</td></tr>`
    + `</table></td></tr></table></body></html>`;

  return { subject, text, html };
}
