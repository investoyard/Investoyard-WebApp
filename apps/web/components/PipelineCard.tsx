'use client';
import { useEffect, useState } from 'react';
import { fetchPipelineSummary, pipelineDate, type PipelineSummary } from '@/lib/pipeline';

/**
 * Home rail: the IPO pipeline at a glance — how many companies (Mainboard with
 * SEBI, SME with NSE Emerge) are in review, approved and RHP-filed, and the latest approvals — linking to the
 * full page. Fetched in the browser from a small summary route. Renders
 * nothing until it has real numbers, and nothing if the API cannot be reached:
 * a card of zeros would read as an empty pipeline.
 */
export function PipelineCard() {
  const [s, setS] = useState<PipelineSummary | null>(null);
  useEffect(() => { fetchPipelineSummary().then(setS).catch(() => setS(null)); }, []);
  if (!s) return null;
  const c = s.counts ?? {};
  const review = ['under_review', 'query_raised', 'exchange_approval_awaited', 'other_regulator_awaited', 'on_hold']
    .reduce((n, k) => n + (c[k] ?? 0), 0);
  if (!review && !c.approved && !c.rhp_filed) return null;
  return (
    <a className="ppl-card" href="/ipos/pipeline">
      <span className="ppl-card-h">IPO pipeline</span>
      <span className="ppl-card-grid">
        <span><b className="mono">{review}</b>in review</span>
        <span><b className="mono">{c.approved ?? 0}</b>approved</span>
        <span><b className="mono">{c.rhp_filed ?? 0}</b>RHP filed</span>
      </span>
      {s.recentApprovals?.length ? (
        <span className="ppl-card-list">
          {s.recentApprovals.map((a) => (
            <span key={a.company}><em>{a.company}</em> · {a.board === 'sme' ? 'NSE' : 'SEBI'} approved {pipelineDate(a.approvedOn)}</span>
          ))}
        </span>
      ) : null}
      <span className="ppl-card-more">See the pipeline →</span>
    </a>
  );
}
