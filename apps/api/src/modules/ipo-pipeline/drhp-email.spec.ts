import { drhpEmail, drhpFacts, offerCountText, DRHP_NOTE, type DrhpItem } from './drhp-email';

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

describe('RHPs in the same email (2026-12-11)', () => {
  const rhp: DrhpItem = {
    ...nexa, company: 'Atlas Rail Limited', board: 'mainboard', kind: 'rhp', ipoSymbol: 'ATLAS',
    details: {
      brlms: ['Axis Capital Limited'], promoters: [], exchanges: ['BSE', 'NSE'],
      anchorDate: '2026-12-14', openDate: '2026-12-15', closeDate: '2026-12-17',
      priceBand: { min: 254, max: 268 }, lotSize: 55, employeeDiscount: 12,
    } as any,
  };
  it('counts DRHPs and RHPs separately', () => {
    expect(offerCountText([{ kind: 'drhp' }])).toBe('1 new DRHP');
    expect(offerCountText([{ kind: 'drhp' }, { kind: 'udrhp' }, { kind: 'rhp' }])).toBe('2 new DRHPs and 1 new RHP');
    expect(offerCountText([{ kind: 'rhp' }, { kind: 'rhp' }])).toBe('2 new RHPs');
  });
  it('shows the RHP dates, price band, lot and discount', () => {
    const f = drhpFacts(rhp.details);
    expect(f.slice(0, 5).map((x) => [x.label, x.value])).toEqual([
      ['Price band', '₹254 – ₹268'], ['Lot size', '55 shares'], ['Anchor bid', '14 Dec 2026'], ['Opens', '15 Dec 2026'], ['Closes', '17 Dec 2026'],
    ]);
    expect(f.find((x) => x.label === 'Employee discount')!.value).toBe('₹12 per share');
  });
  it('labels the card RHP and names both kinds in the subject', () => {
    const m = drhpEmail([nexa, rhp])!;
    expect(m.subject).toBe('IPO pipeline: 1 new DRHP and 1 new RHP — Nexa India Limited, Atlas Rail Limited');
    expect(m.html).toContain('RHP filed with <b');
    expect(m.html).toContain('View RHP');
    expect(m.html).toContain('In the catalogue as ATLAS');
    expect(m.html).toContain('15 Dec 2026');
  });
});
