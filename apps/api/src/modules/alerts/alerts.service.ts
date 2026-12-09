import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../../common/email.service';
import { ProviderConfigService } from '../../common/provider-config.service';
import { tenantContext } from '../../common/tenant-context';
import {
  OPERATOR_ALERT_TYPES, alertRecipients, operatorAlertType, parseEmailList,
  type AlertRoutingSettings, type OperatorAlertKind,
} from '@investoyard/shared-types';

/**
 * OPERATOR ALERTS (2026-11-23) — what the dashboard, the bell and the alert
 * email all read.
 *
 * Why it exists: when BSE refused our login with "Change Password", the
 * subscription poller logged a warning nobody reads (iisnode logging is off)
 * and MAHACOAL published NSE's half of its book for hours. A problem the
 * operator has to act on must COME to them.
 *
 * One OPEN row per `key`. Opening an alert that is already open only touches
 * `lastSeenAt`, so a problem that persists through sixty sweeps is one alert
 * and one email, not sixty. An email goes out when an alert opens and again
 * when it resolves — never in between.
 *
 * WHO GETS WHICH EMAIL (2026-12-09) is set per alert on Provider Keys →
 * Operator alerts, by the rule in `operatorAlerts.ts` (shared-types). An alert
 * whose email is switched off is still raised and still shown on the dashboard
 * and in the bell — only the email stops.
 */
export type AlertSeverity = 'critical' | 'warning';
/** Alerts that open a row. 'pipeline-approval' is a notice only (see `notify`). */
export type AlertKind = Exclude<OperatorAlertKind, 'pipeline-approval'>;
export interface AlertInput { key: string; kind: AlertKind; severity: AlertSeverity; title: string; detail: string }

/**
 * Operator decision 2026-11-23: where every alert goes while the Provider Keys
 * card is disabled, and where a row goes when both its own box and the default
 * box are empty.
 */
const DEFAULT_RECIPIENTS = ['bhavik.patel@mysafal.com'];

