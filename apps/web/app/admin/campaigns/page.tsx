'use client';
/**
 * Admin → Campaigns (IPO Campaign Module, 2026-12-11). Steps 1-2: Plans, and
 * Templates with versions and maker-checker approval. Investoyard's own team only — the API requires scope "all" and a
 * campaign permission on every route.
 *
 *   Plans      Silver / Gold / Platinum: what each creates. Editable by
 *              campaign.templates; everyone with campaign.view can read them.
 *   Templates  the post wording, one row per version. The starter set is
 *              imported as drafts; approval comes in step 2.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CAMPAIGN_FORMATS, CAMPAIGN_LANG_LABEL, CAMPAIGN_PLACEHOLDERS, CAMPAIGN_PLATFORMS, CAMPAIGN_POST_TYPES, CAMPAIGN_SHARED_LISTS,
  CAMPAIGN_TEMPLATE_CHECKLIST, campaignTemplateChecks, fillCampaignSample, templatePlaceholders, xLength,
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
import type { CampaignApprovalRow, CampaignDueRow, CampaignPlanRow, CampaignTemplateDetail, CampaignTemplateRow } from '@/lib/tenants-admin';
import { CAMPAIGN_STATUS } from '@/lib/campaignUi';
import { drawImageGroups, imageGroups } from '@/lib/campaignImages';

type Tab = 'due' | 'ipos' | 'approvals' | 'plans' | 'templates';
const TABS: Tab[] = ['due', 'ipos', 'approvals', 'plans', 'templates'];
type Push = (text: string, tone?: 'ok' | 'err') => void;
const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const tierClass = (key: string) => (key === 'silver' ? 'cmp-silver' : key === 'gold' ? 'cmp-gold' : key === 'platinum' ? 'cmp-plat' : '');

export default function CampaignsAdmin() {
  const me = useOperator();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('due');
  // ?tab=approvals etc., from the bell and the dashboard
  useEffect(() => { const q = new URLSearchParams(window.location.search).get('tab') as Tab | null; if (q && TABS.includes(q)) setTab(q); }, []);
  if (!operatorCan(me, 'campaign.view')) return <NoAccess />;
  const canEdit = operatorCan(me, 'campaign.templates');
  return (
    <div>
      <PageHead title="Campaigns" sub="Social media posts for each IPO, built from its data." />
      <div className="seg" role="tablist" style={{ marginBottom: 16 }}>
        {([['due', 'Posts due'], ['ipos', 'IPOs'], ['approvals', 'Approvals'], ['plans', 'Plans'], ['templates', 'Templates']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'due' && <DueView canPrepare={operatorCan(me, 'campaign.prepare')} canApprove={operatorCan(me, 'campaign.approve')} push={toast.push} />}
      {tab === 'ipos' && <IposView push={toast.push} />}
      {tab === 'approvals' && <ApprovalsView canApprove={operatorCan(me, 'campaign.approve')} meId={me?.id ?? ''} push={toast.push} />}
      {tab === 'plans' && <PlansView canEdit={canEdit} push={toast.push} />}
      {tab === 'templates' && <TemplatesView canEdit={canEdit} meId={me?.id ?? ''} push={toast.push} />}
      <Toasts toasts={toast.toasts} />
    </div>
  );
}

/* ── IPOs ──────────────────────────────────────────────────────────────── */

