'use client';
/**
 * Admin → Campaigns (IPO Campaign Module, 2026-12-11). Step 1: Plans and
 * Templates. Investoyard's own team only — the API requires scope "all" and a
 * campaign permission on every route.
 *
 *   Plans      Silver / Gold / Platinum: what each creates. Editable by
 *              campaign.templates; everyone with campaign.view can read them.
 *   Templates  the post wording, one row per version. The starter set is
 *              imported as drafts; approval comes in step 2.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  CAMPAIGN_FORMATS, CAMPAIGN_LANG_LABEL, CAMPAIGN_PLATFORMS, CAMPAIGN_POST_TYPES, templatePlaceholders, xLength,
  type CampaignSettings,
} from '@investoyard/shared-types';
import { useOperator } from '@/lib/operator-context';
import { operatorCan } from '@/lib/operator';
import { NoAccess } from '@/components/AdminUI';
import { PageHead } from '@/components/ui/Form';
import { Loader } from '@/components/ui/Loader';
import { Modal } from '@/components/ui/Modal';
import { Toasts, useToast } from '@/components/ui/Toast';
import { CampaignSettingsEditor } from '@/components/admin/CampaignSettingsEditor';
import * as api from '@/lib/tenants-admin';
import type { CampaignPlanRow, CampaignTemplateDetail, CampaignTemplateRow } from '@/lib/tenants-admin';

type Tab = 'plans' | 'templates';
type Push = (text: string, tone?: 'ok' | 'err') => void;
const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const tierClass = (key: string) => (key === 'silver' ? 'cmp-silver' : key === 'gold' ? 'cmp-gold' : key === 'platinum' ? 'cmp-plat' : '');

export default function CampaignsAdmin() {
  const me = useOperator();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('plans');
  if (!operatorCan(me, 'campaign.view')) return <NoAccess />;
  const canEdit = operatorCan(me, 'campaign.templates');
  return (
    <div>
      <PageHead title="Campaigns" sub="Social media posts for each IPO, built from its data. Step 1: plans and templates." />
      <div className="seg" role="tablist" style={{ marginBottom: 16 }}>
        {([['plans', 'Plans'], ['templates', 'Templates']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'plans' && <PlansView canEdit={canEdit} push={toast.push} />}
      {tab === 'templates' && <TemplatesView canEdit={canEdit} push={toast.push} />}
      <Toasts toasts={toast.toasts} />
    </div>
  );
}

/* ── Plans ─────────────────────────────────────────────────────────────── */

function planSummary(s: CampaignSettings) {
  const posts = CAMPAIGN_POST_TYPES.filter((p) => s.posts[p.key]).length;
  const plats = s.platforms.map((p) => {
    const meta = CAMPAIGN_PLATFORMS.find((x) => x.key === p);
    const langs = (s.languages[p] ?? []).map((l) => CAMPAIGN_LANG_LABEL[l]).join(' + ');
    return `${meta?.label ?? p}${langs ? ` (${langs})` : ''}`;
  });
  return {
    posts,
    live: s.snapshots.bidDay.length,
    times: s.snapshots.bidDay.join(', ') || '—',
    milestones: s.milestones.overall.length ? s.milestones.overall.map((m) => `${m}×`).join(', ') + (s.milestones.categories ? ' · categories' : '') : (s.milestones.categories ? 'categories only' : 'None'),
    plats,
  };
}

