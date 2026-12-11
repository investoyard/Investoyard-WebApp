/**
 * IPO Campaign Module — template checks and preview (step 2, 2026-12-11).
 *
 * Every template version is checked automatically before it can be approved,
 * and compliance ticks a checklist on top. Shared so the API (which refuses an
 * approval that fails) and the admin screen (which shows the results) apply
 * the same rules.
 */
import { xLength } from './campaign';

/** Every placeholder a template may use, with a label and a sample value for previews. */
export const CAMPAIGN_PLACEHOLDERS: Record<string, { label: string; sample: string }> = {
  company: { label: 'Company short name', sample: 'Social Worth Technologies' },
  legal_name: { label: 'Company legal name', sample: 'Social Worth Technologies Limited' },
  company_tag: { label: 'Company name for hashtags', sample: 'SocialWorth' },
  price_band: { label: 'Price band', sample: '170–179' },
  lot_size: { label: 'Lot size (shares)', sample: '83' },
  min_bid: { label: 'Minimum bid (shares; 2 lots on SME)', sample: '83' },
  min_inv: { label: 'Minimum investment at the upper band', sample: '14,857' },
  issue_size: { label: 'Issue size', sample: '₹1,418.81 Cr' },
  open_date: { label: 'Open date', sample: '10 Dec (Wed)' },
  close_date: { label: 'Close date', sample: '14 Dec (Mon)' },
  close_time: { label: 'Close time', sample: '5:00 PM' },
  upi_cutoff: { label: 'UPI mandate cut-off', sample: '5:00 PM, 14 Dec' },
  allot_date: { label: 'Allotment date', sample: '15 Dec (Tue)' },
  credit_date: { label: 'Refund / demat credit date', sample: '16 Dec (Wed)' },
  listing_date: { label: 'Listing date', sample: '17 Dec (Thu)' },
  exchanges: { label: 'Listing exchanges', sample: 'NSE and BSE' },
  source_exchange: { label: 'Source of subscription figures', sample: 'NSE and BSE' },
  listing_exchange: { label: 'Exchange for the listing price', sample: 'NSE' },
  issue_price: { label: 'Final issue price', sample: '179' },
  listing_price: { label: 'Listing price', sample: '196.50' },
  registrar: { label: 'Registrar', sample: 'KFin Technologies' },
  registrar_link: { label: 'Registrar allotment link', sample: 'https://ipostatus.kfintech.com/' },
  rhp_date: { label: 'RHP date', sample: '4 Dec 2026' },
  about: { label: 'About the company (from the IPO)', sample: 'Social Worth Technologies runs Fibe, a consumer lending platform offering personal loans through its app.' },
  highlights: { label: 'Three highlights, one per line', sample: '• Loans disbursed up 38% in FY26\n• 1.2 crore registered users\n• Lending through regulated partners' },
  highlights_gu: { label: 'Three highlights in Gujarati', sample: '• FY26 માં loan disbursal 38% વધ્યું\n• 1.2 કરોડ registered users\n• Regulated partners મારફતે lending' },
  highlights_short: { label: 'Highlights, short (X)', sample: '• Disbursals up 38% in FY26\n• 1.2 crore users' },
  h1: { label: 'Highlight 1', sample: 'Disbursals up 38% in FY26' },
  h2: { label: 'Highlight 2', sample: '1.2 crore registered users' },
  h3: { label: 'Highlight 3', sample: 'Regulated lending partners' },
  day_no: { label: 'Bid day number', sample: '2' },
  asof: { label: 'Time of the figures', sample: '1:00 PM, 11 Dec' },
  total_x: { label: 'Overall subscription', sample: '1.85' },
  retail_x: { label: 'Retail subscription', sample: '2.10' },
  nii_x: { label: 'NII subscription', sample: '0.95' },
  qib_x: { label: 'QIB subscription', sample: '2.40' },
  category: { label: 'Category (milestone)', sample: 'Retail' },
  category_x: { label: 'Category subscription (milestone)', sample: '1.02' },
  milestone_text: { label: 'Milestone wording', sample: 'fully subscribed (1x)' },
  milestone_text_gu: { label: 'Milestone wording in Gujarati', sample: 'પૂરેપૂરો subscribe થયો (1x)' },
  milestone_title: { label: 'Milestone image headline', sample: 'Fully Subscribed' },
  days_text: { label: 'Countdown wording', sample: 'opens in 3 days' },
  days_text_gu: { label: 'Countdown wording in Gujarati', sample: '3 દિવસમાં ઓપન થશે' },
  days_text_title: { label: 'Countdown image line', sample: 'Opens in 3 Days' },
  filing_text: { label: 'DRHP / SEBI event wording', sample: "has received SEBI's observations on its DRHP" },
  filing_text_gu: { label: 'DRHP / SEBI event wording in Gujarati', sample: 'ને DRHP પર SEBI ના observations મળ્યા છે' },
  filing_short: { label: 'DRHP / SEBI event, short', sample: 'SEBI observations received' },
  filing_date: { label: 'DRHP / SEBI event date', sample: '2 Dec 2026' },
  brand_link: { label: 'Link to the IPO page', sample: 'https://investoyard.com/ipos/FIBE/' },
};

