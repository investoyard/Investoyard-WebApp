'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  OPERATOR_ALERT_TYPES, alertRecipients, alertRoutingProblems,
  type AlertRoute, type OperatorAlertKind, type OperatorAlertLevel,
} from '@investoyard/shared-types';
import { Toggle } from '@/components/ui/Form';
import * as api from '@/lib/tenants-admin';

/**
 * PROVIDER KEYS → "Operator alerts — email", edited per alert (2026-12-09).
 *
 * One default list, then one row per alert: an email switch and its own
 * "Send to" list. The rule for who gets what lives in `operatorAlerts.ts`
 * (shared-types) and the API sends by that same rule, so "Goes to" under each
 * row is exactly what the server will do once saved.
 *
 * Operator decisions: switching an alert off stops its EMAIL only (it still
 * shows on the dashboard and in the bell); "Resolved" emails go to the same
 * people; a row's own list REPLACES the default list.
 *
 * Its own panel, not the generic card: the generic one only posts the fields
 * it declares, which would drop every per-alert setting on save.
 */

/** Where every alert goes while the card is off or the default box is empty. Mirrors the API. */
const BUILT_IN_DEFAULT = ['bhavik.patel@mysafal.com'];

const LEVEL: Record<OperatorAlertLevel, { cls: string; text: string }> = {
  critical: { cls: 'bad', text: 'Critical' },
  warning: { cls: 'warn', text: 'Warning' },
  notice: { cls: 'brand', text: 'Notice' },
};

type Draft = { enabled: boolean; emails: string; routes: Record<OperatorAlertKind, AlertRoute> };

function fromRow(row: api.ProviderConfig | undefined): Draft {
  const s = row?.settings ?? {};
  const routes = Object.fromEntries(OPERATOR_ALERT_TYPES.map((t) => {
    const r = s.routes?.[t.kind];
    return [t.kind, { on: r?.on !== false, emails: String(r?.emails ?? '') }];
  })) as Record<OperatorAlertKind, AlertRoute>;
  return { enabled: row?.enabled ?? false, emails: String(s.emails ?? ''), routes };
}