function PlansView({ canEdit, push }: { canEdit: boolean; push: Push }) {
  const [plans, setPlans] = useState<CampaignPlanRow[] | null>(null);
  const [editing, setEditing] = useState<CampaignPlanRow | null>(null);
  const load = useCallback(() => api.fetchCampaignPlans().then(setPlans).catch((e) => push(e.message, 'err')), [push]);
  useEffect(() => { load(); }, [load]);
  if (!plans) return <Loader />;
  return (
    <>
      <div className="banner info">Each IPO's campaign uses one of these plans, and staff can change any setting for a single IPO. Changing a plan here changes the defaults for campaigns that use it.</div>
      <div className="cmp-plans">
        {plans.map((p) => {
          const s = planSummary(p.settings);
          return (
            <div key={p.key} className="card cmp-plan">
              <div className="card-pad">
                <div className="cmp-plan-head">
                  <span className={`cmp-tier ${tierClass(p.key)}`}>{p.name}</span>
                  {canEdit && <button className="btn btn-secondary btn-sm" onClick={() => setEditing(p)}>Edit</button>}
                </div>
                {p.description && <p className="cmp-muted">{p.description}</p>}
                <dl className="cmp-dl">
                  <dt>Fixed and live post types</dt><dd>{s.posts} of {CAMPAIGN_POST_TYPES.length}</dd>
                  <dt>Live posts per bid day</dt><dd>{s.live} ({s.times})</dd>
                  <dt>Most per platform per day</dt><dd>{p.settings.maxLivePerDay}</dd>
                  <dt>Milestones</dt><dd>{s.milestones}</dd>
                  <dt>Platforms</dt><dd>{s.plats.join(', ')}</dd>
                  <dt>Ghost</dt><dd>{p.settings.ghost ? 'Yes, once switched on' : 'No'}</dd>
                </dl>
                <div className="cmp-muted cmp-small">Last changed {when(p.updatedAt)}{p.updatedByName ? ` by ${p.updatedByName}` : ''}</div>
              </div>
            </div>
          );
        })}
      </div>
      {editing && <PlanEditModal plan={editing} onClose={() => setEditing(null)} onSaved={(row) => { setEditing(null); push(`${row.name} saved.`, 'ok'); load(); }} />}
    </>
  );
}

function PlanEditModal({ plan, onClose, onSaved }: { plan: CampaignPlanRow; onClose: () => void; onSaved: (row: CampaignPlanRow) => void }) {
  const [name, setName] = useState(plan.name);
  const [description, setDescription] = useState(plan.description ?? '');
  const [settings, setSettings] = useState<CampaignSettings>(plan.settings);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const save = async () => {
    setBusy(true); setProblems([]);
    try { onSaved(await api.updateCampaignPlan({ key: plan.key, name, description, settings })); }
    catch (e: any) { setProblems(e.problems?.length ? e.problems : [e.message]); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={`Edit plan: ${plan.name}`} sub="These are the defaults for every campaign that uses this plan." onClose={onClose} width={900}>
      <div className="cmp-grid">
        <div className="field"><label>Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
        <div className="field"><label>Who it suits</label><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} /></div>
      </div>
      <CampaignSettingsEditor value={settings} onChange={setSettings} />
      {problems.length > 0 && (
        <div className="banner bad"><span>Not saved: {problems.join(' ')}</span></div>
      )}
      <div className="cmp-actions">
        <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save plan'}</button>
      </div>
    </Modal>
  );
}

/* ── Templates ─────────────────────────────────────────────────────────── */

const STATUS_CHIP: Record<string, [string, string]> = { draft: ['warn', 'Draft'], approved: ['ok', 'Approved'], retired: ['mut', 'Retired'] };

