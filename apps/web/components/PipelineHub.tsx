'use client';
import { useEffect, useMemo, useState } from 'react';
import { companyInitials, istToday, pipelineSizeText } from '@investoyard/shared-types';
import {
  DOC_LABEL, PIPELINE_BOARDS, PIPELINE_GROUPS, fetchPipeline, pipelineDate, pipelineGroupOf, pipelineOpened, pipelineStatus,
  type PipelineList, type PipelineRow,
} from '@/lib/pipeline';

/**
 * IPO Pipeline — every company in the draft-offer process, from DRHP filing to
 * RHP: mainboard drafts with SEBI (2026-12-07), SME drafts with NSE Emerge
 * (2026-12-08), each with the regulator's own documents linked.
 *
 * Baked at build time for search engines, then re-fetched in the browser. A
 * failed refresh keeps the baked list and says so; it never shows an empty page
 * as though nobody were in the pipeline.
 */

const PAGE = 60;

/** The company's logo, or its initials on a tinted plate. */
function CompanyMark({ r }: { r: PipelineRow }) {
  const [broken, setBroken] = useState(false);
  if (r.logoUrl && !broken) {
    return <span className="ppl-logo"><img src={r.logoUrl} alt="" loading="lazy" onError={() => setBroken(true)} /></span>;
  }
  return <span className="ppl-logo is-ini" aria-hidden="true">{companyInitials(r.company)}</span>;
}

/** The date that matters for a row's status, and what it is called. */
function keyDate(r: PipelineRow): { label: string; on: string | null } {
  if (r.status === 'rhp_filed') return { label: 'RHP filed', on: r.rhpFiledOn };
  if (r.status === 'approved') return { label: 'Approved', on: r.approvedOn };
  if (r.status === 'withdrawn') return { label: 'Withdrawn', on: r.withdrawnOn };
  if (r.status === 'returned') return { label: 'Returned', on: r.returnedOn };
  return { label: 'Last update', on: r.statusOn };
}

/** Newest activity first: the latest of every date a row carries. */
const activity = (r: PipelineRow) => [r.statusOn, r.drhpFiledOn, r.approvedOn, r.rhpFiledOn, r.withdrawnOn, r.returnedOn]
  .filter(Boolean).sort().pop() ?? '';

