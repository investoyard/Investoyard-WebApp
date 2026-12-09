import { approvalEmail } from './approval-email';

describe('approvalEmail', () => {
  it('nothing approved, no email', () => {
    expect(approvalEmail([])).toBeNull();
  });

  it('one company: names the regulator, the day and the next step', () => {
    const m = approvalEmail([{ company: 'Madhur Iron & Steel India Limited', board: 'mainboard', approvedOn: '2026-12-02', ipoSymbol: null, docUrl: 'https://www.sebi.gov.in/x.pdf' }])!;
    expect(m.subject).toBe('IPO pipeline: 1 new approval — Madhur Iron & Steel India Limited');
    expect(m.text).toContain('approved by SEBI, 2 Dec 2026; not in the catalogue yet');
    expect(m.text).toContain('Draft: https://www.sebi.gov.in/x.pdf');
    expect(m.text).toContain('not an endorsement');
  });

  it('an SME approval says NSE and that it carries no date', () => {
    const m = approvalEmail([{ company: 'Alps Digital Devices Limited', board: 'sme', approvedOn: null, ipoSymbol: 'ALPS', docUrl: null }])!;
    expect(m.text).toContain('(SME) — approved by NSE Emerge, date not published; in the catalogue as ALPS.');
    expect(m.text).not.toContain('Draft:');
    expect(m.html).not.toContain('View draft offer document');
    expect(m.html).toContain('In the catalogue as ALPS');
  });

  it('several: counts them, names two in the subject, lists each company once', () => {
    const a = { board: 'mainboard', approvedOn: '2026-12-04', ipoSymbol: null, docUrl: null };
    const m = approvalEmail([{ ...a, company: 'A Ltd' }, { ...a, company: 'B Ltd' }, { ...a, company: 'C Ltd' }, { ...a, company: 'A Ltd' }])!;
    expect(m.subject).toBe('IPO pipeline: 3 new approvals — A Ltd, B Ltd and 1 more');
    expect(m.text.match(/• A Ltd/g)).toHaveLength(1);
    expect(m.html.match(/>A Ltd</g)).toHaveLength(1);
    expect(m.html).toContain('3 new approvals');
  });

  it('carries no admin link and no footer line (operator, 2026-12-09)', () => {
    const m = approvalEmail([{ company: 'Ph1 Industries Limited', board: 'sme', approvedOn: '2026-12-09', ipoSymbol: null, docUrl: 'https://nsearchives.nseindia.in/emerge/x.zip' }])!;
    for (const part of [m.text, m.html]) {
      expect(part).not.toMatch(/admin/i);
      expect(part).not.toMatch(/Provider Keys|recipients are set/i);
    }
  });

  it('designed HTML: the draft behind a button, values escaped, only web links', () => {
    const m = approvalEmail([
      { company: 'Madhur Iron & Steel <b>', board: 'mainboard', approvedOn: '2026-12-02', ipoSymbol: null, docUrl: 'https://www.sebi.gov.in/a.pdf?x=1&y=2' },
      { company: 'Odd Co', board: 'sme', approvedOn: null, ipoSymbol: null, docUrl: 'javascript:alert(1)' },
    ])!;
    expect(m.html).toContain('Madhur Iron &amp; Steel &lt;b&gt;');
    expect(m.html).toContain('href="https://www.sebi.gov.in/a.pdf?x=1&amp;y=2"');
    expect(m.html.match(/View draft offer document/g)).toHaveLength(1);
    expect(m.html).not.toContain('javascript:');
    expect(m.text).not.toContain('javascript:');
    expect(m.html).toContain('>SME<');
    expect(m.html).toContain('>Mainboard<');
    expect(m.html).toContain('Approved by <b style="color:#181a2e;">SEBI</b> &middot; 2 Dec 2026');
  });
});
