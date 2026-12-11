'use client';
/**
 * Admin → Campaigns → one IPO (IPO Campaign Module step 3, 2026-12-11).
 *
 * The campaign form (on/off, plan, per-IPO customisation, content the IPO
 * record does not hold) and the post calendar the API builds from it. Saving
 * rebuilds the calendar at once; the API also rebuilds every 5 minutes when
 * the IPO's dates, the plan or a template change.
 */
import { Fragment, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  CAMPAIGN_LANG_LABEL, CAMPAIGN_PLATFORMS, campaignSettingsDiff, mergeCampaignSettings,
  type CampaignContent, type CampaignSettings,
} from '@investoyard/shared-types';
import { useOperator } from '@/lib/operator-context';
import { operatorCan } from '@/lib/operator';
import { NoAccess } from '@/components/AdminUI';
import { PageHead, Toggle } from '@/components/ui/Form';
import { Loader } from '@/components/ui/Loader';
import { Modal } from '@/components/ui/Modal';
import { Toasts, useToast } from '@/components/ui/Toast';
import { CampaignSettingsEditor } from '@/components/admin/CampaignSettingsEditor';
import * as api from '@/lib/tenants-admin';
import type { CampaignDetail, CampaignPostRow } from '@/lib/tenants-admin';
import { creativeKey, creativeSize, drawCreative, type CreativeSpec } from '@/lib/campaignCreative';
import { CAMPAIGN_STATUS, campaignPreparerIds } from '@/lib/campaignUi';

/** Posts that need an image drawn now: a still-image platform, image text with
 *  nothing missing, not live (figures come at post time), not finished. */
const IMAGE_SKIP = new Set(['cancelled', 'past', 'posted', 'exported', 'needs_data', 'needs_template']);
interface ImageGroup { key: string; spec: CreativeSpec; specKey: string; posts: CampaignPostRow[]; need: boolean; uploaded: boolean; url: string | null }
function imageGroups(posts: CampaignPostRow[], logoUrl: string | null): ImageGroup[] {
  const m = new Map<string, ImageGroup>();
  for (const p of posts) {
    const size = creativeSize(p.platform);
    const c = p.data?.creative;
    if (!size || !c || c.missing?.length || p.kind === 'live' || IMAGE_SKIP.has(p.status)) continue;
    const spec: CreativeSpec = { mode: p.mode, size, lang: p.lang, headline: c.headline, subline: c.subline, points: c.points, dateText: c.dateText, footer: c.footer, logoUrl };
    const key = `${p.slotKey}|${p.mode}|${p.lang}|${size}`;
    const g = m.get(key) ?? { key, spec, specKey: creativeKey(spec), posts: [], need: false, uploaded: false, url: null };
    g.posts.push(p);
    if (p.imageSource === 'uploaded') { g.uploaded = true; g.url = p.imageUrl; }
    else {
      if (!g.url) g.url = p.imageUrl;
      if (!p.imageUrl || p.checks?.imageSpec !== g.specKey) g.need = true;
    }
    m.set(key, g);
  }
  return [...m.values()];
}

