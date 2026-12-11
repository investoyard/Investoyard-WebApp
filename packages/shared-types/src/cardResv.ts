/**
 * An IPO summary card prints each category's share as a percentage of the WHOLE
 * issue. The IPO form stores the split as a percentage of the NET offer: the
 * issue less its reserved quotas (employee, shareholder, policyholder, market
 * maker), which come off the top first.
 *
 * On an issue with an employee quota the two disagree, and taking the card's
 * figures as they are put the split on the wrong base. ATOMBERG (2026-12-11)
 * was saved as QIB 74.75 / HNI 9.97 / Retail 9.97 where the offer is
 * 75 / 10 / 5 / 10 of the net offer, so every count derived from it was short
 * and the anchor deducted later did not line up with the published QIB.
 *
 * The four category percentages of a card add up to 100 less the reserved
 * quotas, so dividing each by their sum puts them on the net base without
 * needing the issue's totals. The card rounds to 2 dp, so the result is
 * snapped to a standard ICDR split when every figure is within 0.1 of it.
 */

export type CardResv = { qib?: number; hni?: number; hni2?: number; retail?: number };

const KEYS = ['qib', 'hni', 'hni2', 'retail'] as const;

/** Standard splits of the net offer: ICDR 6(1) and 6(2). */
const STANDARD: Required<CardResv>[] = [
  { qib: 50, hni: 10, hni2: 5, retail: 35 },
  { qib: 75, hni: 10, hni2: 5, retail: 10 },
];

export type CardResvNet = { resv: CardResv; rescaled: boolean; snapped: boolean; sum: number };

export function cardResvToNet(resv: CardResv | undefined | null): CardResvNet {
  const src: CardResv = { ...(resv || {}) };
  const present = KEYS.filter((k) => Number(src[k]) > 0);
  const sum = present.reduce((s, k) => s + Number(src[k]), 0);
  // Only when all four categories are stated and they fall short of 100 by
  // what a reserved quota plausibly takes. Anything else is left as read.
  if (present.length !== 4 || !(sum > 80 && sum < 99.995)) {
    return { resv: src, rescaled: false, snapped: false, sum };
  }
  const scaled: CardResv = {};
  for (const k of KEYS) scaled[k] = Math.round((Number(src[k]) * 10000) / sum) / 100;
  const std = STANDARD.find((s) => KEYS.every((k) => Math.abs(Number(scaled[k]) - s[k]) <= 0.1));
  if (std) return { resv: { ...std }, rescaled: true, snapped: true, sum };
  return { resv: scaled, rescaled: true, snapped: false, sum };
}