@Injectable()
export class AlertsService {
  private readonly log = new Logger('Alerts');

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly providers: ProviderConfigService,
  ) {}

  private db(): any { return this.prisma as any; }

  /** The saved routing, or null when the card is disabled or was never saved. */
  private async routing(): Promise<AlertRoutingSettings | null> {
    try {
      const cfg: any = await this.providers.effective('alerts');
      return cfg?.settings ? (cfg.settings as AlertRoutingSettings) : null;
    } catch { return null; }
  }

  /** Who gets this kind of alert email. Empty = its email is switched off. */
  async recipients(kind: OperatorAlertKind): Promise<string[]> {
    return alertRecipients(await this.routing(), kind, DEFAULT_RECIPIENTS);
  }

  /** Every kind's recipients at once, for the dashboard card. */
  async emailTo(): Promise<Record<OperatorAlertKind, string[]>> {
    const r = await this.routing();
    return Object.fromEntries(
      OPERATOR_ALERT_TYPES.map((t) => [t.kind, alertRecipients(r, t.kind, DEFAULT_RECIPIENTS)]),
    ) as Record<OperatorAlertKind, string[]>;
  }

  /** Open (or keep open) an alert. Emails only when it is new. */
  async open(a: AlertInput): Promise<void> {
    await tenantContext.runUnscoped(async () => {
      const existing = await this.db().operatorAlert.findFirst({ where: { key: a.key, resolvedAt: null } });
      if (existing) {
        await this.db().operatorAlert.update({
          where: { id: existing.id },
          data: { lastSeenAt: new Date(), title: a.title, detail: a.detail, severity: a.severity },
        });
        return;
      }
      const row = await this.db().operatorAlert.create({ data: { key: a.key, kind: a.kind, severity: a.severity, title: a.title, detail: a.detail } });
      // Email switched off for this kind: the row above still shows on the dashboard.
      const sent = await this.mail(await this.recipients(a.kind), `${a.severity === 'critical' ? '[Action needed] ' : ''}${a.title}`, a.detail, false);
      if (sent) await this.db().operatorAlert.update({ where: { id: row.id }, data: { emailedAt: new Date() } });
    }).catch((e: any) => this.log.error(`could not open alert ${a.key}: ${e?.message ?? e}`));
  }

  /**
   * Resolve an open alert. Emails "resolved" only if the opening email went
   * out, to the people that kind of alert goes to now.
   */
  async resolve(key: string, note?: string): Promise<void> {
    await tenantContext.runUnscoped(async () => {
      const open = await this.db().operatorAlert.findFirst({ where: { key, resolvedAt: null } });
      if (!open) return;
      await this.db().operatorAlert.update({ where: { id: open.id }, data: { resolvedAt: new Date() } });
      if (open.emailedAt) {
        const to = await this.recipients(open.kind as OperatorAlertKind);
        const sent = await this.mail(to, `Resolved: ${open.title}`, `${note ?? 'This is no longer happening.'}\n\nOriginal alert:\n${open.detail}`, true);
        if (sent) await this.db().operatorAlert.update({ where: { id: open.id }, data: { resolvedEmailedAt: new Date() } });
      }
    }).catch((e: any) => this.log.error(`could not resolve alert ${key}: ${e?.message ?? e}`));
  }

  /**
   * Make the open alerts of one KIND match what is true right now: open every
   * one in `current`, resolve every other open alert of that kind. Used by
   * checks that re-evaluate a whole picture (stalled feeds, missing reservation
   * tables) rather than reacting to one event.
   */
  async sync(kind: AlertKind, current: AlertInput[], resolvedNote: string): Promise<void> {
    const keys = new Set(current.map((c) => c.key));
    for (const c of current) await this.open(c);
    const open: any[] = await tenantContext.runUnscoped(() => this.db().operatorAlert.findMany({ where: { kind, resolvedAt: null }, select: { key: true } }));
    for (const o of open) if (!keys.has(o.key)) await this.resolve(o.key, resolvedNote);
  }

  /** Open alerts, plus anything resolved in the last 7 days, newest first. */
  async list() {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const rows: any[] = await tenantContext.runUnscoped(() => this.db().operatorAlert.findMany({
      where: { OR: [{ resolvedAt: null }, { resolvedAt: { gte: since } }] },
      orderBy: [{ openedAt: 'desc' }],
      take: 100,
    }));
    const routing = await this.routing();
    const defaults = parseEmailList(routing?.emails).valid;
    return {
      /** Per kind; an empty list means that alert's email is switched off. */
      emailTo: await this.emailTo(),
      /**
       * The default list. KEPT FOR AN OLDER DASHBOARD, which renders
       * `recipients.join()` and would crash without it if the API deployed
       * before the website.
       */
      recipients: routing && defaults.length ? defaults : DEFAULT_RECIPIENTS,
      open: rows.filter((r) => !r.resolvedAt),
      resolved: rows.filter((r) => r.resolvedAt),
    };
  }

  /**
   * A plain notice — news, not a fault (2026-12-08: the IPO pipeline's "new
   * approvals" email). No alert row is opened, so nothing waits on the
   * dashboard to be resolved. Routed like any alert, by its kind.
   */
  async notify(kind: OperatorAlertKind, subject: string, body: string, html?: string): Promise<boolean> {
    const to = await this.recipients(kind);
    /* A notice that brings its own designed HTML (the IPO pipeline approvals,
       2026-12-09) is sent exactly as built — no footer added to either part. */
    if (html) return this.send(to, subject, body, html);
    return this.mail(to, subject, body, 'info');
  }

  /**
   * "Send test" on the admin card: a sample of one alert to the people its
   * SAVED settings name, so the test proves what will really happen.
   */
  async test(kind: OperatorAlertKind): Promise<{ to: string[]; sent: boolean; off: boolean }> {
    const t = operatorAlertType(kind);
    const to = await this.recipients(kind);
    if (!to.length) return { to, sent: false, off: true };
    const sent = await this.mail(
      to,
      `[Test] ${t.label}`,
      `This is a test of the "${t.label}" alert email.\n\nIt is sent when: ${t.what}\n\nReal alerts of this type will come to: ${to.join(', ')}.`,
      t.level === 'notice' ? 'info' : false,
    );
    return { to, sent, off: false };
  }

  private async mail(to: string[], subject: string, body: string, tone: boolean | 'info'): Promise<boolean> {
    if (!to.length) return false;
    const info = tone === 'info';
    const footer = 'Who gets each alert is set in System Settings → Provider Keys → Operator alerts.';
    const text = info
      ? `${body}\n\n— Investoyard\n${footer}`
      : `${body}\n\n— Investoyard operator alerts\nSee them on the admin dashboard. ${footer}`;
    const colour = info ? '#3c2e7e' : tone ? '#0c6b41' : '#b3372e';
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#181a2e">`
      + `<p style="margin:0 0 12px;font-weight:bold;color:${colour}">${escapeHtml(subject)}</p>`
      + escapeHtml(body).replace(/\n/g, '<br>')
      + `<p style="margin:16px 0 0;color:#5c6187;font-size:12px">${info ? `Investoyard · ${footer}` : `Investoyard operator alerts · see them on the admin dashboard. ${footer}`}</p></div>`;
    return this.send(to, subject, text, html);
  }

  private async send(to: string[], subject: string, text: string, html: string): Promise<boolean> {
    if (!to.length) return false;
    let any = false;
    for (const addr of to) {
      try {
        const r = await this.email.send({ to: addr, subject: `Investoyard: ${subject}`, text, html }, { templateKey: 'operator-alert' });
        if (r.sent || r.dev) any = true;
      } catch (e: any) { this.log.error(`alert email to ${addr} failed: ${e?.message ?? e}`); }
    }
    return any;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