const chip = (s: string) => { const [c, l] = CAMPAIGN_STATUS[s] ?? ['mut', s]; return <span className={`st ${c}`}>{l}</span>; };
const platLabel = (p: string) => CAMPAIGN_PLATFORMS.find((x) => x.key === p)?.label ?? p;
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10);
const istTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const dayHead = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDate = (d?: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
const tierClass = (key: string) => (key === 'silver' ? 'cmp-silver' : key === 'gold' ? 'cmp-gold' : key === 'platinum' ? 'cmp-plat' : '');

/** Only the settings that differ from the plan, so later plan changes still reach this IPO. */
function overridesOf(plan: CampaignSettings, s: CampaignSettings): Partial<CampaignSettings> | null {
  const diff = campaignSettingsDiff(plan, s);
  if (!diff.length) return null;
  const o: any = {};
  for (const d of diff) {
    const [top, sub] = d.split('.');
    if (top === 'posts' || top === 'languages') { o[top] = o[top] ?? {}; o[top][sub] = (s as any)[top][sub]; }
    else if (top === 'snapshots' || top === 'milestones') o[top] = (s as any)[top];
    else o[top] = (s as any)[top];
  }
  return o;
}

export default function Page() {
  return <Suspense fallback={<Loader />}><CampaignIpoPage /></Suspense>;
}

function CampaignIpoPage() {
  const me = useOperator();
  const toast = useToast();
  const symbol = (useSearchParams().get('symbol') ?? '').toUpperCase();
  const [d, setD] = useState<CampaignDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!symbol) return;
    api.fetchCampaign(symbol).then((x) => { setD(x); setErr(null); }).catch((e) => setErr(e.message));
  }, [symbol]);
  useEffect(() => { load(); }, [load]);
  if (!operatorCan(me, 'campaign.view')) return <NoAccess />;
  if (!symbol) return <div className="banner info">Open a campaign from Admin → Campaigns.</div>;
  if (err) return <div className="banner bad"><span>{err}</span></div>;
  if (!d) return <Loader />;
  return (
    <div>
      <PageHead title={d.ipo.name} sub={`${d.ipo.symbol} · campaign`} back={{ href: '/admin/campaigns', label: 'Campaigns' }} />
      <Facts d={d} />
      <CampaignForm key={d.campaign?.updatedAt ?? 'new'} d={d} canEdit={operatorCan(me, 'campaign.prepare')} push={toast.push} reload={load} />
      {d.campaign && <Calendar d={d} canEdit={operatorCan(me, 'campaign.prepare')} canApprove={operatorCan(me, 'campaign.approve')} meId={me?.id ?? ''} push={toast.push} reload={load} />}
      <Toasts toasts={toast.toasts} />
    </div>
  );
}

function Facts({ d }: { d: CampaignDetail }) {
  const f = d.facts;
  const band = f.priceBandMax ? (f.priceBandMin && f.priceBandMin !== f.priceBandMax ? `₹${f.priceBandMin}–${f.priceBandMax}` : `₹${f.priceBandMax}`) : '—';
  return (
    <div className="card cmp-facts"><div className="card-pad">
      <dl className="cmp-factgrid">
        <div><dt>Board</dt><dd>{d.ipo.type === 'sme' ? 'SME' : 'Mainboard'}{d.ipo.hidden ? ' · hidden from the site' : ''}</dd></div>
        <div><dt>Bidding</dt><dd>{shortDate(f.openDate)} – {shortDate(f.closeDate)}{f.closeTime && f.closeTime !== '17:00' ? `, closes ${f.closeTime}` : ''}</dd></div>
        <div><dt>Allotment · listing</dt><dd>{shortDate(f.allotmentDate)} · {shortDate(f.listingDate)}</dd></div>
        <div><dt>Price band · lot</dt><dd>{band} · {f.lotSize ?? '—'} shares</dd></div>
        <div><dt>Subscription now</dt><dd>{d.demand.total != null ? `${d.demand.total.toFixed(2)}× overall` : 'No figures yet'}{d.demand.asOf ? <small className="cmp-muted"> · {istTime(d.demand.asOf)}</small> : null}</dd></div>
      </dl>
      {d.ipo.hidden && <div className="banner warn"><span>This IPO is hidden from the website, so Brand links to its page would not open. Publish it before posting.</span></div>}
    </div></div>
  );
}

