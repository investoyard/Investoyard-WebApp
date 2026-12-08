import { readFileSync } from 'fs';
import { join } from 'path';
import { applyNseSme, groupNseSme, nseDate, nseDraftStatus, nseRangeDate, type NseOfferDocRow } from './nse-sme';
import { emptyPipeline } from './pipeline-rules';

/** Real rows from NSE's SME offer-documents feed (2026-12-08), PAN and XBRL columns removed. */
const rows: NseOfferDocRow[] = JSON.parse(readFileSync(join(__dirname, '__fixtures__', 'nse-sme-offerdocs.json'), 'utf8'));
const { companies, problems } = groupNseSme(rows);
const find = (k: string) => companies.find((c) => c.key === k)!;

describe('nseDate / nseRangeDate', () => {
  it('reads NSE days and refuses placeholders', () => {
    expect(nseDate('05-Dec-2026')).toBe('2026-12-05');
    expect(nseDate('3-Aug-2026')).toBe('2026-08-03');
    expect(nseDate('-')).toBeNull();
    expect(nseDate('')).toBeNull();
    expect(nseDate(null)).toBeNull();
    expect(nseDate('32-Dec-2026')).toBeNull();
  });
  it('writes the range NSE expects', () => {
    expect(nseRangeDate(new Date('2026-12-08T10:00:00Z'))).toBe('08-12-2026');
  });
});

describe('nseDraftStatus', () => {
  it('maps the four words NSE uses and reports anything else', () => {
    expect(nseDraftStatus('Under Process')).toBe('under_review');
    expect(nseDraftStatus('Approved')).toBe('approved');
    expect(nseDraftStatus('Withdrawn')).toBe('withdrawn');
    expect(nseDraftStatus('Returned')).toBe('returned');
    expect(nseDraftStatus(null)).toBeNull();
    expect(nseDraftStatus(undefined)).toBeNull();
    expect(nseDraftStatus('Rejected')).toBe('unknown');
  });
});

