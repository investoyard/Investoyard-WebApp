/**
 * "Fill IPO from RHP" (Sir, 2026-12-11) — the pure half.
 *
 * When an RHP is read for a company already in the catalogue, the operator can
 * copy what it states into the IPO: but ONLY into fields the IPO has empty.
 * Nothing the team typed is ever overwritten. A field where the IPO and the RHP
 * disagree is listed as "differs" so someone can check it; it is not changed.
 *
 * Deliberately NOT filled: the Fresh / OFS legs and the issue size. The size
 * lives in two places (the column and `extra.issueSizeCr`) that must agree, and
 * a leg in rupees against one in shares cannot be compared without a price, so
 * those stay with the IPO form.
 */
import type { PipelineDetails } from '@investoyard/shared-types';
import { normCompany } from './catalogue-draft';

/** What the IPO holds today, as plain values. Dates YYYY-MM-DD. */
export interface IpoFillTarget {
  openDate: string | null;
  closeDate: string | null;
  /** extra.anchorDate (the form's datetime-local, or a bare date) */
  anchorDate: string | null;
  priceBandMin: number | null;
  priceBandMax: number | null;
  lotSize: number | null;
  registrar: string | null;
  leads: string[];
  faceValue: number | null;
  mechanism: string | null;
  employeeDiscount: number | null;
  website: string | null;
  promoters: string | null;
}

export type FillKey =
  | 'openDate' | 'closeDate' | 'anchorDate' | 'priceBand' | 'lotSize' | 'employeeDiscount'
  | 'registrar' | 'leads' | 'faceValue' | 'mechanism' | 'website' | 'promoters';

export type FillState = 'fill' | 'same' | 'differs';

export interface FillRow {
  key: FillKey;
  label: string;
  /** what the IPO shows now ('' when empty) */
  ipo: string;
  /** what the RHP states */
  rhp: string;
  state: FillState;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (d: string) => {
  const [y, m, dd] = d.slice(0, 10).split('-').map(Number);
  return y && m && dd ? `${dd} ${MONTHS[m - 1]} ${y}` : d;
};
const bandText = (min: number, max: number) => (min === max ? `₹${max}` : `₹${min} – ₹${max}`);
const mechText = (m: string) => (/fixed/i.test(m) ? 'Fixed price' : 'Book built');
const urlKey = (u: string) => u.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
/** A list of names as a set, however it is written: "A and B." = "A, B" = "B & A". */
const namesKey = (s: string) => [...new Set(s.split(/,|;|&|\band\b/i).map(normCompany).filter(Boolean))].sort().join('|');

/** One row per fact the RHP states, in the order the panel shows them. */
export function fillPlan(ipo: IpoFillTarget, d: PipelineDetails | null | undefined): FillRow[] {
  if (!d) return [];
  const rows: FillRow[] = [];
  const add = (key: FillKey, label: string, ipoText: string, rhpText: string, same: boolean) =>
    rows.push({ key, label, ipo: ipoText, rhp: rhpText, state: !ipoText ? 'fill' : same ? 'same' : 'differs' });

  if (d.openDate) add('openDate', 'Opens', ipo.openDate ? dayText(ipo.openDate) : '', dayText(d.openDate), ipo.openDate?.slice(0, 10) === d.openDate);
  if (d.closeDate) add('closeDate', 'Closes', ipo.closeDate ? dayText(ipo.closeDate) : '', dayText(d.closeDate), ipo.closeDate?.slice(0, 10) === d.closeDate);
  if (d.anchorDate) add('anchorDate', 'Anchor bid', ipo.anchorDate ? dayText(ipo.anchorDate) : '', dayText(d.anchorDate), ipo.anchorDate?.slice(0, 10) === d.anchorDate);
  if (d.priceBand) {
    const has = ipo.priceBandMin != null || ipo.priceBandMax != null;
    const lo = ipo.priceBandMin ?? ipo.priceBandMax, hi = ipo.priceBandMax ?? ipo.priceBandMin;
    add('priceBand', d.priceBand.min === d.priceBand.max ? 'Issue price' : 'Price band', has ? bandText(lo!, hi!) : '', bandText(d.priceBand.min, d.priceBand.max),
      lo === d.priceBand.min && hi === d.priceBand.max);
  }
  if (d.lotSize) add('lotSize', 'Lot size', ipo.lotSize ? `${ipo.lotSize} shares` : '', `${d.lotSize} shares`, ipo.lotSize === d.lotSize);
  if (d.employeeDiscount) add('employeeDiscount', 'Employee discount', ipo.employeeDiscount ? `₹${ipo.employeeDiscount}` : '', `₹${d.employeeDiscount}`, ipo.employeeDiscount === d.employeeDiscount);
  if (d.registrar) add('registrar', 'Registrar', ipo.registrar ?? '', d.registrar, !!ipo.registrar && normCompany(ipo.registrar) === normCompany(d.registrar));
  if (d.brlms?.length) {
    const a = [...new Set(ipo.leads.map(normCompany))].sort().join('|');
    const b = [...new Set(d.brlms.map(normCompany))].sort().join('|');
    add('leads', 'BRLMs', ipo.leads.join(', '), d.brlms.join(', '), a === b);
  }
  if (d.faceValue) add('faceValue', 'Face value', ipo.faceValue ? `₹${ipo.faceValue}` : '', `₹${d.faceValue}`, ipo.faceValue === d.faceValue);
  if (d.mechanism) add('mechanism', 'Mechanism', ipo.mechanism ? mechText(ipo.mechanism) : '', mechText(d.mechanism), !!ipo.mechanism && mechText(ipo.mechanism) === mechText(d.mechanism));
  if (d.website) add('website', 'Website', ipo.website ?? '', d.website, !!ipo.website && urlKey(ipo.website) === urlKey(d.website));
  if (d.promoters?.length) {
    const text = d.promoters.join(', ');
    add('promoters', 'Promoters', ipo.promoters ?? '', text, !!ipo.promoters && namesKey(ipo.promoters) === namesKey(text));
  }
  return rows;
}
