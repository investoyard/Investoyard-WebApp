'use client';
/**
 * Admin → IPO Management → IPO Pipeline (2026-12-07).
 *
 * Every company the fetcher has read — Mainboard from SEBI's DRHP/RHP lists and
 * its weekly processing-status report, SME from NSE Emerge's offer documents: where each one stands, its SEBI documents and its
 * history. The operator links a record to a catalogue IPO once it is entered,
 * hides a junk entry, and clears the review queue — names the fetcher was not
 * sure about. Status itself comes from SEBI / NSE and is not edited here.
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { useOperator } from '@/lib/operator-context';
import { operatorCan } from '@/lib/operator';
import { NoAccess } from '@/components/AdminUI';
import { PageHead } from '@/components/ui/Form';
import { Loader } from '@/components/ui/Loader';
import { Modal } from '@/components/ui/Modal';
import { Pager } from '@/components/ui/Pagination';
import { useToast } from '@/components/ui/Toast';
import * as api from '@/lib/tenants-admin';
import { DOC_LABEL, PIPELINE_STATUS, pipelineDate, pipelineStatus, type PipelineStatus } from '@/lib/pipeline';

const RUN_LABEL: Record<string, string> = { 'drhp-list': 'DRHP list', 'rhp-list': 'RHP list', status: 'Status report', backfill: 'History load', 'sme-list': 'NSE SME list', yearly: 'SEBI yearly files', 'yearly-file': 'SEBI yearly file', details: 'DRHP reading' };
/** The run kinds that make up "fetch health": the latest of each must have succeeded. */
const HEALTH_KINDS: [string, string[]][] = [['SEBI lists', ['drhp-list', 'rhp-list', 'backfill']], ['SEBI status report', ['status']], ['NSE SME list', ['sme-list']], ['SEBI yearly files', ['yearly']]];
const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export default function IpoPipelineAdmin() {
  const me = useOperator();
  const toast = useToast();
  const canManage = operatorCan(me, 'ipos.manage');
  const [data, setData] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [board, setBoard] = useState('');
  const [q, setQ] = useState('');
  const [review, setReview] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  /* '' = the server's default, the current year */
  const [year, setYear] = useState('');
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(50);
  const [showLog, setShowLog] = useState(false);

  const load = useCallback(async () => {
    try {
      setErr(null);
      setData(await api.fetchPipelineAdmin({
        ...(status ? { status } : {}), ...(board ? { board } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(review ? { review: '1' } : {}),
        ...(year ? { year } : {}), page: String(page), per: String(per),
      }));
    } catch (e: any) { setErr(e.message); }
  }, [status, board, q, review, year, page, per]);

  // A new filter starts again at page 1.
  useEffect(() => { setPage(1); }, [status, board, q, review, year, per]);

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const run = async (kind: 'lists' | 'status' | 'backfill' | 'sme' | 'yearly') => {
    try {
      const r = await api.runPipeline(kind);
      toast.push(r.started ? 'Fetch started — it runs in the background. Refresh in a minute.' : (r.reason ?? 'Not started.'), r.started ? 'ok' : 'err');
    } catch (e: any) { toast.push(e.message, 'err'); }
  };

  if (!operatorCan(me, 'ipos.view')) return <NoAccess />;

  const counts: Record<string, number> = data?.counts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const runs: any[] = data?.runs ?? [];
  const health = HEALTH_KINDS.map(([label, kinds]) => ({ label, run: runs.find((r) => kinds.includes(r.kind)) }));
  const failing = health.filter((h) => h.run && h.run.finishedAt && !h.run.ok);
  const lastFetch = runs.find((r) => r.finishedAt)?.finishedAt;

  return (
    <div>
      <PageHead
        title="IPO Pipeline"
        sub={`Companies in the draft-offer process. Mainboard: SEBI's DRHP/RHP lists every 3 hours and its weekly status report${data?.asOn ? ` (latest: as on ${pipelineDate(data.asOn)})` : ''}. SME: NSE Emerge's offer documents every 3 hours (BSE SME is not covered).`}
      />

      {err && <div className="banner bad" style={{ marginBottom: 12 }}><span>{err}</span></div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h3>Fetch health</h3>
            {!data ? null : failing.length
              ? <span className="st bad">{failing.length === 1 ? `${failing[0].label} failed` : `${failing.length} fetches failed`}</span>
              : <span className="st ok">All OK{lastFetch ? ` · last fetch ${when(lastFetch)}` : ''}</span>}
            <button className="btn btn-secondary btn-sm" onClick={() => setShowLog(true)} disabled={!data}>View log</button>
          </div>
          {canManage && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-secondary btn-sm" onClick={() => run('lists')} disabled={data?.busy}>Fetch lists now</button>
              <button className="btn btn-secondary btn-sm" onClick={() => run('status')} disabled={data?.busy}>Check status report</button>
              <button className="btn btn-secondary btn-sm" onClick={() => run('sme')} disabled={data?.busy}>Fetch NSE SME now</button>
              <button className="btn btn-secondary btn-sm" onClick={() => run('yearly')} disabled={data?.busy} title="SEBI's yearly outcome files: approval dates and lead managers for past years">Read SEBI yearly files</button>
            </div>
          )}
        </div>
      </div>

      {showLog && <FetchLog onClose={() => setShowLog(false)} />}

      {canManage && <BulkAttach onDone={load} />}

      <div className="filter-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="field" style={{ minWidth: 140 }}>
          <label title="The year of a company's latest activity: DRHP, approval, RHP or a status update">Year</label>
          <select className="input" value={year || data?.year || ''} onChange={(e) => setYear(e.target.value)}>
            {(data?.years ?? []).map((y: any) => (
              <option key={y.year} value={y.year}>{y.year === 'none' ? 'No date' : y.year} ({y.count})</option>
            ))}
            <option value="all">All years</option>
          </select>
        </div>
        <div className="field" style={{ minWidth: 220 }}>
          <label>Status</label>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All ({total})</option>
            {(Object.keys(PIPELINE_STATUS) as PipelineStatus[]).map((s) => (
              <option key={s} value={s}>{PIPELINE_STATUS[s].label} ({counts[s] ?? 0})</option>
            ))}
            <option value="opened">Opened ({counts.opened ?? 0})</option>
          </select>
        </div>
        <div className="field" style={{ minWidth: 150 }}>
          <label>Board</label>
          <select className="input" value={board} onChange={(e) => setBoard(e.target.value)}>
            <option value="">All boards</option>
            <option value="mainboard">Mainboard (SEBI)</option>
            <option value="sme">SME (NSE Emerge)</option>
          </select>
        </div>
        <div className="field" style={{ flex: 1, minWidth: 220, maxWidth: 380 }}>
          <label>Company</label>
          <input className="input" placeholder="Search a company" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label>&nbsp;</label>
          <button className={`btn btn-sm ${review ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setReview((v) => !v)}>
            Needs review ({data?.review ?? 0})
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3>Companies</h3><span className="count-badge">{data?.total ?? 0}</span></div>
        {!data ? <Loader /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>Company</th><th>Status</th><th>Since</th><th>DRHP</th><th>Approved</th><th>RHP</th><th>Lead manager</th><th>Catalogue</th></tr></thead>
              <tbody>
                {data.rows.map((r: any) => (
                  <PipelineRowView key={r.id} r={r} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} canManage={canManage} onSaved={load} />
                ))}
                {!data.rows.length && <tr><td colSpan={8} className="muted">No company matches.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && (
          <Pager
            page={data.page} pages={data.pages} per={data.per} total={data.total}
            from={(data.page - 1) * data.per + 1} to={Math.min(data.page * data.per, data.total)}
            onPage={(p) => { setPage(p); setOpen(null); }} onPer={(n) => setPer(n)}
          />
        )}
      </div>
    </div>
  );
}

function PipelineRowView({ r, open, onToggle, canManage, onSaved }: { r: any; open: boolean; onToggle: () => void; canManage: boolean; onSaved: () => void }) {
  const st = pipelineStatus(r.status, r.board);
  return (
    <>
      <tr onClick={onToggle} style={{ cursor: 'pointer' }} className={open ? 'is-open' : ''}>
        <td style={{ whiteSpace: 'normal', minWidth: 220 }}>
          <b>{r.company}</b>
          <span className={`ppl-board ${r.board === 'sme' ? 'is-sme' : ''}`} style={{ marginLeft: 6 }}>{r.board === 'sme' ? 'SME' : 'Mainboard'}</span>
          {r.preFiling && <span className="st brand" style={{ marginLeft: 6 }}>Pre-filing</span>}
          {r.reviewReason && <span className="st warn" style={{ marginLeft: 6 }}>Review</span>}
          {r.hidden && <span className="st mut" style={{ marginLeft: 6 }}>Hidden</span>}
          {r.board !== 'sme' && !r.inLatestReport && ['under_review', 'query_raised', 'exchange_approval_awaited', 'other_regulator_awaited', 'on_hold'].includes(r.status)
            && <span className="st mut" style={{ marginLeft: 6 }} title="Not in SEBI's latest status report">Not in latest report</span>}
        </td>
        <td>{r.opened
          ? <span className="ppl-chip t-ok" title={`The issue opened on ${pipelineDate(r.ipoOpenDate)}. SEBI's last status: ${st.label}.`}>Opened {pipelineDate(r.ipoOpenDate)}</span>
          : <span className={`ppl-chip t-${st.tone}`}>{st.label}</span>}</td>
        <td>{pipelineDate(r.statusOn)}</td>
        <td>{pipelineDate(r.drhpFiledOn)}</td>
        <td>{r.approvedOn
          ? pipelineDate(r.approvedOn)
          : r.status === 'rhp_filed'
          ? <span className="muted" title="An RHP is filed only after approval. The approval date is not on record yet — SEBI publishes past approvals in its yearly file.">Yes · date n/a</span>
          : '—'}</td>
        <td>{pipelineDate(r.rhpFiledOn)}</td>
        <td style={{ whiteSpace: 'normal', maxWidth: 220, fontSize: 12.5 }}>{r.leadManager ?? '—'}</td>
        <td>{r.ipoSymbol ? <a href={`/admin/catalog/view?symbol=${r.ipoSymbol}`} onClick={(e) => e.stopPropagation()}>{r.ipoSymbol}</a> : <span className="muted">—</span>}</td>
      </tr>
      {open && (
        <tr><td colSpan={8} style={{ background: 'var(--bg-2)' }}><PipelineDetail id={r.id} canManage={canManage} onSaved={onSaved} /></td></tr>
      )}
    </>
  );
}

function PipelineDetail({ id, canManage, onSaved }: { id: string; canManage: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<any | null>(null);
  const [symbol, setSymbol] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.fetchPipelineDetail(id).then((x) => { setD(x); setSymbol(x.ipoSymbol ?? ''); setNote(x.note ?? ''); }).catch((e) => toast.push(e.message, 'err'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const save = async (patch: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      const x = await api.updatePipeline({ id, ...patch } as any);
      setD(x); setSymbol(x.ipoSymbol ?? ''); setNote(x.note ?? '');
      toast.push(done, 'ok');
      onSaved();
    } catch (e: any) { toast.push(e.message, 'err'); } finally { setBusy(false); }
  };

  if (!d) return <Loader />;
  return (
    <div style={{ display: 'grid', gap: 14, padding: '8px 4px', whiteSpace: 'normal' }}>
      {d.reviewReason && <div className="banner warn"><span>{d.reviewReason}</span></div>}
      <DrhpPanel d={d} canManage={canManage} onChanged={(x) => { setD(x); onSaved(); }} />
      {canManage && !d.ipoSymbol && d.catalogueDraft && (
        <AddToCatalogue d={d} onAdded={(x) => { setD(x); setSymbol(x.ipoSymbol ?? ''); onSaved(); }} />
      )}
      {canManage && d.ipoSymbol && d.fillPlan && d.fillPlan.rows.length > 0 && (
        <FillFromRhp d={d} onFilled={(x) => { setD(x); onSaved(); }} />
      )}
      {canManage && d.ipoSymbol && (d.attachPlan?.length ?? 0) > 0 && (
        <AttachDocs plan={d.attachPlan} symbol={d.ipoSymbol} onAttach={async (types) => {
          setBusy(true);
          try {
            const r = await api.attachPipelineDocs(id, types);
            setD(r.detail);
            toast.push(`Attached ${r.attached.join(', ')} to ${d.ipoSymbol}. It shows on the public IPO page after the next site rebuild (tonight).`, 'ok');
            onSaved();
          } catch (e: any) { toast.push(e.message, 'err'); } finally { setBusy(false); }
        }} busy={busy} />
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
        <div>
          <h4 style={{ margin: '0 0 6px' }}>{d.board === 'sme' ? 'NSE documents' : 'SEBI documents'}</h4>
          {d.documents.length ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {d.documents.map((doc: any) => (
                <li key={doc.id}>
                  {pipelineDate(doc.filedOn)} · {DOC_LABEL[doc.kind] ?? doc.kind} ·{' '}
                  <a href={doc.pdfUrl || doc.pageUrl} target="_blank" rel="noopener noreferrer">{doc.pdfUrl ? 'Open' : 'SEBI page'} ↗</a>
                  {doc.abridgedUrl && <> · <a href={doc.abridgedUrl} target="_blank" rel="noopener noreferrer">Abridged ↗</a></>}
                </li>
              ))}
            </ul>
          ) : <p className="muted" style={{ margin: 0, fontSize: 13 }}>{d.preFiling ? 'Pre-filed confidentially — no public DRHP yet.' : 'No filing read yet.'}</p>}
          <p className="muted" style={{ fontSize: 12.5, margin: '8px 0 0' }}>
            {[d.issueType, d.receivedOn ? `received by SEBI ${pipelineDate(d.receivedOn)}` : null, d.lastCommunicationOn ? `last SEBI communication ${pipelineDate(d.lastCommunicationOn)}` : null].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div>
          <h4 style={{ margin: '0 0 6px' }}>History</h4>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {d.events.map((e: any) => (
              <li key={e.id}>{pipelineDate(e.on)} · {pipelineStatus(e.status, d.board).label} <span className="muted">({e.source === 'sebi-status' ? `status report as on ${pipelineDate(e.reportAsOn)}` : e.source === 'sebi-list' ? 'SEBI filing list' : e.source === 'nse-sme' ? 'NSE Emerge offer documents' : 'admin'})</span></li>
            ))}
          </ul>
        </div>
      </div>
      {canManage && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="field" style={{ margin: 0 }}>
            <label>Catalogue IPO symbol</label>
            <input className="input" style={{ width: 180 }} value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="e.g. ATOMBERG" />
          </div>
          <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => save({ ipoSymbol: symbol.trim() || null }, symbol.trim() ? 'Linked to the catalogue IPO.' : 'Link removed.')}>
            {symbol.trim() ? 'Link' : 'Unlink'}
          </button>
          <div className="field" style={{ margin: 0, flex: 1, minWidth: 220 }}>
            <label>Note (admin only)</label>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => save({ note: note.trim() || null }, 'Note saved.')}>Save note</button>
          <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => save({ hidden: !d.hidden }, d.hidden ? 'Shown on the public page again.' : 'Hidden from the public page.')}>
            {d.hidden ? 'Show on public page' : 'Hide from public page'}
          </button>
          {d.reviewReason && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => save({ clearReview: true }, 'Review cleared.')}>Mark reviewed</button>}
        </div>
      )}
    </div>
  );
}

