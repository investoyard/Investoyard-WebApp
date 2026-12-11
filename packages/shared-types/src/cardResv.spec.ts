import { cardResvToNet } from './cardResv';

describe('cardResvToNet', () => {
  it('ATOMBERG as the card gave it (whole-issue basis) becomes 75/10/5/10 of the net offer', () => {
    const r = cardResvToNet({ qib: 74.75, hni: 9.97, hni2: 4.98, retail: 9.97 });
    expect(r.rescaled).toBe(true);
    expect(r.snapped).toBe(true);
    expect(r.resv).toEqual({ qib: 75, hni: 10, hni2: 5, retail: 10 });
  });

  it('PRISMOYO 74.98 with a tiny employee quota snaps to 75', () => {
    const r = cardResvToNet({ qib: 74.98, hni: 10, hni2: 5, retail: 10 });
    expect(r.resv).toEqual({ qib: 75, hni: 10, hni2: 5, retail: 10 });
  });

  it('a split that already adds to 100 is left exactly as read', () => {
    const r = cardResvToNet({ qib: 50, hni: 10, hni2: 5, retail: 35 });
    expect(r.rescaled).toBe(false);
    expect(r.resv).toEqual({ qib: 50, hni: 10, hni2: 5, retail: 35 });
  });

  it('a non-standard split is rescaled to sum to 100 but not snapped', () => {
    const r = cardResvToNet({ qib: 20, hni: 18, hni2: 9, retail: 48 });
    expect(r.rescaled).toBe(true);
    expect(r.snapped).toBe(false);
    const s = Number(r.resv.qib) + Number(r.resv.hni) + Number(r.resv.hni2) + Number(r.resv.retail);
    expect(Math.abs(s - 100)).toBeLessThan(0.02);
  });

  it('a missing category or an implausible sum leaves the figures alone', () => {
    expect(cardResvToNet({ qib: 50, hni: 10, retail: 35 }).rescaled).toBe(false);
    expect(cardResvToNet({ qib: 30, hni: 10, hni2: 5, retail: 10 }).rescaled).toBe(false);
    expect(cardResvToNet(undefined).rescaled).toBe(false);
  });
});