function CampaignForm({ d, canEdit, push, reload }: { d: CampaignDetail; canEdit: boolean; push: (t: string, tone?: 'ok' | 'err') => void; reload: () => void }) {
  const c = d.campaign;
  const [enabled, setEnabled] = useState(c ? c.enabled : true);
  const [planKey, setPlanKey] = useState(c?.planKey ?? d.suggestion.planKey);
  const plan = d.plans.find((p) => p.key === planKey) ?? d.plans[0];
  const [custom, setCustom] = useState(!!(c?.overrides && Object.keys(c.overrides).length));
  const [settings, setSettings] = useState<CampaignSettings>(() => mergeCampaignSettings((d.plans.find((p) => p.key === (c?.planKey ?? d.suggestion.planKey)) ?? d.plans[0]).settings, c?.overrides as any));
  const [content, setContent] = useState<CampaignContent>(() => ({ ...(c?.content ?? d.suggestion.content) }));
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  const pickPlan = (k: string) => {
    setPlanKey(k);
    const p = d.plans.find((x) => x.key === k);
    if (p) setSettings(mergeCampaignSettings(p.settings, custom ? overridesOf(plan.settings, settings) : null));
  };
  const setHl = (key: 'highlights' | 'highlightsGu', i: number, v: string) => setContent((x) => {
    const list = [...(x[key] ?? ['', '', ''])];
    while (list.length < 3) list.push('');
    list[i] = v;
    return { ...x, [key]: list };
  });
  const save = async () => {
    if (!plan) return;
    setBusy(true); setProblems([]);
    try {
      const r = await api.saveCampaign({ ipoId: d.ipo.id, enabled, planKey, overrides: custom ? overridesOf(plan.settings, settings) : null, content });
      push(`Saved. Calendar: ${r.counts.created} new, ${r.counts.updated} changed, ${r.counts.cancelled} cancelled.`, 'ok');
      reload();
    } catch (e: any) { setProblems(e.problems?.length ? e.problems : [e.message]); }
    finally { setBusy(false); }
  };
  const suggested = d.suggestion.content.highlights ?? [];
  const dis = !canEdit;

  return (
    <div className="card"><div className="card-pad">
      <div className="cmp-row cmp-between">
        <h3 className="cmp-h3">{c ? 'Campaign' : 'Set up a campaign'}</h3>
        {c && <span className="cmp-muted cmp-small">Last saved {new Date(c.updatedAt).toLocaleString('en-IN')}{c.updatedByName ? ` by ${c.updatedByName}` : ''}</span>}
      </div>
      <div className="cmp-row">
        <Toggle on={enabled} onChange={setEnabled} disabled={dis} label="Campaign on" />
        <span>{enabled ? 'Campaign on: posts are built for this IPO' : 'Campaign off: no posts'}</span>
      </div>

      <div className="field">
        <label>Plan</label>
        <div className="cmp-planpick">
          {d.plans.map((p) => (
            <label key={p.key} className={`cmp-planopt${planKey === p.key ? ' on' : ''}`}>
              <input type="radio" name="plan" checked={planKey === p.key} disabled={dis} onChange={() => pickPlan(p.key)} />
              <span className={`cmp-tier ${tierClass(p.key)}`}>{p.name}</span>
              <small className="cmp-muted">{p.description}</small>
            </label>
          ))}
        </div>
        {!c && <small className="cmp-muted">Suggested for {d.ipo.type === 'sme' ? 'an SME' : 'a mainboard'} issue: {d.plans.find((p) => p.key === d.suggestion.planKey)?.name}.</small>}
      </div>

      <div className="cmp-row">
        <Toggle on={custom} disabled={dis} onChange={(v) => { setCustom(v); if (!v && plan) setSettings(mergeCampaignSettings(plan.settings, null)); }} label="Customise this IPO" />
        <span>Customise this IPO <small className="cmp-muted">— change any setting of the plan for this IPO only</small></span>
      </div>
      {custom && plan && <CampaignSettingsEditor value={settings} onChange={setSettings} base={plan.settings} disabled={dis} />}

      <section className="cmp-sec">
        <h3>Content</h3>
        <div className="cmp-grid">
          <div className="field">
            <label>Highlights (English) for the explainer</label>
            {[0, 1, 2].map((i) => (
              <input key={i} className="input cmp-hl" value={content.highlights?.[i] ?? ''} disabled={dis} maxLength={160}
                placeholder={`Highlight ${i + 1}`} onChange={(e) => setHl('highlights', i, e.target.value)} />
            ))}
            {suggested.length > 0 && !dis && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setContent((x) => ({ ...x, highlights: [...suggested, '', '', ''].slice(0, 3) }))}>Fill from the company strengths</button>
            )}
          </div>
          <div className="field">
            <label>Highlights (Gujarati)</label>
            {[0, 1, 2].map((i) => (
              <input key={i} className="input cmp-hl" value={content.highlightsGu?.[i] ?? ''} disabled={dis} maxLength={160}
                placeholder={`Highlight ${i + 1}`} onChange={(e) => setHl('highlightsGu', i, e.target.value)} />
            ))}
            <small className="cmp-muted">Needed for the Gujarati explainer posts.</small>
          </div>
        </div>
        <div className="cmp-grid">
          <div className="field"><label>RHP date</label><input type="date" className="input" value={content.rhpDate ?? ''} disabled={dis} onChange={(e) => setContent((x) => ({ ...x, rhpDate: e.target.value }))} /></div>
          <div className="field"><label>Price band announced on</label><input type="date" className="input" value={content.priceBandDate ?? ''} disabled={dis} onChange={(e) => setContent((x) => ({ ...x, priceBandDate: e.target.value }))} /></div>
          <div className="field">
            <label>DRHP / SEBI event</label>
            <select className="input" value={content.filingEvent ?? ''} disabled={dis} onChange={(e) => setContent((x) => ({ ...x, filingEvent: (e.target.value || undefined) as any }))}>
              <option value="">None</option>
              <option value="drhp">DRHP filed with SEBI</option>
              <option value="sebi_observations">SEBI observations received</option>
              <option value="exchange_approval">Exchange in-principle approval (SME)</option>
            </select>
          </div>
          <div className="field"><label>Event date</label><input type="date" className="input" value={content.filingDate ?? ''} disabled={dis} onChange={(e) => setContent((x) => ({ ...x, filingDate: e.target.value }))} /></div>
        </div>
        <div className="cmp-grid">
          <div className="field"><label>Hashtags for this IPO</label><input className="input" value={content.hashtags ?? ''} disabled={dis} maxLength={300} placeholder="#Atomberg #AtombergIPO" onChange={(e) => setContent((x) => ({ ...x, hashtags: e.target.value }))} /></div>
          <div className="field"><label>Brand link</label><input className="input" value={content.brandLink ?? ''} disabled={dis} maxLength={300} placeholder={`https://investoyard.com/ipos/${d.facts.slug || d.ipo.symbol}/ (default)`} onChange={(e) => setContent((x) => ({ ...x, brandLink: e.target.value }))} /></div>
        </div>
      </section>

      {problems.length > 0 && <div className="banner bad"><span>Not saved: {problems.join(' ')}</span></div>}
      {canEdit && (
        <div className="cmp-actions">
          <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : c ? 'Save and rebuild the calendar' : 'Set up the campaign'}</button>
        </div>
      )}
    </div></div>
  );
}

