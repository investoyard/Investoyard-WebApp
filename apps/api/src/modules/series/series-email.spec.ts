import { ipoFacts, seriesEmail } from './series-email';

const IPO = {
  name: 'Fibe Limited', symbol: 'FIBE', type: 'mainboard', exchanges: ['NSE', 'BSE'],
  openDate: '2026-12-10', closeDate: '2026-12-14', priceBandMin: 285, priceBandMax: 300, lotSize: 50,
};

describe('series email', () => {
  it('states the range with its type, and the IPO basics', () => {
    const m = seriesEmail({
      brokerName: 'Alpha Shares', contactPerson: 'Ravi',
      ipo: IPO, blocks: [{ kind: 'syndicate', member: 'Dam Capital Advisors Limited', from: 48530001, to: 48530500, width: 0, count: 500 }],
    });
    expect(m.subject).toBe('Application numbers for Fibe Limited (FIBE) — 500 numbers');
    expect(m.text).toContain('Dear Ravi,');
    expect(m.text).toContain('Syndicate ASBA Form: 48530001 to 48530500 (500 numbers)');
    expect(m.text).toContain('Issue dates: 10 Dec 2026 – 14 Dec 2026');
    expect(m.text).toContain('Price: ₹285 – ₹300');
    expect(m.text).not.toContain('Syndicate member');
    expect(m.html).not.toContain('Dam Capital');
    expect(m.html).toContain('48530500');
  });
  it('keeps the leading zeros of a series that has them', () => {
    const m = seriesEmail({ brokerName: 'B', ipo: IPO, blocks: [{ kind: 'online', member: 'M', from: 12345, to: 12350, width: 7, count: 6 }] });
    expect(m.text).toContain('Online Apply: 0012345 to 0012350 (6 numbers)');
  });
  it('leaves out what the IPO does not carry, never guesses it', () => {
    const f = ipoFacts({ ...IPO, openDate: null, closeDate: null, priceBandMax: null, priceBandMin: null, lotSize: null, exchanges: [] });
    expect(f.map(([k]) => k)).toEqual(['IPO', 'Board']);
  });
  it('escapes names in the HTML', () => {
    const m = seriesEmail({ brokerName: '<b>X</b>', ipo: IPO, blocks: [{ kind: 'syndicate', member: 'M', from: 1, to: 2, width: 0, count: 2 }], note: 'A&B <i>' });
    expect(m.html).not.toContain('<b>X</b>');
    expect(m.html).toContain('A&amp;B &lt;i&gt;');
  });
  it('lists several form types in one email, with the total in the subject', () => {
    const m = seriesEmail({
      brokerName: 'Alpha Shares', ipo: IPO,
      blocks: [
        { kind: 'syndicate', member: 'M', from: 100, to: 599, width: 0, count: 500 },
        { kind: 'resident', member: 'M', from: 900, to: 1099, width: 0, count: 200 },
        { kind: 'online', member: 'M', from: 5000, to: 5299, width: 0, count: 300 },
      ],
    });
    expect(m.subject).toBe('Application numbers for Fibe Limited (FIBE) — 1,000 numbers');
    expect(m.text).toContain('Syndicate ASBA Form: 100 to 599 (500 numbers)');
    expect(m.text).toContain('Physical Resident Form: 900 to 1099 (200 numbers)');
    expect(m.text).toContain('Online Apply: 5000 to 5299 (300 numbers)');
  });
  it('uses the operator subject when given, the standard one when blank', () => {
    const b = [{ kind: 'syndicate', member: 'M', from: 1, to: 2, width: 0, count: 2 }];
    expect(seriesEmail({ brokerName: 'B', ipo: IPO, blocks: b, subject: '  FIBE numbers for you ' }).subject).toBe('FIBE numbers for you');
    expect(seriesEmail({ brokerName: 'B', ipo: IPO, blocks: b, subject: '  ' }).subject).toMatch(/^Application numbers for/);
  });
});
