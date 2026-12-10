/**
 * Application-number series handed to brokers (2026-12-10).
 *
 * Sir receives big blocks of application numbers from the merchant banker per
 * IPO. Part of a block is ours (the IPO's "PDF Printing" and "Online Apply"
 * series); the rest is given to brokers, who use the numbers in their own
 * software. This module is the arithmetic: what is free, which block a broker
 * gets next, and whether two uses overlap. Pure, so it can be tested; the API
 * holds a lock while it calls `pickBlock` and writes the result.
 *
 * Numbers are compared as integers. A series that starts with a zero keeps its
 * width (`width`) only for display — "0012345" and "12345" are one number.
 */

export type SeriesKind = 'syndicate' | 'resident' | 'shareholder' | 'online';

/** Order on the screen, and the words the operator uses. */
export const SERIES_KINDS: readonly SeriesKind[] = ['syndicate', 'resident', 'shareholder', 'online'] as const;
export const SERIES_KIND_LABEL: Record<SeriesKind, string> = {
  syndicate: 'Syndicate ASBA Form',
  resident: 'Physical Resident Form',
  shareholder: 'Shareholders Form',
  online: 'Online Apply',
};
export const isSeriesKind = (k: unknown): k is SeriesKind => SERIES_KINDS.includes(k as SeriesKind);

export interface NumRange { from: number; to: number }

/** Largest application number we accept: 15 digits stays exact in a double. */
export const SERIES_MAX_DIGITS = 15;

/** "48143001" → 48143001. Digits only (spaces ignored); anything else → null. */
export function parseSeriesNo(v: unknown): number | null {
  const s = String(v ?? '').replace(/\s+/g, '');
  if (!/^\d+$/.test(s) || s.length > SERIES_MAX_DIGITS) return null;
  return Number(s);
}

/** The display width of a series: its digit count when it starts with a zero, else 0 (no padding). */
export function seriesWidth(v: unknown): number {
  const s = String(v ?? '').replace(/\s+/g, '');
  return /^0\d+$/.test(s) ? s.length : 0;
}

/** 12345 with width 7 → "0012345"; width 0 → "12345". */
export function formatSeriesNo(n: number, width = 0): string {
  const s = String(Math.trunc(n));
  return width > s.length ? s.padStart(width, '0') : s;
}

export const rangeCount = (r: NumRange) => r.to - r.from + 1;
export const totalCount = (rs: NumRange[]) => rs.reduce((n, r) => n + rangeCount(r), 0);

/** A valid range: whole numbers, from ≤ to. */
export const validRange = (r: NumRange) =>
  Number.isInteger(r.from) && Number.isInteger(r.to) && r.from >= 0 && r.from <= r.to;

/** Sorted, with touching or overlapping ranges joined. */
export function mergeRanges(rs: NumRange[]): NumRange[] {
  const s = rs.filter(validRange).map((r) => ({ ...r })).sort((a, b) => a.from - b.from);
  const out: NumRange[] = [];
  for (const r of s) {
    const last = out[out.length - 1];
    if (last && r.from <= last.to + 1) last.to = Math.max(last.to, r.to);
    else out.push(r);
  }
  return out;
}

/** `base` minus everything in `taken`. */
export function subtractRanges(base: NumRange[], taken: NumRange[]): NumRange[] {
  const t = mergeRanges(taken);
  const out: NumRange[] = [];
  for (const b of mergeRanges(base)) {
    let cur = b.from;
    for (const x of t) {
      if (x.to < cur || x.from > b.to) continue;
      if (x.from > cur) out.push({ from: cur, to: x.from - 1 });
      cur = Math.max(cur, x.to + 1);
      if (cur > b.to) break;
    }
    if (cur <= b.to) out.push({ from: cur, to: b.to });
  }
  return out;
}

/** The part of `a` that is also in `b`. */
export function intersectRanges(a: NumRange[], b: NumRange[]): NumRange[] {
  const out: NumRange[] = [];
  for (const x of mergeRanges(a)) {
    for (const y of mergeRanges(b)) {
      const from = Math.max(x.from, y.from), to = Math.min(x.to, y.to);
      if (from <= to) out.push({ from, to });
    }
  }
  return mergeRanges(out);
}

export const overlaps = (a: NumRange, b: NumRange) => a.from <= b.to && b.from <= a.to;

/**
 * The next block for a broker: ONE continuous run of `count` numbers, taken
 * from the start of the lowest free gap that is big enough (operator decision,
 * 2026-12-10 — never split one allocation into pieces). Null when no gap is
 * big enough; `largestBlock` then says how many could be given.
 */