export function AlertRoutingPanel({ row, onSaved }: { row: api.ProviderConfig | undefined; onSaved: () => Promise<void> | void }) {
  const [draft, setDraft] = useState<Draft>(() => fromRow(row));
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tests, setTests] = useState<Partial<Record<OperatorAlertKind, string>>>({});

  useEffect(() => { setDraft(fromRow(row)); }, [row]);

  const saved = useMemo(() => JSON.stringify(fromRow(row)), [row]);
  const dirty = JSON.stringify(draft) !== saved;
  const settings = { emails: draft.emails, routes: draft.routes };
  const problems = alertRoutingProblems(settings);

  const setRoute = (kind: OperatorAlertKind, part: Partial<AlertRoute>) => {
    setMsg(null);
    setDraft((d) => ({ ...d, routes: { ...d.routes, [kind]: { ...d.routes[kind], ...part } } }));
  };

  const save = async () => {
    setBusy('save'); setMsg(null);
    try {
      await api.saveProvider('alerts', { enabled: draft.enabled, settings });
      await onSaved();
      setMsg({ ok: true, text: 'Saved ✓' });
    } catch (e: any) {
      setMsg({ ok: false, text: String(e?.message ?? e) });
    } finally { setBusy(null); }
  };

  const test = async (kind: OperatorAlertKind) => {
    setBusy(`test:${kind}`);
    setTests((t) => ({ ...t, [kind]: 'Sending…' }));
    try {
      const r = await api.testAlertEmail(kind);
      setTests((t) => ({
        ...t,
        [kind]: r.off ? 'Email is off for this alert.'
          : r.sent ? `Sent to ${r.to.join(', ')}.`
            : 'Not sent. Check the Email card above.',
      }));
    } catch (e: any) {
      setTests((t) => ({ ...t, [kind]: String(e?.message ?? e) }));
    } finally { setBusy(null); }
  };

  /* While the card is off the server ignores it, so "Goes to" must say so too. */
  const goesTo = (kind: OperatorAlertKind) =>
    alertRecipients(draft.enabled ? settings : null, kind, BUILT_IN_DEFAULT);

  return (
    <div className="panel">
      <div className="between">
        <div>
          <h3 style={{ margin: 0 }}>Operator alerts — email</h3>
          <p className="muted" style={{ fontSize: 12, marginTop: 2, maxWidth: 760 }}>
            Choose who gets each alert, or switch an alert’s email off. An alert with its email off still shows on the admin
            dashboard and in the bell. Each alert emails once when it opens and once when it clears, to the same people.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: 600 }}>
          <span className={draft.enabled ? '' : 'muted'}>{draft.enabled ? 'Enabled' : 'Disabled'}</span>
          <Toggle on={draft.enabled} label="Use these settings" onChange={(v) => { setMsg(null); setDraft((d) => ({ ...d, enabled: v })); }} />
        </div>
      </div>

      {!draft.enabled && (
        <div className="banner warn" style={{ marginTop: 12, fontSize: 13 }}>
          <span>This card is off, so none of the settings below are used: every alert is emailed to {BUILT_IN_DEFAULT.join(', ')}. Turn it on and save to use them.</span>
        </div>
      )}

      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginTop: 14, maxWidth: 560 }}>
        <span className="muted">Default recipients (comma-separated). Alerts with a blank “Send to” go here.</span>
        <input className="input" style={{ marginTop: 4 }} placeholder={BUILT_IN_DEFAULT.join(', ')}
          value={draft.emails} onChange={(e) => { setMsg(null); setDraft((d) => ({ ...d, emails: e.target.value })); }} />
      </label>

      <div style={{ overflowX: 'auto', marginTop: 14 }}>
        <table className="table" style={{ width: '100%', minWidth: 760 }}>
          <thead>
            <tr><th style={{ width: '40%' }}>Alert</th><th>Email</th><th style={{ width: '38%' }}>Send to</th><th /></tr>
          </thead>
          <tbody>
            {OPERATOR_ALERT_TYPES.map((t) => {
              const r = draft.routes[t.kind];
              const to = goesTo(t.kind);
              return (
                <tr key={t.kind}>
                  <td style={{ verticalAlign: 'top' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <b style={{ fontSize: 13.5 }}>{t.label}</b>
                      <span className={`st ${LEVEL[t.level].cls}`}>{LEVEL[t.level].text}</span>
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 3, lineHeight: 1.45 }}>{t.what}</div>
                  </td>
                  <td style={{ verticalAlign: 'top' }}>
                    <Toggle on={r.on} label={`Email for ${t.label}`} onChange={(v) => setRoute(t.kind, { on: v })} />
                  </td>
                  <td style={{ verticalAlign: 'top' }}>
                    <input className="input" disabled={!r.on} aria-label={`Send ${t.label} to`}
                      placeholder={r.on ? 'Blank = default recipients' : 'Email is off'}
                      value={r.emails} onChange={(e) => setRoute(t.kind, { emails: e.target.value })} />
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                      {to.length ? <>Goes to: {to.join(', ')}</> : 'Not emailed'}
                    </div>
                    {tests[t.kind] && <div style={{ fontSize: 12, marginTop: 4 }}>{tests[t.kind]}</div>}
                  </td>
                  <td style={{ verticalAlign: 'top', textAlign: 'right' }}>
                    <button type="button" className="btn btn-secondary btn-sm"
                      disabled={dirty || !r.on || busy === `test:${t.kind}`}
                      title={dirty ? 'Save first: the test uses the saved settings.' : !r.on ? 'Email is off for this alert.' : 'Send a sample of this alert'}
                      onClick={() => test(t.kind)}>
                      {busy === `test:${t.kind}` ? 'Sending…' : 'Send test'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {problems.length > 0 && (
        <div className="banner bad" style={{ marginTop: 12, fontSize: 13 }}>
          <span>{problems.join(' ')}</span>
        </div>
      )}

      <div className="row" style={{ marginTop: 14, gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn" disabled={busy === 'save' || problems.length > 0 || !dirty} onClick={save}>
          {busy === 'save' ? 'Saving…' : 'Save'}
        </button>
        {dirty && <span className="muted" style={{ fontSize: 12.5 }}>Unsaved changes</span>}
        {msg && <span style={{ color: msg.ok ? 'var(--good, #187a48)' : 'var(--neg-ink, #b3372e)', fontSize: 13 }}>{msg.text}</span>}
        <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>
          Email goes through the Email card above. Changes apply within a minute.
        </span>
      </div>
    </div>
  );
}