export function PipelineHub({ baked, builtOn }: { baked: PipelineList; builtOn: string }) {
  const [data, setData] = useState<PipelineList>(baked);
  const [stale, setStale] = useState(false);
  const [group, setGroup] = useState('all');
  const [board, setBoard] = useState('all');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    fetchPipeline().then((d) => { if (d?.rows) setData(d); }).catch(() => setStale(true));
  }, []);

  /* The FIRST render uses the build's own day, so it matches the static HTML
     exactly — reading the clock during render would differ from the export on
     any later day, and React then throws the whole server-rendered page away.
     The real day arrives in an effect. */
  const [today, setToday] = useState(builtOn);
  useEffect(() => { setToday(istToday()); }, []);
  const onBoard = useMemo(() => (board === 'all' ? data.rows : data.rows.filter((r) => r.board === board)), [data, board]);
  const groupCount = (key: string) => (key === 'all' ? onBoard.length : onBoard.filter((r) => pipelineGroupOf(r, today) === key).length);
  const boardCount = (key: string) => (key === 'all' ? data.rows.length : data.rows.filter((r) => r.board === key).length);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return onBoard
      .filter((r) => group === 'all' || pipelineGroupOf(r, today) === group)
      .filter((r) => !needle || r.company.toLowerCase().includes(needle) || (r.leadManager ?? '').toLowerCase().includes(needle))
      .sort((a, b) => (activity(b) > activity(a) ? 1 : activity(b) < activity(a) ? -1 : a.company.localeCompare(b.company)));
  }, [onBoard, group, q, today]);

  useEffect(() => { setShown(PAGE); }, [group, q, board]);

  return (
    <div className="gh ppl">
      <div className="gh-head">
        <div>
          <h1>IPO Pipeline</h1>
          <p className="muted" style={{ fontSize: 14, marginTop: 6, maxWidth: 680 }}>
            Companies that have filed their draft prospectus — Mainboard with SEBI, SME with NSE Emerge — and where
            each one stands, from DRHP filing to approval to RHP.
          </p>
        </div>
      </div>

      <div className="ppl-counts" aria-label="Pipeline at a glance">
        <div><b className="mono">{groupCount('review')}</b><span>in review</span></div>
        <div><b className="mono">{groupCount('approved')}</b><span>approved</span></div>
        <div><b className="mono">{groupCount('rhp')}</b><span>RHP filed</span></div>
        <div><b className="mono">{groupCount('filed')}</b><span>DRHP filed</span></div>
      </div>

      <div className="gh-filters ppl-filters">
        <div className="cal-seg ppl-seg ppl-boards" role="tablist" aria-label="Board">
          {PIPELINE_BOARDS.map((b) => (
            <button key={b.key} type="button" role="tab" aria-selected={board === b.key}
              className={`cal-seg-btn ${board === b.key ? 'on' : ''}`} onClick={() => setBoard(b.key)}>
              {b.label} <span className="ppl-n">{boardCount(b.key)}</span>
            </button>
          ))}
        </div>
        <div className="cal-seg ppl-seg" role="tablist" aria-label="Status">
          {PIPELINE_GROUPS.map((g) => (
            <button key={g.key} type="button" role="tab" aria-selected={group === g.key}
              className={`cal-seg-btn ${group === g.key ? 'on' : ''}`} onClick={() => setGroup(g.key)}>
              {g.label} <span className="ppl-n">{groupCount(g.key)}</span>
            </button>
          ))}
        </div>
        <input className="input ppl-search" type="search" placeholder="Search company or lead manager"
          aria-label="Search company or lead manager" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {stale && <p className="banner warn" style={{ marginBottom: 12 }}><span>Could not refresh — showing the list as of our last update.</span></p>}

      <div className="panel ppl-table">
        <div className="ppl-row ppl-head" aria-hidden="true">
          <span>Company</span><span>Status</span><span>DRHP filed</span><span>Key date</span><span>Documents</span>
        </div>
        {rows.length === 0 ? (
          <p className="muted" style={{ padding: '22px 0', textAlign: 'center' }}>
            {data.rows.length ? 'No company matches these filters.' : 'The pipeline is being loaded — check back shortly.'}
          </p>
        ) : rows.slice(0, shown).map((r) => {
          const st = pipelineStatus(r.status, r.board);
          const opened = pipelineOpened(r, today);
          const kd = keyDate(r);
          // The newest document of each kind only: a refiled company carries its
          // withdrawn draft too, and two identical "DRHP" links tell a reader nothing.
          const main = r.documents
            .filter((d) => ['drhp', 'udrhp', 'rhp', 'prospectus'].includes(d.kind))
            .filter((d, i, all) => all.findIndex((x) => x.kind === d.kind) === i);
          return (
            <div className="ppl-row" key={r.id}>
              <span className="ppl-co">
                <CompanyMark r={r} />
                <span className="ppl-co-t">
                  <span className="ppl-name">
                    {r.ipoSymbol ? <a href={`/ipos/${r.ipoSymbol}`}>{r.company}</a> : r.company}
                  </span>
                  <span className="ppl-meta">
                    <span className={`ppl-board ${r.board === 'sme' ? 'is-sme' : ''}`}>{r.board === 'sme' ? 'SME' : 'Mainboard'}</span>
                    {[r.brlms?.length ? r.brlms.join(', ') : r.leadManager, r.issueType && r.issueType !== 'Pre-filing' ? r.issueType : null].filter(Boolean).join(' · ')}
                    {r.preFiling && <span className="ppl-tag" title="Filed through SEBI’s confidential pre-filing route">Pre-filing</span>}
                  </span>
                  {pipelineSizeText(r.size) && (
                    <span className="ppl-size" title="As stated in the company’s offer document. Draft documents usually give share counts only — the price is fixed later.">
                      <em>Issue size</em>{pipelineSizeText(r.size)}
                    </span>
                  )}
                </span>
              </span>
              <span className="ppl-st">
                {opened && r.ipoSymbol
                  ? <a className="ppl-chip t-ok" href={`/ipos/${r.ipoSymbol}`} title="This IPO has opened — see its page">Opened · view IPO</a>
                  : opened
                  ? <span className="ppl-chip t-ok" title={`The issue opened on ${pipelineDate(r.ipoOpenDate)}`}>Opened {pipelineDate(r.ipoOpenDate)}</span>
                  : <span className={`ppl-chip t-${st.tone}`} title={st.explain}>{st.label}</span>}
              </span>
              <span className="ppl-d"><em className="ppl-lbl">DRHP filed</em>{pipelineDate(r.drhpFiledOn)}</span>
              <span className="ppl-d"><em className="ppl-lbl">{kd.label}</em>{pipelineDate(kd.on)}</span>
              <span className="ppl-docs">
                {main.length ? main.slice(0, 3).map((d) => (
                  <a key={d.pageUrl} href={d.url} target="_blank" rel="noopener noreferrer" title={d.title}>
                    {DOC_LABEL[d.kind] ?? 'Document'} ↗
                  </a>
                )) : <span className="muted">{r.preFiling ? 'Confidential' : '—'}</span>}
              </span>
            </div>
          );
        })}
        {rows.length > shown && (
          <div style={{ textAlign: 'center', padding: '14px 0 4px' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({rows.length - shown} left)
            </button>
          </div>
        )}
        <p className="disclaimer" style={{ margin: '14px 2px 2px' }}>
          Sources: Mainboard — SEBI’s draft and red herring prospectus filings, and its weekly processing status of draft offer
          documents{data.asOn ? <> as on {pipelineDate(data.asOn)}</> : null}. SME — NSE Emerge’s offer documents (BSE SME is not
          covered). “SEBI Approved” means SEBI has issued its observations on the draft offer document; “NSE Approved” means NSE has
          given its in-principle approval. Neither is an endorsement of the issue or of the company. Documents open on SEBI’s or NSE’s website.
          This is information, not a recommendation to apply.
        </p>
      </div>
    </div>
  );
}
