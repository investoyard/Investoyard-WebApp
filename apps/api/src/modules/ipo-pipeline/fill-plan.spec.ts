import { fillPlan, type IpoFillTarget } from './fill-plan';

const empty: IpoFillTarget = {
  openDate: null, closeDate: null, anchorDate: null, priceBandMin: null, priceBandMax: null, lotSize: null,
  registrar: null, leads: [], faceValue: null, mechanism: null, employeeDiscount: null, website: null, promoters: null,
};
const rhp: any = {
  brlms: ['Axis Capital Limited', 'ICICI Securities Limited'], promoters: ['Mr A Shah'], exchanges: ['BSE', 'NSE'],
  registrar: 'KFin Technologies Limited', website: 'https://www.atlasrail.in', faceValue: 2, mechanism: 'book built',
  anchorDate: '2026-12-14', openDate: '2026-12-15', closeDate: '2026-12-17', priceBand: { min: 254, max: 268 }, lotSize: 55, employeeDiscount: 12,
};

describe('fillPlan', () => {
  it('marks every stated fact "fill" on an empty IPO', () => {
    const p = fillPlan(empty, rhp);
    expect(p.map((r) => r.key)).toEqual(['openDate', 'closeDate', 'anchorDate', 'priceBand', 'lotSize', 'employeeDiscount', 'registrar', 'leads', 'faceValue', 'mechanism', 'website', 'promoters']);
    expect(p.every((r) => r.state === 'fill')).toBe(true);
    expect(p.find((r) => r.key === 'priceBand')!.rhp).toBe('₹254 – ₹268');
    expect(p.find((r) => r.key === 'openDate')!.rhp).toBe('15 Dec 2026');
  });
  it('says "same" where the IPO already agrees, ignoring spelling and the time on a date', () => {
    const p = fillPlan({
      ...empty, openDate: '2026-12-15', anchorDate: '2026-12-14T10:00', priceBandMin: 254, priceBandMax: 268, lotSize: 55,
      registrar: 'KFIN TECHNOLOGIES LTD', leads: ['ICICI Securities Ltd', 'Axis Capital Limited'], website: 'atlasrail.in/', mechanism: 'book_built',
    }, rhp);
    const st = Object.fromEntries(p.map((r) => [r.key, r.state]));
    expect(st).toMatchObject({ openDate: 'same', anchorDate: 'same', priceBand: 'same', lotSize: 'same', registrar: 'same', leads: 'same', website: 'same', mechanism: 'same', closeDate: 'fill' });
  });
  it('flags a disagreement and never proposes to overwrite it', () => {
    const p = fillPlan({ ...empty, openDate: '2026-12-16', priceBandMin: 250, priceBandMax: 268, lotSize: 50 }, rhp);
    const st = Object.fromEntries(p.map((r) => [r.key, r.state]));
    expect(st).toMatchObject({ openDate: 'differs', priceBand: 'differs', lotSize: 'differs' });
    expect(p.find((r) => r.key === 'openDate')!.ipo).toBe('16 Dec 2026');
  });
  it('compares promoters as names, not wording (real ATOMBERG case)', () => {
    const d: any = { brlms: [], exchanges: [], promoters: ['Manoj Kumar Meena', 'Sibabrata Das'] };
    expect(fillPlan({ ...empty, promoters: 'Manoj Kumar Meena and Sibabrata Das.' }, d)[0].state).toBe('same');
    expect(fillPlan({ ...empty, promoters: 'Manoj Kumar Meena' }, d)[0].state).toBe('differs');
  });
  it('lists only what the RHP states', () => {
    expect(fillPlan(empty, { brlms: [], promoters: [], exchanges: [] } as any)).toEqual([]);
    expect(fillPlan(empty, null)).toEqual([]);
  });
  it('calls a single price an issue price', () => {
    const p = fillPlan(empty, { brlms: [], promoters: [], exchanges: [], priceBand: { min: 100, max: 100 } } as any);
    expect(p[0]).toMatchObject({ label: 'Issue price', rhp: '₹100' });
  });
});
