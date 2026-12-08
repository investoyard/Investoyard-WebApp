import { approvalEmail } from './approval-email';

const ADMIN = 'https://investoyard.com/admin/ipo-pipeline/';

describe('approvalEmail', () => {
  it('nothing approved, no email', () => {
    expect(approvalEmail([], ADMIN)).toBeNull();
  });

  it('one company: names the regulator, the day and the next step', () => {
    const m = approvalEmail([{ company: 'Madhur Iron & Steel India Limited', board: 'mainboard', approvedOn: '2026-12-02', ipoSymbol: null, docUrl: 'https://www.sebi.gov.in/x.pdf' }], ADMIN)!;
    expect(m.subject).toBe('IPO pipeline: 1 new approval — Madhur Iron & Steel India Limited');
    expect(m.body).toContain('approved by SEBI, 2 Dec 2026; not in the catalogue yet');
    expect(m.body).toContain('Draft: https://www.sebi.gov.in/x.pdf');
    expect(m.body).toContain('not an endorsement');
    expect(m.body).toContain(ADMIN);
  });

  it('an SME approval says NSE and that it carries no date', () => {
    const m = approvalEmail([{ company: 'Alps Digital Devices Limited', board: 'sme', approvedOn: null, ipoSymbol: 'ALPS', docUrl: null }], ADMIN)!;
    expect(m.body).toContain('(SME) — approved by NSE Emerge, date not published; in the catalogue as ALPS.');
    expect(m.body).not.toContain('Draft:');
  });

  it('several: counts them, names two in the subject, lists each company once', () => {
    const a = { board: 'mainboard', approvedOn: '2026-12-04', ipoSymbol: null, docUrl: null };
    const m = approvalEmail([{ ...a, company: 'A Ltd' }, { ...a, company: 'B Ltd' }, { ...a, company: 'C Ltd' }, { ...a, company: 'A Ltd' }], ADMIN)!;
    expect(m.subject).toBe('IPO pipeline: 3 new approvals — A Ltd, B Ltd and 1 more');
    expect(m.body.match(/• A Ltd/g)).toHaveLength(1);
  });
});