/** The shared lines a template may name; their text comes from the `_shared` template. */
export const CAMPAIGN_SHARED_KEYS = [
  'risk_en', 'risk_gu', 'risk_x', 'brand_disclaimer', 'brand_disclaimer_gu', 'brand_cta', 'brand_cta_gu',
  'ghost_cta', 'ghost_cta_gu', 'footer_brand', 'footer_ghost', 'hashtags_brand', 'hashtags_ghost',
] as const;
/** Lists in the `_shared` template, edited one entry per line. */
export const CAMPAIGN_SHARED_LISTS = ['banned_en', 'banned_gu'] as const;

/** What compliance confirms before approving a version (from the original plan's checklist). */
export const CAMPAIGN_TEMPLATE_CHECKLIST: { key: string; label: string }[] = [
  { key: 'no_returns', label: 'No promise or hint of returns or listing gains' },
  { key: 'no_gmp', label: 'No grey market premium (GMP) or unofficial figures' },
  { key: 'no_advice', label: 'No buy or apply recommendation or rating; facts only' },
  { key: 'sourced', label: 'Every figure comes from the RHP, exchange or registrar, with a date or time for live data' },
  { key: 'risk_disclaimer', label: 'Risk line on every text, and the disclaimer on Brand texts' },
  { key: 'ghost_clean', label: 'Ghost texts carry nothing that identifies Investoyard or Safal Capital' },
  { key: 'brand_kit', label: "The issuer's name and logo used as its brand kit allows" },
];

export interface TemplateCheckResult { errors: string[]; warnings: string[] }

const TEXT_KEYS = ['en_long', 'en_short', 'gu_short', 'x_en'] as const;
const GHOST_FORBIDDEN = /investoyard|safal|\{brand_(cta|cta_gu|link|disclaimer|disclaimer_gu)\}|\{hashtags_brand\}/i;

/** Fill a text with sample values, shared lines first (they can contain {brand_link}). */
export function fillCampaignSample(text: string, shared: Record<string, unknown> = {}): string {
  const one = (t: string) => t.replace(/\{([a-z0-9_]+)\}/g, (m, k) => {
    if (typeof shared[k] === 'string') return shared[k] as string;
    if (CAMPAIGN_PLACEHOLDERS[k]) return CAMPAIGN_PLACEHOLDERS[k].sample;
    return m;
  });
  return one(one(String(text ?? '')));
}

const words = (text: string, list: unknown): string[] => {
  if (!Array.isArray(list)) return [];
  const low = text.toLowerCase();
  return list.map(String).filter((w) => w.trim() && low.includes(w.trim().toLowerCase()));
};

/**
 * Automatic checks on one template version. `errors` block approval;
 * `warnings` are shown and do not. `shared` is the shared-lines content used
 * for banned words and for filling the X length check.
 */
