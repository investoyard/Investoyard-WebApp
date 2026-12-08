import { Icon } from '@/components/Icon';
import { fmtDate, relText } from '@/lib/catColor';
import { istDayMs, istTodayMs } from '@investoyard/shared-types';
import { pipelineStatus, type PipelineRow } from '@/lib/pipeline';

/**
 * Journey to listing (2026-12-08): the road an issue took BEFORE bidding —
 * draft filed, the regulator's review and approval, the RHP — read from the
 * IPO pipeline record linked to this IPO.
 *
 * It stops at "Issue opens" on purpose: everything from the open date onward is
 * already the Key dates panel directly below, and saying it twice is the fault
 * this site keeps removing. Mainboard drafts go to SEBI, SME drafts to NSE
 * Emerge, so the approval step names the right regulator.
 *
 * Rendered with the page (build time, then nightly), like the Key dates panel
 * beside it — a stage before the open date changes rarely.
 */

const REVIEW = ['under_review', 'query_raised', 'exchange_approval_awaited', 'other_regulator_awaited', 'on_hold'];

interface Step { key: string; label: string; date?: string; url?: string; urlLabel?: string; note?: string }

export function journeySteps(r: PipelineRow, openDate: string | null | undefined): Step[] {
  const sme = r.board === 'sme';
  const reg = sme ? 'NSE' : 'SEBI';
  // newest of each kind — the list arrives newest first
  const doc = (kinds: string[]) => r.documents.find((d) => kinds.includes(d.kind));
  const draft = doc(['drhp', 'udrhp']);
  const rhp = doc(['rhp']);
  const prospectus = doc(['prospectus']);
  const offer = rhp ?? prospectus;
  return [
    { key: 'drhp', label: r.preFiling && !r.drhpFiledOn ? `Pre-filed with ${reg}` : 'DRHP filed', date: r.drhpFiledOn ?? undefined, url: draft?.url, urlLabel: draft?.kind === 'udrhp' ? 'UDRHP' : 'DRHP' },
    { key: 'approved', label: `${reg} approval`, date: r.approvedOn ?? undefined },
    // The document's own date when we hold it: an SME issue files its RHP before
    // the open and its final prospectus after the close, and this step is the RHP.
    { key: 'rhp', label: offer && !rhp ? 'Prospectus filed' : 'RHP filed', date: offer?.filedOn ?? r.rhpFiledOn ?? undefined, url: offer?.url, urlLabel: rhp ? 'RHP' : 'Prospectus' },
    { key: 'open', label: 'Issue opens', date: openDate ?? undefined },
  ];
}

export function PipelineJourney({ row, openDate }: { row: PipelineRow; openDate?: string | null }) {
  if (!row.drhpFiledOn && !row.rhpFiledOn) return null;
  const steps = journeySteps(row, openDate);
  const todayMs = istTodayMs();
  const st = pipelineStatus(row.status, row.board);
  const inReview = REVIEW.includes(row.status);
  const stopped = row.status === 'withdrawn' || row.status === 'returned';
  /* A step is done when its date has come, when the status says so (an
     approval with no published date), or when a LATER step is done — an RHP is
     never filed before approval. The shared Key-dates helper cannot be used:
     it stops at the first undated step and would call every step after an
     undated approval "upcoming". */
  const ms = steps.map((x) => istDayMs(x.date));
  const own = steps.map((x, i) => (ms[i] != null && (ms[i] as number) <= todayMs) || (x.key === 'approved' && ['approved', 'rhp_filed'].includes(row.status)) || (x.key === 'rhp' && row.status === 'rhp_filed'));
  const lastDone = own.lastIndexOf(true);
  const states = steps.map((item, i) => ({ item, ms: ms[i], done: i <= lastDone }));
  const nowIdx = states.findIndex((x) => !x.done);

  return (
    <div className="panel pj" style={{ marginTop: 18 }}>
      <div className="between">
        <h3>Journey to listing</h3>
        <a className="linklike pj-more" href="/ipos/pipeline">IPO pipeline →</a>
      </div>
      <div className="hstepper" style={{ marginTop: 16 }}>
        {states.map(({ item, ms: dayMs, done }, i) => {
          // Where the issue stands now, in the regulator's words, beats a
          // countdown for the review step — that step has no scheduled date.
          const live = !done && (i === nowIdx || (item.key === 'approved' && (inReview || stopped)));
          const cls = done ? 'done' : live ? 'now' : '';
          return (
            <div className={`hstep ${cls}`} key={item.key}>
              <span className="hline" />
              <span className="hnode">
                {done ? <Icon name="check" size={16} strokeWidth={3} /> : live ? <Icon name="clock" size={15} strokeWidth={2.2} /> : null}
              </span>
              <div className="hlbl">{item.label}</div>
              <div className="hdt">{item.date ? fmtDate(item.date) : done ? 'Date not on record' : '—'}</div>
              <div className="hrel">
                {item.url && done
                  ? <a className="linklike" href={item.url} target="_blank" rel="noopener noreferrer">{item.urlLabel} ↗</a>
                  : item.key === 'approved' && (inReview || stopped) && !done
                  ? st.label
                  : done ? 'Done' : item.date ? relText(dayMs, todayMs, false) : ''}
              </div>
            </div>
          );
        })}
      </div>
      <p className="faint" style={{ fontSize: 12, margin: '12px 0 0' }}>
        Source: {row.board === 'sme' ? 'NSE Emerge offer documents' : 'SEBI filings and its weekly processing status'}.
        {row.board === 'sme' ? ' NSE does not publish the date of its in-principle approval.' : ''} Approval is not an endorsement of the issue.
      </p>
    </div>
  );
}
