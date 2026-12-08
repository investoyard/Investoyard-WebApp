import { parseSebiYearly, type PdfItem, type SebiYearlyRow } from './sebi-parse';
import { applyYearlyRow, emptyPipeline } from './pipeline-rules';

/** SEBI's yearly outcome files, as positioned text items (2026-12-08). */
const items = (y: string): PdfItem[] => require(`./__fixtures__/sebi-yearly-${y}.items.json`);

describe('parseSebiYearly on the real files', () => {
  it('2025-26: every row read, numbered 1..239, every outcome dated', () => {
    const r = parseSebiYearly(items('2025-26'));
    expect(r.problems).toEqual([]);
    expect(r.rows).toHaveLength(239);
    expect(r.rows.filter((x) => x.status === 'approved')).toHaveLength(221);
    expect(r.rows.every((x) => x.outcomeOn)).toBe(true);
  });

  it('a name wrapping above and below its row stays one company', () => {
    const first = parseSebiYearly(items('2025-26')).rows[0];
    expect(first).toEqual({
      serial: 1, company: 'BlueStone Jewellery and Lifestyle Limited', leadManager: 'Axis Capital Limited',
      issueType: 'IPO (Fresh+OFS)', receivedOn: '2024-12-16', status: 'approved', outcomeOn: '2025-04-01',
    });
  });

  it('2024-25: withdrawals and returns are read as such', () => {
    const r = parseSebiYearly(items('2024-25'));
    expect(r.problems).toEqual([]);
    expect(r.rows).toHaveLength(164);
    const raghuvir = r.rows.find((x) => x.company.startsWith('Raghuvir'))!;
    expect(raghuvir.status).toBe('withdrawn');
    expect(raghuvir.outcomeOn).toBe('2024-05-13');
    expect(r.rows.filter((x) => x.status === 'returned')).toHaveLength(20);
  });
});

describe('applyYearlyRow', () => {
  const row = (o: Partial<SebiYearlyRow> = {}): SebiYearlyRow => ({
    serial: 1, company: 'Acme Limited', leadManager: 'Axis Capital Limited', issueType: 'IPO (Fresh)',
    receivedOn: '2025-01-10', status: 'approved', outcomeOn: '2025-04-01', ...o,
  });
  const rec = (o: Record<string, unknown> = {}) => ({ ...emptyPipeline('Acme Limited'), drhpFiledOn: '2025-01-10', ...o });

  it('a company still at DRHP filed that SEBI approved becomes approved, dated', () => {
    const r = applyYearlyRow(rec({ status: 'drhp_filed' }), row());
    expect(r.next.status).toBe('approved');
    expect(r.next.approvedOn).toBe('2025-04-01');
    expect(r.next.leadManager).toBe('Axis Capital Limited');
    expect(r.event?.source).toBe('sebi-yearly');
  });

  it('an RHP-filed company keeps its status and gains the approval date', () => {
    const r = applyYearlyRow(rec({ status: 'rhp_filed', rhpFiledOn: '2025-06-01' }), row());
    expect(r.next.status).toBe('rhp_filed');
    expect(r.next.approvedOn).toBe('2025-04-01');
    expect(r.event).toBeNull();
  });

  it('never overrides what we already hold', () => {
    const r = applyYearlyRow(rec({ status: 'rhp_filed', approvedOn: '2025-03-30', leadManager: 'JM Financial Limited' }), row());
    expect(r.next.approvedOn).toBe('2025-03-30');
    expect(r.next.leadManager).toBe('JM Financial Limited');
  });

  it('a weekly-report stage is newer than the yearly file and stays', () => {
    expect(applyYearlyRow(rec({ status: 'query_raised' }), row()).next.status).toBe('query_raised');
  });

  it('an outcome older than the draft we hold is an earlier attempt — ignored', () => {
    const r = applyYearlyRow(rec({ status: 'drhp_filed', drhpFiledOn: '2025-09-01' }), row({ status: 'withdrawn', outcomeOn: '2025-05-01' }));
    expect(r.next.status).toBe('drhp_filed');
    expect(r.next.withdrawnOn).toBeNull();
    expect(r.event).toBeNull();
  });
});