const LOGO_SOURCE: Record<string, string> = {
  upload: 'Uploaded',
  auto: 'Found on the company’s website',
  removed: 'Removed — the automatic search will not replace it',
  notfound: 'None found on the company’s website',
};

/**
 * What the company's newest offer document states (2026-12-09) — size, BRLMs,
 * registrar, website, promoters — read from its cover pages by Claude, with
 * "Re-read"; and the logo: uploaded, found on the website, or initials.
 */
function DrhpPanel({ d, canManage, onChanged }: { d: any; canManage: boolean; onChanged: (detail: any) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const x = d.details as any;
  const logo = d.logoUrl ?? (d.logoSource === 'removed' ? null : d.linkedLogoUrl);
  const act = async (key: string, fn: () => Promise<any>, done: string) => {
    setBusy(key);
    try { onChanged(await fn()); toast.push(done, 'ok'); } catch (e: any) { toast.push(e.message, 'err'); } finally { setBusy(null); }
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    await act('upload', async () => api.setPipelineLogo(d.id, 'upload', await api.uploadImage(file)), 'Logo uploaded.');
  };
  const rows: [string, string | null][] = x ? [
    ['Issue size', d.sizeText ?? null],
    ['BRLMs', x.brlms?.length ? x.brlms.join(', ') : null],
    ['Registrar', x.registrar ?? null],
    ['Website', x.website ?? null],
    ['Promoters', x.promoters?.length ? x.promoters.join(', ') : null],
    ['Exchanges', x.exchanges?.length ? x.exchanges.join(', ') : null],
    ['Face value', x.faceValue ? `₹${x.faceValue}` : null],
    ['Mechanism', x.mechanism ?? null],
  ] : [];
  return (
    <div className="panel" style={{ padding: 14, display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
      <div style={{ display: 'grid', gap: 6, justifyItems: 'center', width: 132 }}>
        <div style={{ width: 120, height: 72, border: '1px solid var(--border)', borderRadius: 10, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: 6 }}>
          {logo
            ? <img src={logo} alt={`${d.company} logo`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            : <span className="muted" style={{ fontSize: 12 }}>No logo</span>}
        </div>
        <span className="muted" style={{ fontSize: 11.5, textAlign: 'center' }}>
          {d.logoUrl ? LOGO_SOURCE[d.logoSource] ?? '' : d.logoSource !== 'removed' && d.linkedLogoUrl ? 'From the catalogue IPO' : LOGO_SOURCE[d.logoSource] ?? 'Initials are shown'}
        </span>
        {canManage && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
              {busy === 'upload' ? 'Uploading…' : 'Upload'}
              <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg" hidden onChange={(e) => upload(e.target.files?.[0])} />
            </label>
            {d.logoUrl && <button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => act('remove', () => api.setPipelineLogo(d.id, 'remove'), 'Logo removed.')}>Remove</button>}
            {x?.website && d.logoSource !== 'upload' && (
              <button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => act('auto', () => api.setPipelineLogo(d.id, 'auto'), 'Logo found on the company’s website.')}>
                {busy === 'auto' ? 'Searching…' : 'Find on website'}
              </button>
            )}
          </div>
        )}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>From the offer document</h4>
          {x?.doc && <span className="muted" style={{ fontSize: 12.5 }}>{DOC_LABEL[x.doc.kind] ?? x.doc.kind} filed {pipelineDate(x.doc.filedOn)} · read {when(x.readAt)}</span>}
          {canManage && (
            <button className="btn btn-secondary btn-sm" style={{ marginLeft: 'auto' }} disabled={!!busy || !d.aiReady}
              title={d.aiReady ? 'Download the newest DRHP / RHP and read its cover pages again' : 'Needs a Claude AI key in Provider Keys'}
              onClick={() => act('read', () => api.readPipelineDetails(d.id), 'Offer document read.')}>
              {busy === 'read' ? 'Reading… (up to a minute)' : x ? 'Re-read' : 'Read now'}
            </button>
          )}
        </div>
        {d.detailsError && <div className="banner warn" style={{ marginBottom: 8 }}><span>Last read failed: {d.detailsError}</span></div>}
        {x ? (
          <dl style={{ display: 'grid', gridTemplateColumns: '120px minmax(0, 1fr)', gap: '4px 12px', margin: 0, fontSize: 13 }}>
            {rows.filter(([, v]) => v).map(([k, v]) => (
              <Fragment key={k}><dt className="muted">{k}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{k === 'Website' ? <a href={v!} target="_blank" rel="noopener noreferrer">{v}</a> : v}</dd></Fragment>
            ))}
          </dl>
        ) : (
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Not read yet. Recent filings (last 12 months) of companies not in the IPO catalogue are read automatically, a few every half hour{d.aiReady ? '' : ' — once a Claude AI key is saved in Provider Keys'}.
          </p>
        )}
        {x && <p className="muted" style={{ margin: '8px 0 0', fontSize: 12 }}>Read by Claude from the cover pages. A draft usually states share counts only — the rupee size comes with the price band.</p>}
      </div>
    </div>
  );
}

/**
 * "Add to IPO catalogue" (2026-12-09): creates the IPO HIDDEN, prefilled from
 * the offer document, and links it. It stays out of every public page until the
 * operator completes it and publishes it from the IPO catalogue.
 */
function AddToCatalogue({ d, onAdded }: { d: any; onAdded: (detail: any) => void }) {
  const toast = useToast();
  const dr = d.catalogueDraft;
  const [symbol, setSymbol] = useState(dr.symbol ?? '');
  const [name, setName] = useState(dr.name ?? d.company);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSymbol(dr.symbol ?? ''); setName(dr.name ?? d.company); }, [dr.symbol, dr.name, d.company]);
  const newLeads = (dr.leads as any[]).filter((l) => !l.master).map((l) => l.name);
  const add = async () => {
    setBusy(true);
    try {
      const r = await api.addPipelineToCatalogue(d.id, symbol.trim().toUpperCase(), name.trim());
      onAdded(r.detail);
      toast.push(`${r.symbol} added to the IPO catalogue (hidden). Complete it and publish it from the catalogue.`, 'ok');
      window.open(`/admin/catalog/edit?id=${encodeURIComponent(r.ipoId)}`, '_blank', 'noopener');
    } catch (e: any) { toast.push(e.message, 'err'); } finally { setBusy(false); }
  };
  const ok = /^[A-Z0-9]{2,12}$/.test(symbol.trim().toUpperCase()) && name.trim();
  return (
    <div className="panel" style={{ padding: 14, display: 'grid', gap: 10 }}>
      <h4 style={{ margin: 0 }}>Add to IPO catalogue</h4>
      <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
        Creates the IPO <b>hidden</b> — nothing appears on the site until you complete it (dates, price band, lot, reservation) and publish it. The pipeline record is linked to it.
        {!dr.fromDrhp && ' The offer document has not been read yet, so only the name and documents will be filled.'}
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="field" style={{ margin: 0 }}>
          <label>Symbol</label>
          <input className="input mono" style={{ width: 150 }} value={symbol} maxLength={12} onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
        </div>
        <div className="field" style={{ margin: 0, flex: 1, minWidth: 240 }}>
          <label>Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="btn btn-primary btn-sm" disabled={busy || !ok} onClick={add}>{busy ? 'Adding…' : 'Add to catalogue (hidden)'}</button>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: '120px minmax(0, 1fr)', gap: '4px 12px', margin: 0, fontSize: 13 }}>
        <dt className="muted">Board</dt><dd style={{ margin: 0 }}>{dr.board === 'sme' ? 'SME' : 'Mainboard'} · {(dr.exchanges ?? []).join(', ')}</dd>
        <dt className="muted">Issue size</dt><dd style={{ margin: 0 }}>{dr.sizeText ?? '—'}{dr.sizeText && !dr.issueSizeCr ? <span className="muted"> (Fresh/OFS legs filled; the ₹ total comes with the price)</span> : null}</dd>
        <dt className="muted">Lead managers</dt>
        <dd style={{ margin: 0 }}>
          {(dr.leads as any[]).length ? (dr.leads as any[]).map((l, i) => (
            <span key={i} style={{ marginRight: 10 }}>{l.master ?? l.name}{!l.master && <span className="st warn" style={{ marginLeft: 4 }}>new to master</span>}</span>
          )) : '—'}
        </dd>
        <dt className="muted">Registrar</dt><dd style={{ margin: 0 }}>{dr.registrar ? (dr.registrar.master ?? dr.registrar.name) : '—'}{dr.registrar && !dr.registrar.master && <span className="st warn" style={{ marginLeft: 4 }}>not in master</span>}</dd>
        {(dr.openDate || dr.closeDate) && <><dt className="muted">Dates (RHP)</dt><dd style={{ margin: 0 }}>{[dr.anchorDate && `Anchor ${pipelineDate(dr.anchorDate)}`, dr.openDate && `Opens ${pipelineDate(dr.openDate)}`, dr.closeDate && `Closes ${pipelineDate(dr.closeDate)}`].filter(Boolean).join(' · ')}</dd></>}
        {dr.priceBand && <><dt className="muted">Price band</dt><dd style={{ margin: 0 }}>{dr.priceBand.min === dr.priceBand.max ? `₹${dr.priceBand.max}` : `₹${dr.priceBand.min} – ₹${dr.priceBand.max}`}</dd></>}
        {dr.lotSize && <><dt className="muted">Lot size</dt><dd style={{ margin: 0 }}>{dr.lotSize} shares</dd></>}
        <dt className="muted">Documents</dt><dd style={{ margin: 0 }}>{(dr.documents as any[]).length ? (dr.documents as any[]).map((x) => x.type).join(', ') : '—'}</dd>
        <dt className="muted">Logo</dt><dd style={{ margin: 0 }}>{dr.logoUrl ? 'Yes' : '—'}</dd>
      </dl>
      {newLeads.length > 0 && <p className="muted" style={{ margin: 0, fontSize: 12 }}>{newLeads.join(', ')} will be added to Masters → Lead Managers, so the IPO form can show them.</p>}
    </div>
  );
}

