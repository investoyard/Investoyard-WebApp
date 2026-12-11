/**
 * "Add to IPO catalogue" from the pipeline (2026-12-09) — the pure half.
 *
 * Operator decision: no "show in Upcoming" tick box (an IPO without dates would
 * leak into the IPO lists, the stage engine and partner feeds); instead a button
 * that creates the IPO HIDDEN, prefilled from the DRHP, linked to the pipeline
 * record, for the operator to complete and publish like an Excel-imported row.
 *
 * Nothing here is guessed: a leg the document states in rupees goes in as an
 * amount, one stated in shares as shares; a figure it does not state is left out.
 */
import type { PipelineDetails, PipelineLeg } from '@investoyard/shared-types';

/** "Gujarat Victory Forgings Limited" → "gujarat victory forgings" — for matching names across spellings. */
export function normCompany(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[().,'’"\-/]/g, ' ')
    .replace(/\b(private|pvt|limited|ltd|llp|the|india|co|company)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Each wanted name against the master: the master's own spelling when one matches, else unmatched. */
export function matchMaster(wanted: string[], master: string[]): { name: string; master: string | null }[] {
  const byKey = new Map(master.map((m) => [normCompany(m), m]));
  return wanted.map((name) => ({ name, master: byKey.get(normCompany(name)) ?? null }));
}

const SKIP = new Set(['LIMITED', 'LTD', 'PRIVATE', 'PVT', 'THE', 'AND', 'OF', 'INDIA', 'INDUSTRIES', 'COMPANY', 'CO']);

/**
 * A symbol to suggest (the operator can change it): the first meaningful word,
 * topped up with the next ones, 2–10 uppercase letters/digits, made unique
 * against `taken` with a trailing digit. The exchange's real symbol arrives
 * with the RHP; this is a placeholder the form lets them edit.
 */
export function suggestSymbol(company: string, taken: Set<string>): string {
  const words = String(company ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const useful = words.filter((w) => !SKIP.has(w));
  const parts = useful.length ? useful : words;
  let base = '';
  for (const w of parts) {
    if (!base) base = w.slice(0, 10);
    else if (base.length < 4) base = (base + w).slice(0, 10);
    else break;
  }
  if (base.length < 2) base = (base + 'IPO').slice(0, 10);
  if (!taken.has(base)) return base;
  for (let i = 2; i < 100; i++) {
    const s = `${base.slice(0, 10 - String(i).length)}${i}`;
    if (!taken.has(s)) return s;
  }
  return base;
}

/** A leg as the IPO form stores it: rupees win (as ₹ crore, basis 'amount'), else shares. */
export function formLeg(l?: PipelineLeg): { basis: 'amount' | 'shares'; value: number } | undefined {
  if (l?.crore) return { basis: 'amount', value: l.crore };
  if (l?.shares) return { basis: 'shares', value: l.shares };
  return undefined;
}

/** The `extra` keys the IPO form reads, from what the DRHP states. */
export function draftExtra(d: PipelineDetails | null | undefined, leads: string[], pipelineId: string): Record<string, unknown> {
  const extra: Record<string, unknown> = { pipelineId, leads };
  if (!d) return extra;
  const fresh = formLeg(d.fresh);
  const ofs = formLeg(d.ofs);
  if (fresh) extra.fresh = fresh;
  if (ofs) extra.ofs = ofs;
  if (d.faceValue) extra.faceValue = String(d.faceValue);
  if (d.mechanism) extra.mechanism = d.mechanism === 'fixed price' ? 'fixed_price' : 'book_built';
  if (d.website) extra.companyWebsite = d.website;
  if (d.promoters?.length) extra.companyPromoter = d.promoters.join(', ');
  const cr = issueSizeCrOf(d);
  if (cr) extra.issueSizeCr = String(cr);
  // From an RHP (2026-12-11): the form's datetime-local fields, at the SEBI hours
  // the form itself defaults to; the date columns are set alongside by the caller.
  if (d.anchorDate) extra.anchorDate = `${d.anchorDate}T10:00`;
  if (d.openDate) extra.openDate = `${d.openDate}T10:00`;
  if (d.closeDate) extra.closeDate = `${d.closeDate}T17:00`;
  if (d.employeeDiscount) extra.employeeDiscount = String(d.employeeDiscount);
  return extra;
}

/** A date-only IPO column as the API stores it: UTC midnight of the IST date. */
export const dateColumn = (ymd: string | undefined | null) => (ymd ? new Date(`${ymd}T00:00:00Z`) : null);

/** The total in ₹ crore, only when the document states rupees for the whole offer. */
export function issueSizeCrOf(d: PipelineDetails | null | undefined): number | null {
  if (!d) return null;
  if (d.total?.crore) return d.total.crore;
  const f = d.fresh, o = d.ofs;
  if (f?.crore && o?.crore) return Math.round((f.crore + o.crore) * 100) / 100;
  if (f?.crore && !o) return f.crore;
  if (o?.crore && !f) return o.crore;
  return null;
}

/** Exchanges as the catalogue stores them; the board's usual venue when the document said nothing. */
export function draftExchanges(d: PipelineDetails | null | undefined, board: string): string[] {
  if (d?.exchanges?.length) return d.exchanges;
  return board === 'sme' ? ['NSE Emerge'] : ['NSE', 'BSE'];
}