describe('groupNseSme on the real feed', () => {
  it('reads every row without a problem', () => {
    expect(problems).toEqual([]);
  });

  it('merges a withdrawn draft and its refiling: the newer draft decides', () => {
    const c = find('watrana rentals');
    expect(c.drhpFiledOn).toBe('2026-08-24');
    expect(c.draftStatus).toBe('approved');
    expect(c.issueOpenDate).toBe('2026-11-19');
    expect(c.docs.filter((d) => d.kind === 'drhp')).toHaveLength(2);
    const s = find('shree siddhivinayak greentech industries');
    expect(s.drhpFiledOn).toBe('2026-07-24');
    expect(s.draftStatus).toBe('approved');
  });

  it('merges a separate RHP / prospectus row into its company, case aside', () => {
    const a = find('anawil wire and engineering');
    // RHP 28 Jul before the open, final prospectus 6 Aug after it: the RHP counts.
    expect(a.rhpFiledOn).toBe('2026-07-28');
    expect(a.docs.map((d) => d.kind).sort()).toEqual(['drhp', 'drhp', 'prospectus', 'rhp']);
    expect(a.issueOpenDate).toBe('2026-08-03');
  });

  it('never merges two companies because NSE gave them the same PAN', () => {
    expect(find('blueocean ecotech').draftStatus).toBe('under_review');
    expect(find('badri cotsyn').draftStatus).toBe('withdrawn');
    expect(find('aarish outdoors').draftStatus).toBe('under_review');
    expect(find('ravita engineering services').draftStatus).toBe('approved');
  });

  it('a draft with no status word has no status', () => {
    expect(find('conceptia technologies').draftStatus).toBeNull();
  });

  it('keeps links on NSE and drops empty ones', () => {
    for (const c of companies) for (const d of c.docs) expect(d.url).toMatch(/^https:\/\//);
    expect(find('doit industries').docs).toHaveLength(1);
  });
});

describe('groupNseSme rules', () => {
  it('ignores an RHP and issue dates older than the latest draft', () => {
    const { companies: [c] } = groupNseSme([
      { company: 'Acme Limited', drhpDate: '10-Jan-2025', drhpStatus: 'Withdrawn', rhpDate: '01-Mar-2025', rhpAttach: 'https://x/old.zip', issue_open_date: '05-Mar-2025' },
      { company: 'ACME LTD', drhpDate: '01-Jun-2026', drhpStatus: 'Under Process', drhpAttach: 'https://x/new.zip' },
    ]);
    expect(c.drhpFiledOn).toBe('2026-06-01');
    expect(c.rhpFiledOn).toBeNull();
    expect(c.issueOpenDate).toBeNull();
    expect(c.draftStatus).toBe('under_review');
  });
  it('two rows on the same draft day: the one with a status word wins, in either order', () => {
    const withWord = { company: 'Aarish Outdoors Limited', drhpDate: '23-Jul-2026', drhpStatus: 'Under Process', drhpAttach: 'https://x/a.zip' };
    const without = { company: 'Aarish Outdoors Limited', drhpDate: '23-Jul-2026', drhpStatus: null, drhpAttach: 'https://x/b.zip' };
    expect(groupNseSme([withWord, without]).companies[0].draftStatus).toBe('under_review');
    expect(groupNseSme([without, withWord]).companies[0].draftStatus).toBe('under_review');
  });
  it('reports an unknown status word instead of guessing', () => {
    const r = groupNseSme([{ company: 'Acme Limited', drhpDate: '10-Jan-2026', drhpStatus: 'Kept in abeyance' }]);
    expect(r.problems).toHaveLength(1);
    expect(r.companies[0].draftStatus).toBeNull();
  });
});

describe('applyNseSme', () => {
  const today = '2026-12-08';

  it('an RHP or prospectus makes it rhp_filed, dated by the filing', () => {
    const r = applyNseSme(null, find('anawil wire and engineering'), today, true);
    expect(r.next.status).toBe('rhp_filed');
    expect(r.next.statusOn).toBe('2026-07-28');
    expect(r.issueOpenDate).toBe('2026-08-03');
    expect(r.event?.source).toBe('nse-sme');
  });

  it('on the first load an approval is left undated — NSE gives no date', () => {
    const r = applyNseSme(null, find('alps digital devices'), today, true);
    expect(r.next.status).toBe('approved');
    expect(r.next.approvedOn).toBeNull();
    expect(r.next.statusOn).toBeNull();
  });

  it('after the first load, a new approval is dated the day we saw it', () => {
    const current = { ...emptyPipeline('Alps Digital Devices Limited'), status: 'under_review', statusOn: '2026-09-30', drhpFiledOn: '2026-09-30' };
    const r = applyNseSme(current, find('alps digital devices'), today, false);
    expect(r.next.status).toBe('approved');
    expect(r.next.approvedOn).toBe(today);
    expect(r.event?.status).toBe('approved');
  });

  it('no change, no event', () => {
    const first = applyNseSme(null, find('doit industries'), today, true).next;
    const again = applyNseSme(first, find('doit industries'), today, false);
    expect(again.event).toBeNull();
    expect(again.next.status).toBe('under_review');
    expect(again.next.statusOn).toBe('2026-12-05');
  });

  it('a refiling after a withdrawal clears the old outcome date', () => {
    const current = { ...emptyPipeline('Watrana Rentals Limited'), status: 'withdrawn', withdrawnOn: '2026-01-10', drhpFiledOn: '2025-06-30' };
    const c = { ...find('watrana rentals'), draftStatus: 'under_review' as const };
    const r = applyNseSme(current, c, today, false);
    expect(r.next.status).toBe('under_review');
    expect(r.next.withdrawnOn).toBeNull();
    expect(r.next.drhpFiledOn).toBe('2026-08-24');
  });

  it('a draft with no status is drhp_filed', () => {
    expect(applyNseSme(null, find('conceptia technologies'), today, true).next.status).toBe('drhp_filed');
  });
});

/* NSE's answer changes between requests (2026-12-08): the same draft "Under
   Process" in one fetch and blank in the next; a newer draft present in one
   answer and missing from the next. A blank or missing answer must not move a
   record backwards. */
describe('applyNseSme when NSE answers incompletely', () => {
  const today = '2026-12-08';
  const company = (o: Partial<ReturnType<typeof groupNseSme>['companies'][number]>) => ({
    key: 'aarish outdoors', company: 'Aarish Outdoors Limited', drhpFiledOn: '2026-07-23', draftStatus: null,
    rhpFiledOn: null, issueOpenDate: null, issueCloseDate: null, docs: [], ...o,
  });
  const held = (o: Record<string, unknown>) => ({ ...emptyPipeline('Aarish Outdoors Limited'), drhpFiledOn: '2026-07-23', ...o });

  it('a blank status on the same draft keeps the status we hold', () => {
    const r = applyNseSme(held({ status: 'under_review', statusOn: '2026-07-23' }), company({}), today, false);
    expect(r.next.status).toBe('under_review');
    expect(r.event).toBeNull();
  });

  it('a newer draft missing from the answer does not take the record back to an older one', () => {
    const r = applyNseSme(held({ status: 'drhp_filed', drhpFiledOn: '2025-10-01' }), company({ drhpFiledOn: '2025-02-25', draftStatus: 'withdrawn' }), today, false);
    expect(r.next.status).toBe('drhp_filed');
    expect(r.next.drhpFiledOn).toBe('2025-10-01');
    expect(r.event).toBeNull();
  });

  it('a missing RHP row does not undo rhp_filed', () => {
    const r = applyNseSme(held({ status: 'rhp_filed', rhpFiledOn: '2026-08-01', issueOpenDate: '2026-08-05' }), company({ draftStatus: 'approved' }), today, false);
    expect(r.next.status).toBe('rhp_filed');
    expect(r.issueOpenDate).toBe('2026-08-05');
    expect(r.event).toBeNull();
  });

  it('still moves forward: a status word, a newer draft, an RHP', () => {
    expect(applyNseSme(held({ status: 'drhp_filed' }), company({ draftStatus: 'under_review' }), today, false).next.status).toBe('under_review');
    expect(applyNseSme(held({ status: 'withdrawn' }), company({ drhpFiledOn: '2026-11-01', draftStatus: null }), today, false).next.drhpFiledOn).toBe('2026-11-01');
    expect(applyNseSme(held({ status: 'approved' }), company({ rhpFiledOn: '2026-09-01' }), today, false).next.status).toBe('rhp_filed');
  });

  it('keeps a held open date when NSE leaves it out, but not one older than a newer draft', () => {
    expect(applyNseSme(held({ status: 'approved', issueOpenDate: '2026-12-09' }), company({ draftStatus: 'approved' }), today, false).issueOpenDate).toBe('2026-12-09');
    expect(applyNseSme(held({ status: 'withdrawn', issueOpenDate: '2025-03-01' }), company({ drhpFiledOn: '2026-11-01' }), today, false).issueOpenDate).toBeNull();
  });
});