function TemplatesView({ canEdit, push }: { canEdit: boolean; push: Push }) {
  const [data, setData] = useState<{ rows: CampaignTemplateRow[]; starterCount: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.fetchCampaignTemplates().then(setData).catch((e) => push(e.message, 'err')), [push]);
  useEffect(() => { load(); }, [load]);
  if (!data) return <Loader />;

  const doImport = async () => {
    setBusy(true);
    try { const r = await api.importCampaignTemplates(); push(`${r.imported} templates loaded as drafts.`, 'ok'); load(); }
    catch (e: any) { push(e.message, 'err'); }
    finally { setBusy(false); }
  };

  if (!data.rows.length) {
    return (
      <div className="card"><div className="card-pad">
        <h3 className="cmp-h3">No templates yet</h3>
        <p>The starter set has {data.starterCount} templates: the 12 original post types with the risk line and disclaimer added, SME fixes and an X version of each, plus 7 new ones (DRHP / SEBI nod, price band, countdown, two snapshots, two milestones) and the shared lines. They load as drafts for compliance to approve.</p>
        {canEdit
          ? <button className="btn btn-primary" onClick={doImport} disabled={busy}>{busy ? 'Loading…' : `Load the ${data.starterCount} starter templates`}</button>
          : <div className="banner info">Someone with the "edit templates and plans" permission can load them.</div>}
      </div></div>
    );
  }

  const latest = new Map<string, CampaignTemplateRow>();
  for (const r of data.rows) if (!latest.has(r.stageKey)) latest.set(r.stageKey, r);
  const rows = [...latest.values()].sort((a, b) => (a.stageKey === '_shared' ? 1 : b.stageKey === '_shared' ? -1 : a.name.localeCompare(b.name)));
  const drafts = rows.filter((r) => r.status === 'draft').length;
  const gujarati = rows.filter((r) => r.needsNativeCheck).length;

  return (
    <>
      <div className="banner info">{drafts} of {rows.length} templates are drafts waiting for compliance; {gujarati} need a native Gujarati check. Approval comes in the next step.</div>
      <div className="card">
        <div className="card-head"><h3>Templates</h3><span className="count-badge">{rows.length}</span></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>Post</th><th>When</th><th>Version</th><th>Status</th><th>Gujarati</th><th>Source</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const [cls, label] = STATUS_CHIP[r.status] ?? ['mut', r.status];
                const t = r.timing as any;
                return (
                  <tr key={r.id}>
                    <td><b>{r.name}</b></td>
                    <td className="cmp-muted">{t ? `${t.when}${t.time && t.time !== 'live' ? `, ${t.time}` : ''}${t.live ? ' · live' : ''}` : '—'}</td>
                    <td>v{r.version}</td>
                    <td><span className={`st ${cls}`}>{label}</span></td>
                    <td>{r.needsNativeCheck ? <span className="st warn">Check needed</span> : <span className="cmp-muted">—</span>}</td>
                    <td className="cmp-muted">{r.source === 'import' ? 'Original, updated' : r.source === 'drafted' ? 'New draft' : 'Edited'}</td>
                    <td><button className="btn btn-ghost btn-sm" onClick={() => setOpen(r.id)}>View</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {open && <TemplateModal id={open} onClose={() => setOpen(null)} push={push} />}
    </>
  );
}

function TextBlock({ label, sub, text, x }: { label: string; sub?: string; text: string; x?: boolean }) {
  const holders = templatePlaceholders(text);
  return (
    <div className="cmp-text">
      <div className="cmp-text-head"><b>{label}</b>{sub && <span className="cmp-muted"> · {sub}</span>}
        {x && <span className="cmp-muted"> · {xLength(text)} characters before filling</span>}
      </div>
      <pre>{text}</pre>
      {holders.length > 0 && <div className="cmp-holders">{holders.map((h) => <code key={h}>{h}</code>)}</div>}
    </div>
  );
}

function TemplateModal({ id, onClose, push }: { id: string; onClose: () => void; push: Push }) {
  const [t, setT] = useState<CampaignTemplateDetail | null>(null);
  const [mode, setMode] = useState<'brand' | 'ghost'>('brand');
  useEffect(() => { api.fetchCampaignTemplate(id).then(setT).catch((e) => { push(e.message, 'err'); onClose(); }); }, [id, push, onClose]);
  if (!t) return <Modal title="Template" onClose={onClose} width={900}><Loader /></Modal>;
  const shared = t.stageKey === '_shared';
  const c = t.content ?? {};
  const m = c[mode] ?? {};
  return (
    <Modal title={t.name} sub={`Version ${t.version} · ${STATUS_CHIP[t.status]?.[1] ?? t.status}${t.needsNativeCheck ? ' · Gujarati check needed' : ''}`} onClose={onClose} width={900}>
      {t.notes && <div className="banner warn"><span>{t.notes}</span></div>}
      {shared ? (
        <div className="cmp-shared">
          {Object.entries(c).map(([k, v]) => (
            Array.isArray(v)
              ? <div key={k} className="cmp-text"><div className="cmp-text-head"><b>{k}</b></div><div className="cmp-holders">{v.map((w: string) => <code key={w}>{w}</code>)}</div></div>
              : <TextBlock key={k} label={k} text={String(v)} />
          ))}
        </div>
      ) : (
        <>
          {c.ghost && (
            <div className="seg" role="tablist" style={{ marginBottom: 12 }}>
              {(['brand', 'ghost'] as const).map((k) => (
                <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{k === 'brand' ? 'Brand' : 'Ghost'}</button>
              ))}
            </div>
          )}
          {CAMPAIGN_FORMATS.filter((f) => m[f.key]).map((f) => (
            <TextBlock key={f.key} label={f.label} sub={f.usedFor} text={m[f.key]} x={f.key === 'x_en'} />
          ))}
          {m.creative && (
            <div className="cmp-text">
              <div className="cmp-text-head"><b>Image text</b></div>
              <pre>{[m.creative.headline, m.creative.subline, ...(m.creative.points ?? []).filter(Boolean).map((p: string) => `• ${p}`)].join('\n')}</pre>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