export function pickBlock(free: NumRange[], count: number): NumRange | null {
  if (!Number.isInteger(count) || count < 1) return null;
  for (const g of mergeRanges(free)) {
    if (rangeCount(g) >= count) return { from: g.from, to: g.from + count - 1 };
  }
  return null;
}

export const largestBlock = (free: NumRange[]) => mergeRanges(free).reduce((m, g) => Math.max(m, rangeCount(g)), 0);

/**
 * Our own ranges for an IPO, read from its `extra`: every "PDF Printing" row
 * and every "Online Apply" row, whichever partner or form type, live or not.
 * All of them are kept out of what brokers get — a row that is not live today
 * can be switched live tomorrow.
 */
export function ourSeriesRanges(extra: unknown): { label: string; range: NumRange }[] {
  const ex = (extra ?? {}) as any;
  const out: { label: string; range: NumRange }[] = [];
  const add = (rows: unknown, what: string) => {
    if (!Array.isArray(rows)) return;
    for (const r of rows) {
      const from = parseSeriesNo(r?.from);
      if (from === null) continue;
      // A row with no "to" is OPEN-ENDED: our allocator (nextSeriesNumber) keeps
      // counting upwards with no limit, so everything from `from` on is ours.
      const toRaw = parseSeriesNo(r?.to);
      const to = toRaw ?? Number.MAX_SAFE_INTEGER;
      if (to < from) continue;
      const kind = r?.kind ? ` · ${r.kind}` : '';
      const open = toRaw === null ? ' (no end set)' : '';
      out.push({ label: `${what}${kind} — ${String(r?.member ?? '').trim() || 'no member'}${open}`, range: { from, to } });
    }
  };
  add(ex.pdfSeries, 'Our printing');
  add(ex.onlineSeries, 'Our online');
  return out;
}

export interface StockRow { id: string; member: string; kind: string; from: number; to: number; width?: number }
export interface GivenRow { id: string; from: number; to: number; status: string; returnedToPool?: boolean }

/** A given block still holds its numbers unless it was cancelled AND returned to the pool. */
export const blockHolds = (g: GivenRow) => g.status !== 'cancelled' || !g.returnedToPool;

/** What is free inside one stock row: the row, minus our ranges, minus every block still held. */
export function freeInStock(stock: NumRange, ours: NumRange[], given: GivenRow[]): NumRange[] {
  return subtractRanges([stock], [...ours, ...given.filter(blockHolds)]);
}

export interface StockSummary {
  id: string;
  total: number;
  ours: number;
  given: number;
  free: number;
  largestFree: number;
  nextFrom: number | null;
}

/** Per stock row: how many numbers it has, how many are ours, given to brokers, and free. */
export function stockSummary(stock: StockRow[], ours: NumRange[], given: GivenRow[]): StockSummary[] {
  const held = given.filter(blockHolds);
  return stock.map((s) => {
    const r = [{ from: s.from, to: s.to }];
    const oursIn = intersectRanges(r, ours);
    const givenIn = subtractRanges(intersectRanges(r, held), oursIn);
    const free = freeInStock(r[0], ours, given);
    return {
      id: s.id,
      total: rangeCount(r[0]),
      ours: totalCount(oursIn),
      given: totalCount(givenIn),
      free: totalCount(free),
      largestFree: largestBlock(free),
      nextFrom: free.length ? free[0].from : null,
    };
  });
}

/**
 * Our own ranges that run into a block a broker still holds. This happens when
 * someone edits the IPO's printing or online series AFTER blocks were given:
 * our forms would then reuse numbers a broker already has.
 */
export function seriesConflicts(extra: unknown, given: (GivenRow & { label?: string })[]): { ours: string; given: string; range: NumRange }[] {
  const out: { ours: string; given: string; range: NumRange }[] = [];
  for (const o of ourSeriesRanges(extra)) {
    for (const g of given.filter(blockHolds)) {
      const from = Math.max(o.range.from, g.from), to = Math.min(o.range.to, g.to);
      if (from <= to) out.push({ ours: o.label, given: g.label ?? g.id, range: { from, to } });
    }
  }
  return out;
}

/** Split "a@x.com, b@y.com; c@z.com" into trimmed addresses (empty parts dropped). */
export function splitEmails(v: unknown): string[] {
  return String(v ?? '').split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
}
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const isEmail = (s: string) => EMAIL_RE.test(s);
/** The addresses in `v` that are not valid email addresses. */
export const badEmails = (v: unknown) => splitEmails(v).filter((e) => !isEmail(e));