const FILL_CHIP: Record<string, [string, string]> = {
  fill: ['st ok', 'Will fill'],
  same: ['st mut', 'Same'],
  differs: ['st warn', 'Differs — not changed'],
};

/**
 * "Fill IPO from RHP" (Sir, 2026-12-11): what the read document states against
 * the linked IPO. Only fields the IPO has EMPTY are filled; a field that
 * differs is shown so someone can check it, and is never overwritten.
 */
function FillFromRhp({ d, onFilled }: { d: any; onFilled: (detail: any) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const rows: any[] = d.fillPlan.rows;
  const toFill = rows.filter((r) => r.state === 'fill');
  const differs = rows.filter((r) => r.state === 'differs');
  const from = d.fillPlan.docKind === 'rhp' ? 'RHP' : d.fillPlan.docKind === 'prospectus' ? 'prospectus' : d.fillPlan.docKind === 'udrhp' ? 'updated DRHP' : 'DRHP';
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.fillIpoFromPipeline(d.id);
      onFilled(r.detail);
      toast.push(`Filled ${r.filled.length} field${r.filled.length === 1 ? '' : 's'} on ${d.ipoSymbol}. Check them on the IPO form; the public page changes after the next site rebuild.`, 'ok');
    } catch (e: any) { toast.push(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="panel" style={{ padding: 14, display: 'grid', gap: 10 }}>
      <h4 style={{ margin: 0 }}>Fill {d.ipoSymbol} from the {from}</h4>
      <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
        What the {from}{d.fillPlan.docFiledOn ? ` of ${pipelineDate(d.fillPlan.docFiledOn)}` : ''} states, read by Claude from its cover pages. Only fields that are <b>empty</b> on the IPO are filled; nothing your team typed is overwritten.
        {differs.length > 0 && ` ${differs.length} field${differs.length === 1 ? ' differs' : 's differ'} from the IPO — check ${differs.length === 1 ? 'it' : 'them'} on the IPO form.`}
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table className="table" style={{ fontSize: 13 }}>
          <thead><tr><th>Field</th><th>On the IPO now</th><th>In the {from}</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td>{r.ipo || <span className="muted">empty</span>}</td>
                <td>{r.rhp}</td>
                <td><span className={FILL_CHIP[r.state][0]}>{FILL_CHIP[r.state][1]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <button className="btn btn-primary btn-sm" disabled={busy || !toFill.length} onClick={go}>
          {busy ? 'Filling…' : toFill.length ? `Fill ${toFill.length} empty field${toFill.length === 1 ? '' : 's'}` : 'Nothing to fill'}
        </button>
      </div>
    </div>
  );
}

const ATTACH_NOTE: Record<string, string> = {
  'has-link': 'Already attached',
  'has-type': 'IPO already has one — left alone (change it on the IPO form)',
};

/**
 * The pipeline's newest DRHP / RHP / prospectus, and what attaching them would
 * do to the linked catalogue IPO. Only the ones marked "new" can be ticked:
 * nothing the IPO already holds is replaced from here.
 */
function AttachDocs({ plan, symbol, onAttach, busy }: { plan: any[]; symbol: string; onAttach: (types: string[]) => void; busy: boolean }) {
  const fresh = plan.filter((p) => p.state === 'new').map((p) => p.type as string);
  const [picked, setPicked] = useState<string[]>(fresh);
  useEffect(() => { setPicked(plan.filter((p) => p.state === 'new').map((p) => p.type)); }, [plan]);
  const toggle = (t: string) => setPicked((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
  return (
    <div className="panel" style={{ padding: 14 }}>
      <h4 style={{ margin: '0 0 8px' }}>Attach documents to {symbol}</h4>
      <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
        {plan.map((p) => (
          <label key={p.type} style={{ display: 'flex', gap: 8, alignItems: 'center', opacity: p.state === 'new' ? 1 : 0.7 }}>
            <input type="checkbox" disabled={p.state !== 'new' || busy} checked={p.state === 'new' && picked.includes(p.type)} onChange={() => toggle(p.type)} />
            <b style={{ minWidth: 78 }}>{p.type}</b>
            <span className="muted">{pipelineDate(p.filedOn)}</span>
            <a href={p.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Open ↗</a>
            {p.state !== 'new' && <span className="st mut">{ATTACH_NOTE[p.state]}</span>}
          </label>
        ))}
      </div>
      {fresh.length > 0 ? (
        <button className="btn btn-primary btn-sm" style={{ marginTop: 10 }} disabled={busy || !picked.length} onClick={() => onAttach(picked)}>
          Attach {picked.length ? picked.join(', ') : 'nothing'} to {symbol}
        </button>
      ) : <p className="muted" style={{ fontSize: 12.5, margin: '8px 0 0' }}>Nothing new to attach — {symbol} already has these.</p>}
    </div>
  );
}

/**
 * Attach the newest DRHP / RHP / prospectus to EVERY linked catalogue IPO at
 * once. It shows the count first (a dry run on the server) and asks before
 * writing. Same rule as the single attach: nothing an IPO already holds is
 * replaced. Renders nothing when there is nothing to attach.
 */
function BulkAttach({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [plan, setPlan] = useState<{ ipos: number; documents: number; byType: Record<string, number> } | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => { api.attachAllPipelineDocs(true).then(setPlan).catch(() => setPlan(null)); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  if (!plan || !plan.documents) return null;
  const parts = Object.entries(plan.byType).map(([t, n]) => `${n} ${t}`).join(', ');
  const go = async () => {
    if (!window.confirm(`Attach ${plan.documents} documents (${parts}) to ${plan.ipos} catalogue IPOs?\n\nNothing an IPO already has is replaced. They show on the public IPO pages after the next site rebuild.`)) return;
    setBusy(true);
    try {
      const r = await api.attachAllPipelineDocs(false);
      toast.push(`Attached ${r.documents} documents to ${r.ipos} IPOs. They show on the public IPO pages after the next site rebuild (tonight).`, 'ok');
      refresh();
      onDone();
    } catch (e: any) { toast.push(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h3>Attach documents to catalogue IPOs</h3>
        <button className="btn btn-primary btn-sm" onClick={go} disabled={busy}>{busy ? 'Attaching…' : `Attach to all linked IPOs (${plan.ipos})`}</button>
      </div>
      <p className="muted" style={{ margin: '0 16px 14px', fontSize: 13 }}>
        {plan.ipos} linked IPOs are missing documents the pipeline holds: {parts}. Only what an IPO does not already have is added —
        an existing DRHP, RHP or prospectus is never replaced.
      </p>
    </div>
  );
}

/* ── Fetch log (2026-12-11) ───────────────────────────────────────────────
 * Paged from the server, Today by default. About 40 fetches run a day (document
 * reading every 30 minutes, the lists every 3 hours), so a single "latest 40"
 * list was a jumble of one day with nothing to narrow it. */

const LOG_DAYS: [string, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days']];
const LOG_KINDS: [string, string][] = [['', 'All fetches'], ['lists', 'SEBI DRHP / RHP lists'], ['status', 'SEBI status report'], ['sme', 'NSE SME list'], ['yearly', 'SEBI yearly files'], ['details', 'Reading offer documents']];
const timeOnly = (d: string) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const took = (a: string, b: string | null) => {
  if (!b) return '';
  const s = Math.max(0, Math.round((+new Date(b) - +new Date(a)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};
const runNote = (r: api.PipelineRunLog['rows'][number]) =>
  r.error ?? (Array.isArray(r.problems) ? (r.problems as string[]).join(' ') : '');

function FetchLog({ onClose }: { onClose: () => void }) {
  const [day, setDay] = useState('today');
  const [kind, setKind] = useState('');
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [log, setLog] = useState<api.PipelineRunLog | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [openNote, setOpenNote] = useState<string | null>(null);

  useEffect(() => { setPage(1); }, [day, kind, failed, per]);
  useEffect(() => {
    let live = true;
    setErr(null);
    api.fetchPipelineRuns({ day, ...(kind ? { kind } : {}), ...(failed ? { failed: '1' } : {}), page: String(page), per: String(per) })
      .then((r) => { if (live) setLog(r); })
      .catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [day, kind, failed, page, per]);

  const oneDay = !!log && log.from === log.to;
  const isPreset = LOG_DAYS.some(([k]) => k === day);
  const span = !log ? '' : oneDay ? (log.from === log.today ? 'Today' : pipelineDate(log.from)) : `${pipelineDate(log.from)} – ${pipelineDate(log.to)}`;
  const sm = log?.summary;

  return (
    <Modal title="Fetch log" sub="Every fetch from SEBI and NSE, newest first. Times are India time." width={980} onClose={onClose}>
      <div className="plog-bar">
        <div className="seg" role="group" aria-label="Day">
          {LOG_DAYS.map(([k, label]) => <button key={k} type="button" className={day === k ? 'on' : ''} onClick={() => setDay(k)}>{label}</button>)}
        </div>
        <input type="date" className="input plog-date" aria-label="Pick a day" value={isPreset ? '' : day} max={log?.today}
          onChange={(e) => setDay(e.target.value || 'today')} />
        <select className="input plog-kind" aria-label="Fetch type" value={kind} onChange={(e) => setKind(e.target.value)}>
          {LOG_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <label className="plog-check"><input type="checkbox" checked={failed} onChange={(e) => setFailed(e.target.checked)} /> Failed only</label>
      </div>

      {err && <div className="banner bad" style={{ marginBottom: 10 }}><span>{err}</span></div>}

      {sm && (
        <div className="plog-sum">
          <b>{span}</b>
          <span>{sm.runs} {sm.runs === 1 ? 'fetch' : 'fetches'}</span>
          {sm.failed > 0 ? <span className="st bad">{sm.failed} failed</span> : <span className="st ok">0 failed</span>}
          {sm.running > 0 && <span className="st mut">{sm.running} running</span>}
          <span>{sm.added} new {sm.added === 1 ? 'record' : 'records'}</span>
          <span>{sm.changed} changed</span>
        </div>
      )}

      {!log ? <Loader /> : (
        <>
          <div className="plog-wrap">
            <table className="table plog-tbl">
              <thead><tr><th>{oneDay ? 'Time' : 'When'}</th><th>Fetch</th><th>Result</th><th>Records</th><th>Note</th></tr></thead>
              <tbody>
                {log.rows.map((r) => {
                  const note = runNote(r);
                  const long = note.length > 110;
                  const sub = r.asOn ? (/^\d{4}-\d{4}$/.test(r.asOn) ? `FY ${r.asOn}` : `report as on ${pipelineDate(r.asOn)}`) : '';
                  const parts = [r.rows ? `${r.rows} read` : '', r.added ? `${r.added} new` : '', r.changed ? `${r.changed} changed` : ''].filter(Boolean);
                  return (
                    <tr key={r.id}>
                      <td className="plog-when">{oneDay ? timeOnly(r.startedAt) : when(r.startedAt)}{took(r.startedAt, r.finishedAt) && <small>took {took(r.startedAt, r.finishedAt)}</small>}</td>
                      <td><b className="plog-name">{RUN_LABEL[r.kind] ?? r.kind}</b>{sub && <small className="plog-sub">{sub}</small>}</td>
                      <td>{!r.finishedAt ? <span className="st mut">Running</span> : r.ok ? <span className="st ok">OK</span> : <span className="st bad">Failed</span>}</td>
                      <td className="plog-rec">{parts.length ? parts.join(' · ') : <span className="plog-none">nothing new</span>}</td>
                      <td className={`plog-note${r.ok ? '' : ' bad'}`}>
                        {!note ? <span className="muted">—</span> : long && openNote !== r.id
                          ? <>{note.slice(0, 110)}… <button type="button" className="plog-more" onClick={() => setOpenNote(r.id)}>more</button></>
                          : <>{note}{long && <> <button type="button" className="plog-more" onClick={() => setOpenNote(null)}>less</button></>}</>}
                      </td>
                    </tr>
                  );
                })}
                {!log.rows.length && (
                  <tr><td colSpan={5} className="muted" style={{ padding: '22px 14px', textAlign: 'center' }}>
                    {failed ? 'No failed fetch in this period.' : 'No fetch ran in this period.'}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          {log.total > 0 && (
            <Pager page={log.page} pages={log.pages} per={log.per} total={log.total}
              from={(log.page - 1) * log.per + 1} to={Math.min(log.page * log.per, log.total)}
              onPage={setPage} onPer={setPer} />
          )}
        </>
      )}
    </Modal>
  );
}