function ImagesBar({ d, canEdit, push, reload }: { d: CampaignDetail; canEdit: boolean; push: (t: string, tone?: 'ok' | 'err') => void; reload: () => void }) {
  const groups = useMemo(() => imageGroups(d.posts, d.ipo.logoUrl), [d.posts, d.ipo.logoUrl]);
  const todo = groups.filter((g) => g.need && !g.uploaded);
  const [progress, setProgress] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const draw = useCallback(async () => {
    if (!d.campaign || !todo.length) return;
    let done = 0;
    try {
      for (const g of todo) {
        setProgress(`Drawing images ${done + 1} of ${todo.length}…`);
        const blob = await drawCreative(g.spec);
        await api.uploadCampaignImage({ campaignId: d.campaign.id, postIds: g.posts.map((p) => p.id), file: blob, filename: 'post.jpg', source: 'generated', spec: g.specKey });
        done++;
      }
      push(`${done} image${done === 1 ? '' : 's'} drawn.`, 'ok');
    } catch (e: any) { push(`Images stopped after ${done}: ${e.message}`, 'err'); }
    finally { setProgress(null); reload(); }
  }, [d.campaign, todo, push, reload]);
  // Draw automatically once when someone who can prepare posts opens the page.
  useEffect(() => {
    if (canEdit && !auto && todo.length && d.campaign?.enabled) { setAuto(true); void draw(); }
  }, [canEdit, auto, todo.length, d.campaign?.enabled, draw]);
  if (!groups.length) return null;
  const uploaded = groups.filter((g) => g.uploaded).length;
  return (
    <div className="card-pad cmp-imgbar">
      <span><b>Images</b> · {groups.length - todo.length} of {groups.length} drawn{uploaded ? ` · ${uploaded} replaced by an upload` : ''}</span>
      {progress ? <span className="cmp-muted">{progress}</span>
        : todo.length > 0 && canEdit && <button className="btn btn-secondary btn-sm" onClick={draw}>Draw {todo.length} now</button>}
    </div>
  );
}

