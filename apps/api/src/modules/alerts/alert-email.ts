import { operatorAlertType, type OperatorAlertKind } from '@investoyard/shared-types';
import { C, FONT, emailShell, esc, istStamp, paragraphs, pill } from './email-layout';

/**
 * The operator alert emails, designed (2026-12-09, operator: "make other
 * alert emails proper html design too"). Same frame as the IPO pipeline's
 * approval notice. Pure, so it is tested and rendered apart from the mailer.
 *
 * Four tones: an alert opening (critical or warning), an alert clearing
 * (resolved, with the original alert in a grey box under the reason it
 * cleared), a test from the Provider Keys card, and a plain notice.
 */
export type AlertTone = 'critical' | 'warning' | 'resolved' | 'test' | 'info';

export interface AlertEmailInput {
  tone: AlertTone;
  /** Which alert this is; names it above the title. Absent for a plain notice. */
  kind?: OperatorAlertKind;
  title: string;
  /** What happened. Line breaks become paragraphs. */
  detail: string;
  /** For a resolved email: why it cleared. */
  note?: string;
  openedAt?: Date;
  resolvedAt?: Date;
}

const BADGE: Record<AlertTone, { text: string; bg: string; ink: string; label: string }> = {
  critical: { text: 'Action needed', bg: C.badBg, ink: C.badInk, label: 'Operator alert' },
  warning: { text: 'Warning', bg: C.warnBg, ink: C.warnInk, label: 'Operator alert' },
  resolved: { text: 'Resolved', bg: C.okBg, ink: C.okInk, label: 'Alert resolved' },
  test: { text: 'Test', bg: C.infoBg, ink: C.infoInk, label: 'Test alert' },
  info: { text: 'Notice', bg: C.infoBg, ink: C.infoInk, label: 'Notice' },
};

export function alertEmail(a: AlertEmailInput): { text: string; html: string } {
  const b = BADGE[a.tone];
  const type = a.kind ? operatorAlertType(a.kind) : null;
  const when = [
    a.openedAt ? `${a.tone === 'resolved' ? 'Opened' : 'Since'} ${istStamp(a.openedAt)}` : '',
    a.resolvedAt ? `Resolved ${istStamp(a.resolvedAt)}` : '',
  ].filter(Boolean).join(' · ');

  /* ── plain text: the same content, no footer ── */
  const textParts = [
    `${b.text}${type ? ` — ${type.label}` : ''}`,
    a.title,
    when,
    a.tone === 'resolved' ? (a.note || 'This is no longer happening.') : a.detail,
    a.tone === 'resolved' ? `Original alert:\n${a.detail}` : '',
  ].filter(Boolean);
  const text = textParts.join('\n\n');

  /* ── HTML ── */
  const head = `<tr><td style="padding:24px 28px 0;">`
    + `<div>${pill(b.text, b.bg, b.ink)}${type ? `<span style="${FONT}font-size:12.5px;color:${C.muted};">&nbsp;&nbsp;${esc(type.label)}</span>` : ''}</div>`
    + `<div style="${FONT}font-size:21px;line-height:1.35;font-weight:bold;color:${C.ink};margin-top:12px;">${esc(a.title)}</div>`
    + (when ? `<div style="${FONT}font-size:12.5px;color:${C.muted};margin-top:6px;">${esc(when)}</div>` : '')
    + `</td></tr>`;

  const body = a.tone === 'resolved'
    ? `<tr><td style="padding:16px 28px 0;">${paragraphs(a.note || 'This is no longer happening.')}</td></tr>`
      + `<tr><td style="padding:16px 28px 24px;">`
      + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.soft};border:1px solid ${C.line};border-radius:8px;"><tr><td style="padding:14px 16px;">`
      + `<div style="${FONT}font-size:11.5px;font-weight:bold;color:${C.muted};text-transform:uppercase;letter-spacing:.8px;margin-bottom:8px;">Original alert</div>`
      + paragraphs(a.detail, `${FONT}font-size:13px;line-height:1.55;color:${C.muted};`)
      + `</td></tr></table></td></tr>`
    : `<tr><td style="padding:16px 28px 24px;">${paragraphs(a.detail)}</td></tr>`;

  /* A coloured rule down the left of the content tells the tone before a word is read. */
  const rows = `<tr><td style="padding:0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
    + `<td width="4" style="width:4px;background:${b.ink};font-size:0;line-height:0;">&nbsp;</td>`
    + `<td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${head}${body}</table></td>`
    + `</tr></table></td></tr>`;

  return { text, html: emailShell({ title: a.title, label: b.label, rows }) };
}
