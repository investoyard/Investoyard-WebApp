import { pipelineDate, pipelineGroupOf, pipelineOpened, pipelineStatus, type PipelineRow } from './pipeline';

const row = (o: Partial<PipelineRow>): PipelineRow => ({
  id: 'x', company: 'Acme Limited', board: 'mainboard', status: 'drhp_filed', statusOn: null, leadManager: null, issueType: null,
  preFiling: false, drhpFiledOn: '2026-01-01', approvedOn: null, rhpFiledOn: null, withdrawnOn: null, returnedOn: null,
  inLatestReport: false, ipoSymbol: null, ipoOpenDate: null, documents: [], ...o,
});

describe('pipelineStatus', () => {
  it('mainboard keeps SEBI wording', () => {
    expect(pipelineStatus('approved', 'mainboard').label).toBe('SEBI Approved');
    expect(pipelineStatus('under_review', 'mainboard').label).toBe('Under SEBI review');
  });
  it('SME names NSE — NSE Emerge, not SEBI, approves an SME draft', () => {
    expect(pipelineStatus('approved', 'sme').label).toBe('NSE Approved');
    expect(pipelineStatus('under_review', 'sme').label).toBe('Under NSE review');
    expect(pipelineStatus('returned', 'sme').label).toBe('Returned by NSE');
    expect(pipelineStatus('rhp_filed', 'sme').label).toBe('RHP / prospectus filed');
  });
  it('says approval is not an endorsement', () => {
    expect(pipelineStatus('approved', 'mainboard').explain).toMatch(/not an endorsement/);
    expect(pipelineStatus('approved', 'sme').explain).toMatch(/not an endorsement/);
  });
  it('an unknown status falls back to DRHP filed rather than throwing', () => {
    expect(pipelineStatus('something_new', 'mainboard').label).toBe('DRHP filed');
  });
});

describe('pipelineOpened / pipelineGroupOf', () => {
  it('an issue whose open date has come is "opened", whatever its status', () => {
    const r = row({ status: 'rhp_filed', ipoOpenDate: '2026-12-08' });
    expect(pipelineOpened(r, '2026-12-08')).toBe(true);
    expect(pipelineGroupOf(r, '2026-12-08')).toBe('opened');
    expect(pipelineGroupOf(r, '2026-12-07')).toBe('rhp');
  });
  it('review stages share one group', () => {
    expect(pipelineGroupOf(row({ status: 'query_raised' }), '2026-12-08')).toBe('review');
    expect(pipelineGroupOf(row({ status: 'on_hold' }), '2026-12-08')).toBe('review');
  });
});

describe('pipelineDate', () => {
  it('formats a text date and dashes anything else', () => {
    expect(pipelineDate('2026-12-04')).toBe('4 Dec 2026');
    expect(pipelineDate(null)).toBe('—');
    expect(pipelineDate('04-12-2026')).toBe('—');
  });
});