function Calendar({ d, canEdit, canApprove, meId, push, reload }: { d: CampaignDetail; canEdit: boolean; canApprove: boolean; meId: string; push: (t: string, tone?: 'ok' | 'err') => void; reload: () => void }) {
  const [showCancelled, setShowCancelled] = useState(false);
  const [open, setOpen] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const posts = d.posts.filter((p) => showCancelled || p.status !== 'cancelled');
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of d.posts) m[p.status] = (m[p.status] ?? 0) + 1;
    return m;
  }, [d.posts]);
  // day -> slot -> posts
  const days = useMemo(() => {
    const out = new Map<string, Map<string, CampaignPostRow[]>>();
    for (const p of posts) {
      const day = istDay(p.dueAt);
      const slots = out.get(day) ?? new Map<string, CampaignPostRow[]>();
      const k = `${p.slotKey}|${p.mode}`;
      slots.set(k, [...(slots.get(k) ?? []), p]);
      out.set(day, slots);
    }
    return out;
  }, [posts]);
  const rebuild = async () => {
    if (!d.campaign) return;
    setBusy(true);
    try { const r = await api.rebuildCampaign(d.campaign.id); push(`Rebuilt: ${r.created} new, ${r.updated} changed, ${r.cancelled} cancelled.`, 'ok'); reload(); }
    catch (e: any) { push(e.message, 'err'); }
    finally { setBusy(false); }
  };

  return (
    <>
      {d.skipped.length > 0 && (
        <div className="banner warn"><span>Not scheduled: {d.skipped.map((s) => `${s.label} — ${s.reason}`).join(' · ')}</span></div>
      )}
      {d.stale && <div className="banner info"><span>The IPO, the plan or a template changed since the last build; the calendar will update within 5 minutes, or rebuild now.</span></div>}
      <div className="card">
        <div className="card-head">
          <h3>Calendar</h3><span className="count-badge">{d.posts.filter((p) => p.status !== 'cancelled').length} posts</span>
          <span className="cmp-head-right">
            <label className="cmp-row cmp-small"><input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Show cancelled</label>
            {canEdit && <button className="btn btn-secondary btn-sm" onClick={rebuild} disabled={busy}>{busy ? 'Rebuilding…' : 'Rebuild now'}</button>}
          </span>
        </div>
        <div className="card-pad cmp-legend">
          {Object.entries(counts).map(([s, n]) => <span key={s}>{chip(s)} {n}</span>)}
        </div>
        <ImagesBar d={d} canEdit={canEdit} push={push} reload={reload} />
        {!d.campaign?.enabled && <div className="card-pad"><div className="banner info"><span>The campaign is off, so it has no posts. Switch it on and save.</span></div></div>}
        <div style={{ overflowX: 'auto' }}>
          <table className="table cmp-cal">
            <thead><tr><th>Time</th><th>Post</th><th>Platforms</th><th>Status</th><th /></tr></thead>
            <tbody>
              {[...days.entries()].map(([day, slots]) => (
                <Fragment key={day}>
                  <tr className="cmp-dayrow"><td colSpan={5}>{dayHead(day)}</td></tr>
                  {[...slots.values()].map((list) => {
                    const p0 = list[0];
                    const statuses = [...new Set(list.map((p) => p.status))];
                    return (
                      <tr key={`${p0.slotKey}|${p0.mode}`}>
                        <td className="cmp-nw">{istTime(p0.dueAt)}</td>
                        <td><b>{p0.data?.label ?? p0.stageKey}</b>{p0.kind === 'live' && <span className="cmp-live">live</span>}{p0.mode === 'ghost' && <span className="cmp-ghost">ghost</span>}</td>
                        <td className="cmp-muted cmp-small">{list.map((p) => `${platLabel(p.platform)}${p.lang === 'gu' ? ' (GU)' : ''}`).join(', ')}</td>
                        <td>{statuses.map((s) => <Fragment key={s}>{chip(s)} </Fragment>)}</td>
                        <td><button className="btn btn-ghost btn-sm" onClick={() => setOpen(list.map((p) => p.id))}>Preview</button></td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {open && <PreviewModal posts={d.posts.filter((p) => open.includes(p.id))} d={d} canEdit={canEdit} canApprove={canApprove} meId={meId} onClose={() => setOpen(null)} push={push} reload={reload} />}
    </>
  );
}

function PreviewModal({ posts, d, canEdit, canApprove, meId, onClose, push, reload }: {
  posts: CampaignPostRow[]; d: CampaignDetail; canEdit: boolean; canApprove: boolean; meId: string; onClose: () => void; push: (t: string, tone?: 'ok' | 'err') => void; reload: () => void;
}) {
  const p0 = posts[0];
  const [busy, setBusy] = useState<string | null>(null);
  if (!p0) return null;
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); push('Copied.', 'ok'); } catch { push('Could not copy.', 'err'); } };
  // posts sharing one image: same language and size
  const imgs = new Map<string, CampaignPostRow[]>();
  for (const p of posts) {
    const size = creativeSize(p.platform);
    if (!size) continue;
    const k = `${p.lang}|${size}`;
    imgs.set(k, [...(imgs.get(k) ?? []), p]);
  }
  const upload = async (list: CampaignPostRow[], file: File | undefined) => {
    if (!file || !d.campaign) return;
    if (!/\.(png|jpe?g|webp)$/i.test(file.name)) { push('Use a PNG, JPG or WEBP image.', 'err'); return; }
    setBusy(list[0].id);
    try { await api.uploadCampaignImage({ campaignId: d.campaign.id, postIds: list.map((p) => p.id), file, filename: file.name, source: 'uploaded' }); push('Image replaced. A second person approves posts with an uploaded image.', 'ok'); reload(); }
    catch (e: any) { push(e.message, 'err'); }
    finally { setBusy(null); }
  };
  const revert = async (list: CampaignPostRow[]) => {
    if (!d.campaign) return;
    setBusy(list[0].id);
    try { await api.revertCampaignImage(d.campaign.id, list.map((p) => p.id)); push('Back to the drawn image.', 'ok'); reload(); }
    catch (e: any) { push(e.message, 'err'); }
    finally { setBusy(null); }
  };
  return (
    <Modal title={p0.data?.label ?? p0.stageKey} sub={`${new Date(p0.dueAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST · ${p0.mode === 'ghost' ? 'Ghost' : 'Brand'}`} onClose={onClose} width={900}>
      {imgs.size > 0 && (
        <div className="cmp-imgs">
          {[...imgs.entries()].map(([k, list]) => {
            const [lang, size] = k.split('|');
            const img = list.find((p) => p.imageUrl);
            const uploaded = list.some((p) => p.imageSource === 'uploaded');
            return (
              <figure key={k} className={`cmp-img ${size}`}>
                {img?.imageUrl
                  ? <img src={img.imageUrl} alt={`Image for ${list.map((p) => platLabel(p.platform)).join(', ')}`} />
                  : <div className="cmp-img-none">{p0.kind === 'live' ? 'Drawn when the live figures are in' : 'Not drawn yet'}</div>}
                <figcaption>
                  <span>{size === 'square' ? 'Square' : 'Wide'} · {CAMPAIGN_LANG_LABEL[lang as 'en' | 'gu'] ?? lang} · {list.map((p) => platLabel(p.platform)).join(', ')}{uploaded && <b> · uploaded</b>}</span>
                  {canEdit && (
                    <span className="cmp-img-act">
                      {img?.imageUrl && <a className="btn btn-ghost btn-sm" href={img.imageUrl} download target="_blank" rel="noreferrer">Download</a>}
                      <label className="btn btn-ghost btn-sm">
                        {busy === list[0].id ? 'Uploading…' : 'Upload replacement'}
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => upload(list, e.target.files?.[0])} />
                      </label>
                      {uploaded && <button className="btn btn-ghost btn-sm" onClick={() => revert(list)} disabled={!!busy}>Use the drawn image</button>}
                    </span>
                  )}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
      {posts.map((p) => <PostText key={p.id} p={p} canEdit={canEdit} canApprove={canApprove} meId={meId} push={push} reload={reload} copy={copy} />)}
    </Modal>
  );
}

const FINISHED = new Set(['past', 'cancelled', 'posted', 'exported']);
const stamp = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

/** One post's text, its check results, and edit / approve / reject. */
function PostText({ p, canEdit, canApprove, meId, push, reload, copy }: {
  p: CampaignPostRow; canEdit: boolean; canApprove: boolean; meId: string;
  push: (t: string, tone?: 'ok' | 'err') => void; reload: () => void; copy: (t: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(p.text);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const c = p.checks ?? {};
  const results = (c.results ?? { errors: [], warnings: [] }) as { errors: string[]; warnings: string[] };
  const finished = FINISHED.has(p.status);
  const mine = campaignPreparerIds(p).includes(meId);
  const decidable = ['needs_approval', 'rejected'].includes(p.status);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); push(ok, 'ok'); setEditing(false); setRejecting(false); setNote(''); reload(); }
    catch (e: any) { push(e.message, 'err'); }
    finally { setBusy(false); }
  };
  return (
    <div className="cmp-text">
      <div className="cmp-text-head cmp-row cmp-between">
        <span><b>{platLabel(p.platform)}</b> · {CAMPAIGN_LANG_LABEL[p.lang as 'en' | 'gu'] ?? p.lang} {chip(p.status)}
          {p.edited && <span className="cmp-muted"> · edited{c.editedBy ? ` by ${c.editedBy}` : ''}</span>}
          {p.imageSource === 'uploaded' && <span className="cmp-muted"> · image uploaded{c.imageUploadedBy ? ` by ${c.imageUploadedBy}` : ''}</span>}
        </span>
        <span className="cmp-row">
          {p.text && !editing && <button className="btn btn-ghost btn-sm" onClick={() => copy(p.text)}>Copy</button>}
          {canEdit && !finished && p.templateId && !editing && <button className="btn btn-ghost btn-sm" onClick={() => { setDraft(p.text); setEditing(true); }}>Edit</button>}
          {canEdit && !finished && p.edited && !editing && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api.undoCampaignPostEdit(p.id), 'Back to the template text.')}>Undo edit</button>}
        </span>
      </div>
      {editing ? (
        <>
          <textarea className="input cmp-edit" value={draft} rows={Math.min(18, Math.max(6, draft.split('\n').length + 1))} onChange={(e) => setDraft(e.target.value)} />
          <div className="cmp-row cmp-small cmp-muted">Keep the risk line{p.mode === 'brand' && p.platform !== 'x' ? ' and the disclaimer' : ''}. After saving, someone else approves the post.</div>
          <div className="cmp-row" style={{ marginTop: 8 }}>
            <button className="btn btn-primary btn-sm" disabled={busy || !draft.trim()} onClick={() => act(() => api.editCampaignPost(p.id, draft), 'Saved. The post now needs approval.')}>{busy ? 'Saving…' : 'Save'}</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </>
      ) : p.text ? <pre>{p.text}</pre> : <p className="cmp-muted">No approved or draft template for this post yet.</p>}
      {(p.data?.missing ?? []).length > 0 && (
        <div className="cmp-holders">
          <span className="cmp-muted cmp-small">Still to fill:</span>
          {(p.data?.missing ?? []).map((m) => <code key={m}>{m}</code>)}
        </div>
      )}
      {!finished && results.errors.length > 0 && <div className="banner bad"><span>Fails a check: {results.errors.join(' ')}</span></div>}
      {!finished && results.warnings.length > 0 && <div className="banner warn"><span>Worth a look: {results.warnings.join(' ')}</span></div>}
      {p.status === 'approved' && c.approval && <div className="cmp-small cmp-muted">Approved by {c.approval.byName ?? 'someone'} · {stamp(c.approval.at)}{c.approval.note ? ` · ${c.approval.note}` : ''}</div>}
      {p.status === 'rejected' && c.rejection && <div className="banner bad"><span>Rejected by {c.rejection.byName ?? 'someone'} · {stamp(c.rejection.at)}: {c.rejection.note}</span></div>}
      {decidable && canApprove && !editing && (
        mine ? <div className="cmp-small cmp-muted">You made this change, so someone else approves it.</div> : rejecting ? (
          <div className="cmp-decide">
            <textarea className="input" rows={2} placeholder="Why is it rejected? The person who prepared it sees this." value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="cmp-row">
              <button className="btn btn-danger btn-sm" disabled={busy || !note.trim()} onClick={() => act(() => api.rejectCampaignPosts([p.id], note.trim()), 'Rejected.')}>Reject</button>
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRejecting(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="cmp-row">
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.approveCampaignPosts([p.id]), 'Approved.')}>Approve</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRejecting(true)}>Reject…</button>
          </div>
        )
      )}
    </div>
  );
}
