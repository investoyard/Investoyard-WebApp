import { drhpEmail, drhpFacts, DRHP_NOTE, type DrhpItem } from './drhp-email';

const nexa: DrhpItem = {
  company: 'Nexa India Limited',
  board: 'sme',
  filedOn: '2026-12-10',
  kind: 'drhp',
  docUrl: 'https://nsearchives.nseindia.com/emerge/nexa.zip',
  ipoSymbol: null,
  logoUrl: 'https://newipoapi.finwave.co/api/uploads/abc.png',
  details: {
    fresh: { shares: 3364000 },
    brlms: ['Diggi Corporate Advisors Private Limited'],
    registrar: 'Bigshare Services Private Limited',
    website: 'https://nexaindia.com',
    promoters: ['MR. JYOTHI KUMAR NANNAT', 'MS. SUNITHA J KUMAR'],
    exchanges: ['NSE Emerge'],
    faceValue: 10,
    mechanism: 'book built',
  } as any,
};

describe('drhpFacts', () => {
  it('lists every fact the cover pages stated, in order', () => {
    const f = drhpFacts(nexa.details);
    expect(f.map((x) => x.label)).toEqual(['Issue size', 'BRLM', 'Registrar', 'Website', 'Promoters', 'Exchanges', 'Face value', 'Mechanism']);
    expect(f.find((x) => x.label === 'Face value')!.value).toBe('₹10');
    expect(f.find((x) => x.label === 'Mechanism')!.value).toBe('Book built');
    expect(f.find((x) => x.label === 'Website')!.link).toBe('https://nexaindia.com');
  });
  it('leaves out what was not stated and never invents a figure', () => {
    expect(drhpFacts({ brlms: [], promoters: [], exchanges: [] } as any)).toEqual([]);
    expect(drhpFacts(null)).toEqual([]);
  });
  it('links a bare website through https', () => {
    expect(drhpFacts({ brlms: [], promoters: [], exchanges: [], website: 'acme.in' } as any)[0].link).toBe('https://acme.in');
  });
});

describe('drhpEmail', () => {
  it('builds one card per company with the facts, the logo and the draft button', () => {
    const m = drhpEmail([nexa])!;
    expect(m.subject).toBe('IPO pipeline: 1 new DRHP — Nexa India Limited');
    expect(m.html).toContain('Diggi Corporate Advisors Private Limited');
    expect(m.html).toContain('Bigshare Services Private Limited');
    expect(m.html).toContain('NSE Emerge');
    expect(m.html).toContain('<img src="https://newipoapi.finwave.co/api/uploads/abc.png"');
    expect(m.html).toContain('View DRHP');
    expect(m.html).toContain('Not in the catalogue yet');
    expect(m.text).toContain('Registrar: Bigshare Services Private Limited');
    expect(m.text).toContain(DRHP_NOTE);
  });
  it('says plainly when the cover pages could not be read', () => {
    const m = drhpEmail([{ ...nexa, details: null, readError: 'Download failed three times' }])!;
    expect(m.html).toContain('The cover pages could not be read (Download failed three times)');
    expect(m.text).toContain('could not be read');
    expect(m.html).not.toContain('Registrar');
  });
  it('lists each company once and counts them in the subject', () => {
    const two = drhpEmail([nexa, nexa, { ...nexa, company: 'Acme Ltd', board: 'mainboard', kind: 'udrhp' }])!;
    expect(two.subject).toBe('IPO pipeline: 2 new DRHPs — Nexa India Limited, Acme Ltd');
    expect(two.html).toContain('Updated DRHP filed with <b');
    expect(two.html).toContain('SEBI');
  });
  it('escapes what came from the document and links only plain web addresses', () => {
    const m = drhpEmail([{ ...nexa, company: 'A <b>&</b> Co', logoUrl: 'javascript:alert(1)', docUrl: 'javascript:x' }])!;
    expect(m.html).toContain('A &lt;b&gt;&amp;&lt;/b&gt; Co');
    expect(m.html).not.toContain('javascript:');
    expect(m.html).not.toContain('<img');
  });
  it('returns null for nothing to send', () => {
    expect(drhpEmail([])).toBeNull();
  });
});
