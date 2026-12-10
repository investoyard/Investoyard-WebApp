import { companyInitials, croreText, pipelineDate, pipelineGroupOf, pipelineOpened, pipelineSizeText, pipelineStatus, shareCountText, type PipelineRow } from './pipeline';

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

describe('pipelineSizeText — the DRHP size as the document states it', () => {
  it('share counts only (Gujarat Victory Forgings: the rupee amounts are [●])', () => {
    expect(pipelineSizeText({ fresh: { shares: 6500000 }, ofs: { shares: 13200000 }, total: { shares: 19700000 } }))
      .toBe('1.97 Cr shares · Fresh 65 L shares + OFS 1.32 Cr shares');
  });
  it('rupees win when stated', () => {
    expect(pipelineSizeText({ fresh: { crore: 500 }, ofs: { crore: 750 } })).toBe('₹1,250 Cr · Fresh ₹500 Cr + OFS ₹750 Cr');
    expect(pipelineSizeText({ fresh: { crore: 49.5 }, total: { crore: 49.5 } })).toBe('₹49.5 Cr · Fresh issue');
  });
  it('mixed legs with no total: no sum is made up', () => {
    expect(pipelineSizeText({ fresh: { crore: 500 }, ofs: { shares: 10000000 } })).toBe('Fresh ₹500 Cr + OFS 1 Cr shares');
  });
  it('a single leg and nothing else', () => {
    expect(pipelineSizeText({ ofs: { shares: 2500000 } })).toBe('OFS 25 L shares');
    expect(pipelineSizeText({})).toBeNull();
    expect(pipelineSizeText(null)).toBeNull();
  });
  it('Indian units', () => {
    expect(shareCountText(45000)).toBe('45,000');
    expect(croreText(12.345)).toBe('₹12.35 Cr');
  });
});

describe('companyInitials', () => {
  it('skips the legal words', () => {
    expect(companyInitials('Gujarat Victory Forgings Limited')).toBe('GV');
    expect(companyInitials('The India Cements Ltd')).toBe('C');
    expect(companyInitials('Ph1 Industries Limited')).toBe('PI');
  });
});
