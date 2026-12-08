import { applyFiling, applyStatusRow, editDistance, emptyPipeline, nearKeys, type PipelineFields } from './pipeline-rules';
import type { SebiFiling, SebiStatusRow } from './sebi-parse';

const filing = (kind: SebiFiling['kind'], filedOn: string, company = 'Acme Widgets Limited'): SebiFiling =>
  ({ filedOn, company, kind, title: `${company} - ${kind}`, pageUrl: `https://www.sebi.gov.in/x/${kind}-${filedOn}.html`, abridgedUrl: null });
const row = (over: Partial<SebiStatusRow>): SebiStatusRow => ({
  section: 'I', serial: 1, status: 'under_review', company: 'Acme Widgets Limited', leadManager: 'Axis Capital Limited',
  issueType: 'IPO (Fresh + OFS)', preFiling: false, receivedOn: '2026-06-01', lastCommunicationOn: '2026-09-01', outcomeOn: null, ...over,
});
const rec = (over: Partial<PipelineFields>): PipelineFields => ({ ...emptyPipeline('Acme Widgets Limited'), ...over });

describe('applyFiling', () => {
  it('a new DRHP starts a record as filed, dated', () => {
    const r = applyFiling(null, filing('drhp', '2026-06-01'), 'drhp');
    expect(r.next).toMatchObject({ status: 'drhp_filed', statusOn: '2026-06-01', drhpFiledOn: '2026-06-01' });
    expect(r.event).toMatchObject({ status: 'drhp_filed', on: '2026-06-01', source: 'sebi-list' });
  });

  it('an RHP moves the record on, whatever stage it was at', () => {
    const r = applyFiling(rec({ status: 'approved', approvedOn: '2026-10-01' }), filing('rhp', '2026-11-20'), 'rhp');
    expect(r.next).toMatchObject({ status: 'rhp_filed', rhpFiledOn: '2026-11-20' });
    expect(r.event?.status).toBe('rhp_filed');
  });

  it('a DRHP for a company already under review changes no status', () => {
    const r = applyFiling(rec({ status: 'under_review', drhpFiledOn: '2026-06-01' }), filing('drhp', '2026-06-01'), 'drhp');
    expect(r.next.status).toBe('under_review');
    expect(r.event).toBeNull();
  });

  it('a DRHP filed after a withdrawal is a refiling', () => {
    const r = applyFiling(rec({ status: 'withdrawn', withdrawnOn: '2026-03-01', drhpFiledOn: '2025-09-01' }), filing('drhp', '2026-08-01'), 'drhp');
    expect(r.next).toMatchObject({ status: 'drhp_filed', drhpFiledOn: '2026-08-01' });
    expect(r.event?.status).toBe('drhp_filed');
  });

  it('a UDRHP marks the pre-filing route', () => {
    expect(applyFiling(null, filing('udrhp', '2026-12-03'), 'drhp').next).toMatchObject({ status: 'drhp_filed', preFiling: true });
  });

  it('an addendum for an unknown company takes its list’s stage, undated', () => {
    expect(applyFiling(null, filing('addendum', '2026-11-01'), 'rhp').next).toMatchObject({ status: 'rhp_filed', statusOn: null, rhpFiledOn: null });
    expect(applyFiling(null, filing('addendum', '2026-11-01'), 'drhp').next).toMatchObject({ status: 'drhp_filed', drhpFiledOn: null });
  });

  it('an addendum for a known company changes nothing', () => {
    const r = applyFiling(rec({ status: 'query_raised' }), filing('addendum', '2026-11-01'), 'drhp');
    expect(r.next.status).toBe('query_raised');
    expect(r.event).toBeNull();
  });
});

describe('applyStatusRow', () => {
  it('a stage row sets the status, dated to SEBI’s last communication, and fills the details', () => {
    const r = applyStatusRow(rec({ status: 'drhp_filed' }), row({ section: 'II', status: 'query_raised', lastCommunicationOn: '2026-12-04' }), '2026-12-04');
    expect(r.next).toMatchObject({ status: 'query_raised', statusOn: '2026-12-04', leadManager: 'Axis Capital Limited', receivedOn: '2026-06-01', statusAsOn: '2026-12-04' });
    expect(r.event).toMatchObject({ status: 'query_raised', source: 'sebi-status', reportAsOn: '2026-12-04' });
  });

  it('the same status again records no event, but keeps the report date current', () => {
    const r = applyStatusRow(rec({ status: 'under_review', statusAsOn: '2026-11-27' }), row({}), '2026-12-04');
    expect(r.event).toBeNull();
    expect(r.next.statusAsOn).toBe('2026-12-04');
  });

  it('an approval carries its own date', () => {
    const r = applyStatusRow(rec({ status: 'under_review' }), row({ section: 'VI', status: 'approved', outcomeOn: '2026-12-02', lastCommunicationOn: null }), '2026-12-04');
    expect(r.next).toMatchObject({ status: 'approved', statusOn: '2026-12-02', approvedOn: '2026-12-02' });
  });

  it('withdrawn and returned keep their dates', () => {
    expect(applyStatusRow(null, row({ section: 'VI', status: 'withdrawn', outcomeOn: '2026-11-30' }), '2026-12-04').next)
      .toMatchObject({ status: 'withdrawn', withdrawnOn: '2026-11-30' });
    expect(applyStatusRow(null, row({ section: 'VI', status: 'returned', outcomeOn: '2026-11-30' }), '2026-12-04').next)
      .toMatchObject({ status: 'returned', returnedOn: '2026-11-30' });
  });

  it('never undoes an RHP filed after the draft the row speaks for', () => {
    const r = applyStatusRow(rec({ status: 'rhp_filed', rhpFiledOn: '2026-11-20' }), row({ receivedOn: '2026-06-01' }), '2026-12-04');
    expect(r.next.status).toBe('rhp_filed');
    expect(r.event).toBeNull();
  });

  it('…but a new draft received after an old RHP is a new attempt', () => {
    const r = applyStatusRow(rec({ status: 'rhp_filed', rhpFiledOn: '2025-01-10' }), row({ receivedOn: '2026-06-01' }), '2026-12-04');
    expect(r.next.status).toBe('under_review');
  });

  it('a pre-filing row marks the record, and the mark never drops', () => {
    const r = applyStatusRow(rec({ preFiling: true }), row({ preFiling: false }), '2026-12-04');
    expect(r.next.preFiling).toBe(true);
  });
});

describe('nearKeys — a probable misspelling of an existing company', () => {
  it('finds names within two edits, and ignores short ones', () => {
    expect(editDistance('pioneer fabrcatiors', 'pioneer fabricators')).toBe(2);
    expect(nearKeys('pioneer fabrcatiors', ['pioneer fabricators', 'royal chain'])).toEqual(['pioneer fabricators']);
    expect(nearKeys('acme', ['acmi'])).toEqual([]);
  });
});
