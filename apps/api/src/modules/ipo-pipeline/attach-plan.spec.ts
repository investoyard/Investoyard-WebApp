import { attachPlan, type PipelineDocLike } from './attach-plan';

const doc = (o: Partial<PipelineDocLike>): PipelineDocLike => ({ kind: 'drhp', filedOn: '2026-01-01', title: 't', pdfUrl: null, pageUrl: 'https://www.sebi.gov.in/filings/x.html', ...o });

describe('attachPlan', () => {
  it('offers the newest of each kind, in the IPO form spelling', () => {
    const plan = attachPlan([
      doc({ kind: 'drhp', filedOn: '2025-02-25', pdfUrl: 'https://x/old.zip' }),
      doc({ kind: 'drhp', filedOn: '2025-10-01', pdfUrl: 'https://x/new.zip' }),
      doc({ kind: 'rhp', filedOn: '2026-07-28', pdfUrl: 'https://x/rhp.zip' }),
      doc({ kind: 'prospectus', filedOn: '2026-08-06', pdfUrl: 'https://x/fp.zip' }),
      doc({ kind: 'addendum', filedOn: '2026-08-01', pdfUrl: 'https://x/add.pdf' }),
    ], []);
    expect(plan.map((p) => [p.type, p.url, p.state])).toEqual([
      ['DRHP', 'https://x/new.zip', 'new'],
      ['RHP', 'https://x/rhp.zip', 'new'],
      ['Prospectus', 'https://x/fp.zip', 'new'],
    ]);
  });

  it('a UDRHP counts as the draft', () => {
    expect(attachPlan([doc({ kind: 'udrhp', pdfUrl: 'https://x/u.pdf' })], [])[0].type).toBe('DRHP');
  });

  it('falls back to SEBI’s filing page when no PDF was found ("" = looked, none)', () => {
    expect(attachPlan([doc({ pdfUrl: '' })], [])[0].url).toBe('https://www.sebi.gov.in/filings/x.html');
    expect(attachPlan([doc({ pdfUrl: null })], [])[0].url).toBe('https://www.sebi.gov.in/filings/x.html');
  });

  it('skips a link the IPO already holds, whatever its case or trailing slash', () => {
    const p = attachPlan([doc({ pdfUrl: 'https://X/a.pdf' })], [{ type: 'Other', url: 'https://x/a.pdf/' }]);
    expect(p[0].state).toBe('has-link');
  });

  it('leaves a type the IPO already holds alone, case aside', () => {
    const p = attachPlan([doc({ kind: 'rhp', pdfUrl: 'https://x/r.pdf' })], [{ type: 'rhp', url: 'https://issuer.example/rhp.pdf' }]);
    expect(p[0].state).toBe('has-type');
  });

  it('nothing to offer, nothing returned', () => {
    expect(attachPlan([doc({ kind: 'notice' })], [])).toEqual([]);
  });
});