export function campaignTemplateChecks(stageKey: string, content: any, shared: Record<string, unknown> = {}): TemplateCheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!content || typeof content !== 'object') return { errors: ['The template has no content.'], warnings };

  if (stageKey === '_shared') {
    for (const k of CAMPAIGN_SHARED_KEYS) {
      if (typeof content[k] !== 'string' || !content[k].trim()) errors.push(`Shared line "${k}" is empty.`);
    }
    for (const k of CAMPAIGN_SHARED_LISTS) if (!Array.isArray(content[k])) errors.push(`"${k}" must be a list.`);
    if (typeof content.risk_x === 'string' && content.risk_x.length > 80) warnings.push(`The short X risk line is ${content.risk_x.length} characters; it leaves little room on X.`);
    if (/investoyard|safal/i.test(`${content.ghost_cta ?? ''} ${content.ghost_cta_gu ?? ''} ${content.footer_ghost ?? ''} ${content.hashtags_ghost ?? ''}`)) {
      errors.push('A Ghost line names Investoyard or Safal Capital.');
    }
    return { errors, warnings };
  }

  const known = new Set([...Object.keys(CAMPAIGN_PLACEHOLDERS), ...CAMPAIGN_SHARED_KEYS]);
  for (const mode of ['brand', 'ghost'] as const) {
    const m = content[mode];
    if (!m) continue;
    const M = mode === 'brand' ? 'Brand' : 'Ghost';
    for (const k of TEXT_KEYS) {
      const t = m[k];
      if (t == null) continue;
      if (typeof t !== 'string' || !t.trim()) { errors.push(`${M} ${k} is empty.`); continue; }
      const gu = k.startsWith('gu');
      const x = k === 'x_en';
      const risk = x ? '{risk_x}' : gu ? '{risk_gu}' : '{risk_en}';
      if (!t.includes(risk)) errors.push(`${M} ${k} has no risk line (${risk}).`);
      if (mode === 'brand' && !x && !t.includes(gu ? '{brand_disclaimer_gu}' : '{brand_disclaimer}')) errors.push(`${M} ${k} has no disclaimer.`);
      if (mode === 'ghost' && GHOST_FORBIDDEN.test(t)) errors.push(`Ghost ${k} names Investoyard or uses a Brand line.`);
      const unknown = [...t.matchAll(/\{([a-z0-9_]+)\}/g)].map((r) => r[1]).filter((p) => !known.has(p));
      if (unknown.length) errors.push(`${M} ${k} uses unknown placeholders: ${[...new Set(unknown)].join(', ')}.`);
      const filled = fillCampaignSample(t, shared);
      if (x) {
        const n = xLength(filled);
        if (n > 280) errors.push(`${M} X text is ${n} characters with sample figures (limit 280).`);
        else if (n > 260) warnings.push(`${M} X text is ${n} characters with sample figures; a longer company name may not fit.`);
      }
      const banned = words(filled, gu ? shared.banned_gu : shared.banned_en);
      if (banned.length) errors.push(`${M} ${k} contains banned words: ${banned.join(', ')}.`);
    }
    if (!m.x_en) warnings.push(`${M} has no X version.`);
    for (const ck of ['creative', 'creative_gu'] as const) {
      const c = m[ck];
      if (!c || typeof c !== 'object') continue;
      const gu = ck === 'creative_gu';
      const label = gu ? 'Gujarati image text' : 'image text';
      const all = [c.headline, c.subline, ...(Array.isArray(c.points) ? c.points : [])].filter(Boolean).join(' ');
      if (mode === 'ghost' && GHOST_FORBIDDEN.test(all)) errors.push(`Ghost ${label} names Investoyard.`);
      const unknown = [...all.matchAll(/\{([a-z0-9_]+)\}/g)].map((r) => r[1]).filter((p) => !known.has(p));
      if (unknown.length) errors.push(`${M} ${label} uses unknown placeholders: ${[...new Set(unknown)].join(', ')}.`);
      const banned = words(fillCampaignSample(all, shared), gu ? shared.banned_gu : shared.banned_en);
      if (banned.length) errors.push(`${M} ${label} contains banned words: ${banned.join(', ')}.`);
    }
  }
  if (!content.brand && !content.ghost) errors.push('The template has neither Brand nor Ghost text.');
  return { errors, warnings };
}

/** True when two versions' Gujarati texts differ (an edit there needs a fresh native check). */
export function gujaratiChanged(a: any, b: any): boolean {
  const gu = (c: any) => JSON.stringify([c?.brand?.gu_short ?? null, c?.ghost?.gu_short ?? null, c?.brand_disclaimer_gu ?? null, c?.brand_cta_gu ?? null, c?.ghost_cta_gu ?? null, c?.risk_gu ?? null, c?.banned_gu ?? null]);
  return gu(a) !== gu(b);
}