function IposView({ push }: { push: Push }) {
  const [rows, setRows] = useState<api.CampaignListRow[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => { api.fetchCampaigns().then(setRows).catch((e) => push(e.message, 'err')); }, [push]);
  if (!rows) return <Loader />;
  const shown = rows.filter((r) => !q || `${r.symbol} ${r.name}`.toLowerCase().includes(q.toLowerCase()));
  const d = (x: string | null) => (x ? new Date(`${x}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
  return (
    <>
      <div className="filter-row">
        <div className="field" style={{ minWidth: 260 }}><label>Search</label><input className="input" value={q} placeholder="Symbol or name" onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <div className="card">
        <div className="card-head"><h3>IPOs</h3><span className="count-badge">{shown.length}</span></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>IPO</th><th>Board</th><th>Bidding</th><th>Campaign</th><th>Posts</th><th>Next post</th><th /></tr></thead>
            <tbody>
              {shown.map((r) => {
                const c = r.campaign;
                const n = (k: string) => c?.counts[k] ?? 0;
                return (
                  <tr key={r.ipoId}>
                    <td><b>{r.symbol}</b> <span className="cmp-muted">{r.name}</span>{r.hidden && <span className="cmp-ghost">hidden</span>}</td>
                    <td>{r.type === 'sme' ? 'SME' : 'Mainboard'}</td>
                    <td className="cmp-nw">{d(r.openDate)} – {d(r.closeDate)}</td>
                    <td>{!c ? <span className="cmp-muted">Not set up</span> : !c.enabled ? <span className="st mut">Off</span> : <span className={`cmp-tier ${tierClass(c.planKey)}`}>{c.planKey}</span>}</td>
                    <td className="cmp-small">{c?.enabled ? <>{n('ready') + n('approved')} ready{n('needs_approval') ? <> · <b>{n('needs_approval')} need approval</b></> : null}{n('blocked') ? <> · {n('blocked')} fail a check</> : null}{n('held') ? <> · <b>{n('held')} held</b></> : null}{n('posted') ? <> · {n('posted')} posted</> : null}{n('needs_image') ? <> · {n('needs_image')} need an image</> : null} · {n('waiting_template')} awaiting template · {n('needs_data')} need data</> : '—'}</td>
                    <td className="cmp-nw cmp-small">{c?.nextDue ? new Date(c.nextDue).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—'}</td>
                    <td><a className="btn btn-ghost btn-sm" href={`/admin/campaigns/ipo?symbol=${encodeURIComponent(r.symbol)}`}>{c ? 'Open' : 'Set up'}</a></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/* ── Posts due ─────────────────────────────────────────────────────────── */

const dueTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/**
 * Every post to put out now (due within the hour, or up to a day late), across
 * IPOs, in time order, with Copy, Download and Mark posted; held live posts with
 * their reason, Release and Refresh figures. Missing images are drawn here
 * automatically for someone who can prepare posts.
 */
function DueView({ canPrepare, canApprove, push }: { canPrepare: boolean; canApprove: boolean; push: Push }) {
  const [rows, setRows] = useState<CampaignDueRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<string | null>(null);
  const [openText, setOpenText] = useState<string | null>(null);
  const load = useCallback(() => { api.fetchCampaignDue().then(setRows).catch((e) => push(e.message, 'err')); }, [push]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 60_000);
    return () => clearInterval(t);
  }, [load]);
  const groups = useMemo(() => (rows ? imageGroups(rows.filter((r) => r.status !== 'posted'), null, null) : []), [rows]);
  const todo = groups.filter((g) => g.need && !g.uploaded);
  useEffect(() => {
    if (!canPrepare || drawing || !todo.length) return;
    let alive = true;
    setDrawing('Drawing images…');
    drawImageGroups(todo, (n, total) => { if (alive) setDrawing(`Drawing images ${n + 1} of ${total}…`); })
      .catch((e) => push(`Images: ${e.message}`, 'err'))
      .finally(() => { if (alive) { setDrawing(null); load(); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPrepare, todo.length]);
  if (!rows) return <Loader />;
  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); push(ok, 'ok'); load(); }
    catch (e: any) { push(e.message, 'err'); }
    finally { setBusy(null); }
  };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); push('Copied.', 'ok'); } catch { push('Could not copy.', 'err'); } };
  const pending = rows.filter((r) => r.status !== 'posted');
  const posted = rows.filter((r) => r.status === 'posted');
  // one block per post slot and mode
  const blocks = new Map<string, CampaignDueRow[]>();
  for (const r of pending) {
    const k = `${r.campaignId}|${r.slotKey}|${r.mode}`;
    blocks.set(k, [...(blocks.get(k) ?? []), r]);
  }
  const plat = (p: string) => CAMPAIGN_PLATFORMS.find((x) => x.key === p)?.label ?? p;
  const chipOf = (s: string) => { const [c, l] = CAMPAIGN_STATUS[s] ?? ['mut', s]; return <span className={`st ${c}`}>{l}</span>; };
  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>Posts due</h3><span className="count-badge">{blocks.size}</span>
          <span className="cmp-head-right cmp-small cmp-muted">{drawing ?? 'Due within the hour or up to a day late · refreshes every minute'}</span>
        </div>
        {!blocks.size ? <div className="card-pad cmp-muted">Nothing to post right now. Live subscription posts appear here at their time, once the figures are read.</div> : (
          <div className="cmp-due">
            {[...blocks.values()].map((list) => {
              const p0 = list[0];
              const held = list.filter((r) => r.status === 'held');
              const ready = list.filter((r) => ['ready', 'approved'].includes(r.status));
              const late = new Date(p0.dueAt).getTime() < Date.now() - 15 * 60_000;
              const live = p0.data && (p0.data as any).live;
              return (
                <section key={`${p0.campaignId}|${p0.slotKey}|${p0.mode}`} className="cmp-due-block">
                  <div className="cmp-row cmp-between">
                    <div>
                      <span className={`cmp-due-time${late ? ' late' : ''}`}>{dueTime(p0.dueAt)}{late ? ' · late' : ''}</span>{' '}
                      <a href={`/admin/campaigns/ipo?symbol=${encodeURIComponent(p0.symbol ?? '')}`}><b>{p0.symbol}</b></a> · {p0.data?.label ?? p0.stageKey}
                      {p0.kind === 'live' && <span className="cmp-live">live</span>}{p0.kind === 'milestone' && <span className="cmp-live">milestone</span>}{p0.mode === 'ghost' && <span className="cmp-ghost">ghost</span>}
                      {live?.values?.asof && <div className="cmp-small cmp-muted">Figures as of {live.values.asof}{live.values.total_x ? ` · overall ${live.values.total_x}x` : ''}{live.released ? ` · released by ${live.released.byName ?? 'someone'}` : ''}</div>}
                    </div>
                    {canPrepare && ready.length > 1 && <button className="btn btn-primary btn-sm" disabled={busy === p0.id} onClick={() => act(p0.id, () => api.markCampaignPosted(ready.map((r) => r.id)), `${ready.length} marked posted.`)}>Mark all {ready.length} posted</button>}
                  </div>
                  {held.length > 0 && (
                    <div className="banner bad">
                      <span>Held: {(live?.problems ?? []).join(' ')}</span>
                      <span className="cmp-row">
                        {canApprove && <button className="btn btn-secondary btn-sm" disabled={busy === `rel${p0.id}`} onClick={() => act(`rel${p0.id}`, () => api.releaseCampaignPosts(held.map((r) => r.id)), 'Released.')}>Release as is</button>}
                        {canPrepare && p0.kind === 'live' && <button className="btn btn-ghost btn-sm" disabled={busy === `ref${p0.id}`} onClick={() => act(`ref${p0.id}`, () => api.refreshCampaignFigures(held.map((r) => r.id)), 'Figures read again.')}>Read figures again</button>}
                      </span>
                    </div>
                  )}
                  <div className="cmp-due-rows">
                    {list.map((r) => (
                      <div key={r.id} className="cmp-due-row">
                        <div className="cmp-due-img">{r.imageUrl ? <a href={r.imageUrl} target="_blank" rel="noreferrer"><img src={r.imageUrl} alt={`Image for ${plat(r.platform)}`} /></a> : <span className="cmp-muted cmp-small">{['instagram', 'facebook', 'whatsapp', 'x', 'linkedin'].includes(r.platform) ? 'No image yet' : 'No image'}</span>}</div>
                        <div className="cmp-due-main">
                          <div><b>{plat(r.platform)}</b> · {CAMPAIGN_LANG_LABEL[r.lang as 'en' | 'gu'] ?? r.lang} {chipOf(r.status)}</div>
                          {openText === r.id ? <pre className="cmp-appr-text">{r.text}</pre> : <div className="cmp-small cmp-muted cmp-due-snip">{r.text.split('\n')[0]}</div>}
                        </div>
                        <div className="cmp-row cmp-due-act">
                          <button className="btn btn-ghost btn-sm" onClick={() => setOpenText(openText === r.id ? null : r.id)}>{openText === r.id ? 'Hide' : 'Show'}</button>
                          <button className="btn btn-ghost btn-sm" onClick={() => copy(r.text)}>Copy text</button>
                          {r.imageUrl && <a className="btn btn-ghost btn-sm" href={r.imageUrl} download target="_blank" rel="noreferrer">Image</a>}
                          {canPrepare && ['ready', 'approved'].includes(r.status) && <button className="btn btn-primary btn-sm" disabled={busy === r.id} onClick={() => act(r.id, () => api.markCampaignPosted([r.id]), 'Marked posted.')}>Mark posted</button>}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      {posted.length > 0 && (
        <div className="card">
          <div className="card-head"><h3>Posted in the last day</h3><span className="count-badge">{posted.length}</span></div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>Posted</th><th>Post</th><th>Platform</th><th>By</th><th /></tr></thead>
              <tbody>
                {posted.map((r) => (
                  <tr key={r.id}>
                    <td className="cmp-nw cmp-small">{r.postedAt ? dueTime(r.postedAt) : '—'}</td>
                    <td><b>{r.symbol}</b> · {r.data?.label ?? r.stageKey}</td>
                    <td className="cmp-small">{plat(r.platform)} · {CAMPAIGN_LANG_LABEL[r.lang as 'en' | 'gu'] ?? r.lang}</td>
                    <td className="cmp-small">{r.postedByName ?? '—'}</td>
                    <td>{canPrepare && <button className="btn btn-ghost btn-sm" disabled={busy === r.id} onClick={() => act(r.id, () => api.unmarkCampaignPosted([r.id]), 'Unmarked.')}>Undo</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

/* ── Approvals ─────────────────────────────────────────────────────────── */

/** Posts a colleague edited or gave an uploaded image, waiting for a second person. */
function ApprovalsView({ canApprove, meId, push }: { canApprove: boolean; meId: string; push: Push }) {
  const [rows, setRows] = useState<CampaignApprovalRow[] | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.fetchCampaignApprovals().then(setRows).catch((e) => push(e.message, 'err')); }, [push]);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <Loader />;
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); push(ok, 'ok'); setRejecting(null); setNote(''); load(); }
    catch (e: any) { push(e.message, 'err'); }
    finally { setBusy(false); }
  };
  const plat = (p: string) => CAMPAIGN_PLATFORMS.find((x) => x.key === p)?.label ?? p;
  return (
    <div className="card">
      <div className="card-head"><h3>Waiting for approval</h3><span className="count-badge">{rows.length}</span></div>
      {!rows.length ? <div className="card-pad cmp-muted">Nothing is waiting. Posts built straight from an approved template need no approval; only edited text or an uploaded image does.</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>Due</th><th>IPO · post</th><th>Text</th><th>Image</th><th>Prepared by</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const [cls, label] = CAMPAIGN_STATUS[r.status] ?? ['mut', r.status];
                const mine = r.preparedById.includes(meId);
                const c = r.checks ?? {};
                return (
                  <tr key={r.id}>
                    <td className="cmp-nw cmp-small">{new Date(r.dueAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td>
                    <td>
                      <a href={`/admin/campaigns/ipo?symbol=${encodeURIComponent(r.symbol ?? '')}`}><b>{r.symbol}</b></a> · {(r.data as any)?.label ?? r.stageKey}
                      <div className="cmp-small cmp-muted">{plat(r.platform)} · {CAMPAIGN_LANG_LABEL[r.lang as 'en' | 'gu'] ?? r.lang}{r.mode === 'ghost' ? ' · ghost' : ''} <span className={`st ${cls}`}>{label}</span></div>
                      {r.status === 'rejected' && c.rejection && <div className="cmp-small">Rejected by {c.rejection.byName ?? 'someone'}: {c.rejection.note}</div>}
                    </td>
                    <td style={{ minWidth: 280 }}><pre className="cmp-appr-text">{r.text}</pre>{r.edited && <div className="cmp-small cmp-muted">edited</div>}</td>
                    <td>{r.imageUrl ? <a href={r.imageUrl} target="_blank" rel="noreferrer"><img className="cmp-appr-img" src={r.imageUrl} alt="Post image" /></a> : <span className="cmp-muted">—</span>}{r.imageSource === 'uploaded' && <div className="cmp-small cmp-muted">uploaded</div>}</td>
                    <td className="cmp-small">{r.preparedBy.join(', ') || '—'}</td>
                    <td style={{ minWidth: 200 }}>
                      {!canApprove ? <span className="cmp-small cmp-muted">Needs someone with approval rights.</span>
                        : mine ? <span className="cmp-small cmp-muted">You prepared this; someone else approves it.</span>
                          : rejecting === r.id ? (
                            <div className="cmp-decide">
                              <textarea className="input" rows={2} placeholder="Why is it rejected?" value={note} onChange={(e) => setNote(e.target.value)} />
                              <div className="cmp-row">
                                <button className="btn btn-danger btn-sm" disabled={busy || !note.trim()} onClick={() => act(() => api.rejectCampaignPosts([r.id], note.trim()), 'Rejected.')}>Reject</button>
                                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRejecting(null)}>Cancel</button>
                              </div>
                            </div>
                          ) : (
                            <div className="cmp-row">
                              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.approveCampaignPosts([r.id]), 'Approved.')}>Approve</button>
                              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setRejecting(r.id); setNote(''); }}>Reject…</button>
                            </div>
                          )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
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

const STATUS_CHIP: Record<string, [string, string]> = {
  draft: ['warn', 'Draft'], approved: ['ok', 'Approved'], retired: ['mut', 'Retired'], rejected: ['bad', 'Rejected'],
};
const chip = (status: string) => { const [cls, label] = STATUS_CHIP[status] ?? ['mut', status]; return <span className={`st ${cls}`}>{label}</span>; };

function TemplatesView({ canEdit, meId, push }: { canEdit: boolean; meId: string; push: Push }) {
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

  // one line per post kind: its newest version, and the approved one in use if that is older
  const byStage = new Map<string, { latest: CampaignTemplateRow; inUse: CampaignTemplateRow | null }>();
  for (const r of data.rows) {
    const cur = byStage.get(r.stageKey);
    if (!cur) byStage.set(r.stageKey, { latest: r, inUse: r.status === 'approved' ? r : null });
    else if (!cur.inUse && r.status === 'approved') cur.inUse = r;
  }
  const lines = [...byStage.values()].sort((a, b) => (a.latest.stageKey === '_shared' ? 1 : b.latest.stageKey === '_shared' ? -1 : a.latest.name.localeCompare(b.latest.name)));
  const waiting = lines.filter((l) => l.latest.status === 'draft').length;
  const approved = lines.filter((l) => l.inUse).length;
  const gujarati = lines.filter((l) => l.latest.needsNativeCheck).length;

  return (
    <>
      <div className="banner info">
        <span>{approved} of {lines.length} templates approved · {waiting} waiting for approval · {gujarati} need a native Gujarati check. A post can only be made from an approved template.</span>
      </div>
      <div className="card">
        <div className="card-head"><h3>Templates</h3><span className="count-badge">{lines.length}</span></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>Post</th><th>When</th><th>In use</th><th>Newest version</th><th>Gujarati</th><th /></tr></thead>
            <tbody>
              {lines.map(({ latest: r, inUse }) => {
                const t = r.timing as any;
                return (
                  <tr key={r.stageKey}>
                    <td><b>{r.name}</b></td>
                    <td className="cmp-muted">{t ? `${t.when}${t.time && t.time !== 'live' ? `, ${t.time}` : ''}${t.live ? ' · live' : ''}` : '—'}</td>
                    <td>{inUse ? <span className="st ok">v{inUse.version}</span> : <span className="cmp-muted">None yet</span>}</td>
                    <td>{inUse && inUse.id === r.id ? <span className="cmp-muted">Same</span> : <>v{r.version} {chip(r.status)}</>}</td>
                    <td>{r.needsNativeCheck ? <span className="st warn">Check needed</span> : <span className="cmp-muted">—</span>}</td>
                    <td><button className="btn btn-ghost btn-sm" onClick={() => setOpen(r.id)}>Open</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {open && <TemplateModal id={open} canEdit={canEdit} meId={meId} push={push} onClose={() => setOpen(null)} onChanged={(id) => { load(); setOpen(id); }} />}
    </>
  );
}

function TextBlock({ label, sub, text, x, shared, sample }: { label: string; sub?: string; text: string; x?: boolean; shared: Record<string, unknown>; sample: boolean }) {
  const holders = templatePlaceholders(text);
  const filled = fillCampaignSample(text, shared);
  return (
    <div className="cmp-text">
      <div className="cmp-text-head"><b>{label}</b>{sub && <span className="cmp-muted"> · {sub}</span>}
        {x && <span className="cmp-muted"> · {xLength(filled)} of 280 characters with sample figures</span>}
      </div>
      <pre>{sample ? filled : text}</pre>
      {!sample && holders.length > 0 && <div className="cmp-holders">{holders.map((h) => <code key={h} title={CAMPAIGN_PLACEHOLDERS[h]?.label ?? 'shared line'}>{h}</code>)}</div>}
    </div>
  );
}

function ChecksPanel({ checks }: { checks: { errors: string[]; warnings: string[] } }) {
  if (!checks.errors.length && !checks.warnings.length) return <div className="banner ok"><span>All automatic checks pass.</span></div>;
  return (
    <>
      {checks.errors.length > 0 && <div className="banner bad"><span>Fix before approval: {checks.errors.join(' ')}</span></div>}
      {checks.warnings.length > 0 && <div className="banner warn"><span>Worth a look: {checks.warnings.join(' ')}</span></div>}
    </>
  );
}

function TemplateModal({ id, canEdit, meId, push, onClose, onChanged }: {
  id: string; canEdit: boolean; meId: string; push: Push; onClose: () => void; onChanged: (id: string) => void;
}) {
  const [t, setT] = useState<CampaignTemplateDetail | null>(null);
  const [mode, setMode] = useState<'brand' | 'ghost'>('brand');
  const [sample, setSample] = useState(false);
  const [action, setAction] = useState<'edit' | 'approve' | 'reject' | null>(null);
  useEffect(() => { setT(null); api.fetchCampaignTemplate(id).then(setT).catch((e) => { push(e.message, 'err'); onClose(); }); }, [id, push, onClose]);
  if (!t) return <Modal title="Template" onClose={onClose} width={900}><Loader /></Modal>;
  const shared = t.stageKey === '_shared';
  const c = t.content ?? {};
  const m = c[mode] ?? {};
  const ownVersion = !!t.authorId && t.authorId === meId;
  const canDecide = canEdit && t.status === 'draft' && t.isLatest && !ownVersion;

  if (action === 'edit') return <TemplateEditModal t={t} onClose={() => setAction(null)} onSaved={(row) => { push(`Saved as version ${row.version}, a draft for approval.`, 'ok'); onChanged(row.id); }} />;
  if (action === 'approve') return <ApproveModal t={t} onClose={() => setAction(null)} onDone={() => { push(`${t.name} v${t.version} approved.`, 'ok'); onChanged(t.id); }} />;
  if (action === 'reject') return <RejectModal t={t} onClose={() => setAction(null)} onDone={() => { push(`${t.name} v${t.version} rejected.`, 'ok'); onChanged(t.id); }} />;

  return (
    <Modal title={t.name} sub={`Version ${t.version}${t.needsNativeCheck ? ' · Gujarati check needed' : ''}${t.isLatest ? '' : ' · an older version'}`} onClose={onClose} width={920}>
      <div className="cmp-row">{chip(t.status)}
        <span className="cmp-muted">
          {t.source === 'edited' ? `Written by ${t.createdByName ?? 'someone'}` : 'From the starter set'}, {when(t.createdAt)}
          {t.approvedAt ? ` · approved by ${t.approvedByName ?? 'someone'}, ${when(t.approvedAt)}` : ''}
        </span>
      </div>
      {t.notes && <div className="banner warn"><span>{t.notes}</span></div>}
      <ChecksPanel checks={t.checks} />

      <div className="cmp-row">
        {!shared && c.ghost && (
          <div className="seg" role="tablist">
            {(['brand', 'ghost'] as const).map((k) => (
              <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{k === 'brand' ? 'Brand' : 'Ghost'}</button>
            ))}
          </div>
        )}
        <label className="cmp-row"><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} /> Show with sample figures</label>
      </div>

      {shared ? (
        <div className="cmp-shared">
          {Object.entries(c).map(([k, v]) => (
            Array.isArray(v)
              ? <div key={k} className="cmp-text"><div className="cmp-text-head"><b>{k}</b></div><div className="cmp-holders">{v.map((w: string) => <code key={w}>{w}</code>)}</div></div>
              : <TextBlock key={k} label={k} text={String(v)} shared={c} sample={sample} />
          ))}
        </div>
      ) : (
        <>
          {CAMPAIGN_FORMATS.filter((f) => m[f.key]).map((f) => (
            <TextBlock key={f.key} label={f.label} sub={f.usedFor} text={m[f.key]} x={f.key === 'x_en'} shared={t.shared} sample={sample} />
          ))}
          {m.creative_gu?.headline && (
            <div className="cmp-text">
              <div className="cmp-text-head"><b>Gujarati image text</b></div>
              <pre>{[m.creative_gu.headline, m.creative_gu.subline, ...(m.creative_gu.points ?? []).filter(Boolean).map((p: string) => `• ${p}`)].map((x) => (sample ? fillCampaignSample(x, t.shared) : x)).join('\n')}</pre>
            </div>
          )}
          {m.creative && (
            <div className="cmp-text">
              <div className="cmp-text-head"><b>Image text</b></div>
              <pre>{[m.creative.headline, m.creative.subline, ...(m.creative.points ?? []).filter(Boolean).map((p: string) => `• ${p}`)].map((x) => (sample ? fillCampaignSample(x, t.shared) : x)).join('\n')}</pre>
            </div>
          )}
        </>
      )}

      <h4 className="cmp-h4">Versions</h4>
      <div className="cmp-history">
        {t.history.map((h) => (
          <button key={h.id} type="button" className={`cmp-hist${h.id === t.id ? ' on' : ''}`} onClick={() => h.id !== t.id && onChanged(h.id)}>
            <b>v{h.version}</b> {chip(h.status)}
            <span className="cmp-muted">{h.source === 'edited' ? h.createdByName ?? 'someone' : 'starter set'}, {when(h.createdAt)}</span>
          </button>
        ))}
      </div>
      {t.approvals.length > 0 && (
        <>
          <h4 className="cmp-h4">Decisions on this version</h4>
          <ul className="cmp-decisions">
            {t.approvals.map((a) => <li key={a.id}><b>{a.decision === 'approved' ? 'Approved' : 'Rejected'}</b> by {a.approverName ?? 'someone'}, {when(a.createdAt)}{a.note ? ` — ${a.note}` : ''}</li>)}
          </ul>
        </>
      )}

      {canEdit && t.isLatest && (
        <div className="cmp-actions">
          {ownVersion && t.status === 'draft' && <span className="cmp-muted cmp-why">You wrote this version, so someone else must approve it.</span>}
          {t.status !== 'retired' && <button className="btn btn-secondary" onClick={() => setAction('edit')}>Edit (new version)</button>}
          {canDecide && <button className="btn btn-secondary" onClick={() => setAction('reject')}>Reject</button>}
          {canDecide && <button className="btn btn-primary" onClick={() => setAction('approve')}>Approve…</button>}
        </div>
      )}
    </Modal>
  );
}

const SHARED_LISTS = new Set<string>(CAMPAIGN_SHARED_LISTS as readonly string[]);

function TemplateEditModal({ t, onClose, onSaved }: { t: CampaignTemplateDetail; onClose: () => void; onSaved: (row: CampaignTemplateRow) => void }) {
  const shared = t.stageKey === '_shared';
  const [content, setContent] = useState<Record<string, any>>(() => JSON.parse(JSON.stringify(t.content ?? {})));
  const [name, setName] = useState(t.name);
  const [notes, setNotes] = useState(t.notes ?? '');
  const [mode, setMode] = useState<'brand' | 'ghost'>('brand');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sharedForFill = shared ? content : t.shared;
  const checks = campaignTemplateChecks(t.stageKey, content, sharedForFill as Record<string, unknown>);
  const setText = (k: string, v: string) => setContent((c) => ({ ...c, [mode]: { ...(c[mode] ?? {}), [k]: v } }));
  const setCreative = (k: string, v: unknown, key: 'creative' | 'creative_gu' = 'creative') => setContent((c) => ({ ...c, [mode]: { ...(c[mode] ?? {}), [key]: { ...(c[mode]?.[key] ?? {}), [k]: v } } }));
  const save = async () => {
    setBusy(true); setErr(null);
    try { onSaved(await api.saveCampaignTemplate({ baseId: t.id, name, content, notes })); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const m = content[mode] ?? {};
  return (
    <Modal title={`Edit: ${t.name}`} sub={`Saves as version ${t.version + 1}, a draft that needs approval. The version in use stays until then.`} onClose={onClose} width={920}>
      <div className="cmp-grid">
        <div className="field"><label>Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
        <div className="field"><label>Note for the approver</label><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></div>
      </div>
      {shared ? (
        Object.entries(content).map(([k, v]) => (
          <div key={k} className="field">
            <label>{k}{SHARED_LISTS.has(k) ? ' (one per line)' : ''}</label>
            <textarea className="input cmp-ta" rows={SHARED_LISTS.has(k) ? 5 : 2}
              value={Array.isArray(v) ? v.join('\n') : String(v ?? '')}
              onChange={(e) => setContent((c) => ({ ...c, [k]: SHARED_LISTS.has(k) ? e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) : e.target.value }))} />
          </div>
        ))
      ) : (
        <>
          {content.ghost && (
            <div className="seg" role="tablist" style={{ marginBottom: 12 }}>
              {(['brand', 'ghost'] as const).map((k) => (
                <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{k === 'brand' ? 'Brand' : 'Ghost'}</button>
              ))}
            </div>
          )}
          {CAMPAIGN_FORMATS.filter((f) => m[f.key] !== undefined).map((f) => (
            <div key={f.key} className="field">
              <label>{f.label} <span className="cmp-muted">· {f.usedFor}</span>
                {f.key === 'x_en' && <span className="cmp-muted"> · {xLength(fillCampaignSample(m[f.key] ?? '', sharedForFill as Record<string, unknown>))} of 280 with sample figures</span>}
              </label>
              <textarea className="input cmp-ta" rows={Math.min(14, Math.max(3, String(m[f.key] ?? '').split('\n').length + 1))}
                value={m[f.key] ?? ''} onChange={(e) => setText(f.key, e.target.value)} />
            </div>
          ))}
          {m.creative && (
            <div className="cmp-grid">
              <div className="field"><label>Image headline</label><input className="input" value={m.creative.headline ?? ''} onChange={(e) => setCreative('headline', e.target.value)} /></div>
              <div className="field"><label>Image sub-line</label><input className="input" value={m.creative.subline ?? ''} onChange={(e) => setCreative('subline', e.target.value)} /></div>
              {[0, 1, 2].map((i) => (
                <div key={i} className="field"><label>Image point {i + 1}</label>
                  <input className="input" value={m.creative.points?.[i] ?? ''} onChange={(e) => { const p = [...(m.creative.points ?? ['', '', ''])]; p[i] = e.target.value; setCreative('points', p); }} />
                </div>
              ))}
            </div>
          )}
          {m.creative && (
            <>
              <p className="cmp-muted cmp-small">Gujarati image text (optional). When filled, the Gujarati posts get their own image; when empty they use the English image.</p>
              <div className="cmp-grid">
                <div className="field"><label>Gujarati image headline</label><input className="input" value={m.creative_gu?.headline ?? ''} onChange={(e) => setCreative('headline', e.target.value, 'creative_gu')} /></div>
                <div className="field"><label>Gujarati image sub-line</label><input className="input" value={m.creative_gu?.subline ?? ''} onChange={(e) => setCreative('subline', e.target.value, 'creative_gu')} /></div>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="field"><label>Gujarati image point {i + 1}</label>
                    <input className="input" value={m.creative_gu?.points?.[i] ?? ''} onChange={(e) => { const p = [...(m.creative_gu?.points ?? ['', '', ''])]; p[i] = e.target.value; setCreative('points', p, 'creative_gu'); }} />
                  </div>
                ))}
              </div>
            </>
          )}
          <p className="cmp-muted cmp-small">Placeholders in curly brackets are filled from each IPO. Known: {Object.keys(CAMPAIGN_PLACEHOLDERS).length} IPO fields plus the shared lines (risk_en, brand_disclaimer, brand_cta…).</p>
        </>
      )}
      <ChecksPanel checks={checks} />
      {err && <div className="banner bad"><span>Not saved: {err}</span></div>}
      <div className="cmp-actions">
        <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : `Save as version ${t.version + 1}`}</button>
      </div>
    </Modal>
  );
}

function ApproveModal({ t, onClose, onDone }: { t: CampaignTemplateDetail; onClose: () => void; onDone: () => void }) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [native, setNative] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const all = CAMPAIGN_TEMPLATE_CHECKLIST.every((c) => ticked.has(c.key)) && (!t.needsNativeCheck || native) && t.checks.errors.length === 0;
  const submit = async () => {
    setBusy(true); setProblems([]);
    try { await api.approveCampaignTemplate({ id: t.id, checklist: [...ticked], nativeChecked: native, note }); onDone(); }
    catch (e: any) { setProblems(e.problems?.length ? e.problems : [e.message]); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={`Approve: ${t.name} v${t.version}`} sub="Tick each point after reading every text, in both modes and both languages." onClose={onClose} width={720}>
      <ChecksPanel checks={t.checks} />
      <div className="cmp-checklist">
        {CAMPAIGN_TEMPLATE_CHECKLIST.map((c) => (
          <label key={c.key}><input type="checkbox" checked={ticked.has(c.key)}
            onChange={(e) => setTicked((s) => { const n = new Set(s); if (e.target.checked) n.add(c.key); else n.delete(c.key); return n; })} /> {c.label}</label>
        ))}
        {t.needsNativeCheck && <label className="cmp-native"><input type="checkbox" checked={native} onChange={(e) => setNative(e.target.checked)} /> A native Gujarati speaker has checked the Gujarati text</label>}
      </div>
      <div className="field"><label>Note (optional)</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></div>
      {problems.length > 0 && <div className="banner bad"><span>Not approved: {problems.join(' ')}</span></div>}
      <div className="cmp-actions">
        <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy || !all}>{busy ? 'Approving…' : 'Approve'}</button>
      </div>
    </Modal>
  );
}

function RejectModal({ t, onClose, onDone }: { t: CampaignTemplateDetail; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setErr(null);
    try { await api.rejectCampaignTemplate({ id: t.id, note }); onDone(); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={`Reject: ${t.name} v${t.version}`} sub="The writer sees your note and saves a corrected version." onClose={onClose} width={620}>
      <div className="field"><label>What needs to change</label><textarea className="input cmp-ta" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></div>
      {err && <div className="banner bad"><span>{err}</span></div>}
      <div className="cmp-actions">
        <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn btn-danger" onClick={submit} disabled={busy || !note.trim()}>{busy ? 'Rejecting…' : 'Reject'}</button>
      </div>
    </Modal>
  );
}
