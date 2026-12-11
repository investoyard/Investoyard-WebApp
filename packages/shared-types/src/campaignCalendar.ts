/**
 * IPO Campaign Module — the post calendar (step 3, 2026-12-11).
 *
 * Pure: given an IPO's facts, its campaign content and its effective settings,
 * returns the time slots its posts go out in, which platforms, languages and
 * modes each slot fans out to, and the values that fill the template
 * placeholders. The API turns these into CampaignPost rows; nothing here reads
 * a database or the clock (the caller passes "now" where it matters).
 *
 * All dates are IST calendar days 'YYYY-MM-DD' and times 'HH:MM' IST.
 */
import type { CampaignLang, CampaignPlatform, CampaignPostType, CampaignSettings } from './campaign';
import { isTradingHoliday } from './holidays';
import { minApplicationShares } from './minApplication';
import { shortName, titleCase } from './format';

/** The facts the calendar and the texts are built from, read off the IPO record. */
export interface CampaignIpoFacts {
  symbol: string;
  slug?: string | null;
  name: string;
  type: 'mainboard' | 'sme' | string;
  exchanges: string[];
  openDate?: string | null;
  closeDate?: string | null;
  /** HH:MM IST; default 17:00 */
  closeTime?: string | null;
  allotmentDate?: string | null;
  refundDate?: string | null;
  dematDate?: string | null;
  listingDate?: string | null;
  /** 'YYYY-MM-DDTHH:MM' IST */
  upiCutoff?: string | null;
  priceBandMin?: number | null;
  priceBandMax?: number | null;
  lotSize?: number | null;
  issueSizeLabel?: string | null;
  registrar?: string | null;
  registrarLink?: string | null;
  finalIssuePrice?: number | null;
  nseListingPrice?: number | null;
  bseListingPrice?: number | null;
  /** plain text */
  description?: string | null;
  /** plain text, one per strength */
  strengths?: string[];
}

export type CampaignFilingEvent = 'drhp' | 'sebi_observations' | 'exchange_approval';

/** What a campaign holds that the IPO record does not. */
export interface CampaignContent {
  highlights?: string[];
  highlightsGu?: string[];
  hashtags?: string;
  rhpDate?: string;
  priceBandDate?: string;
  filingEvent?: CampaignFilingEvent;
  filingDate?: string;
  brandLink?: string;
}

export interface CampaignSlot {
  /** unique within the campaign: postType or stage, date and time */
  slotKey: string;
  /** the template it is written from */
  stageKey: string;
  postType: CampaignPostType | 'snapshot';
  label: string;
  date: string;
  time: string;
  /** bid day number for subscription posts */
  dayNo?: number;
  kind: 'fixed' | 'live';
}

export interface CampaignCalendar {
  slots: CampaignSlot[];
  /** post types switched on that could not be scheduled, with why */
  skipped: { postType: string; label: string; reason: string }[];
  bidDays: string[];
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** '10 Dec (Wed)' */
export function campaignDate(iso?: string | null): string {
  if (!iso || !ISO.test(iso)) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} (${DOW[d.getUTCDay()]})`;
}
/** '5:00 PM' */
export function campaignTime(t?: string | null): string {
  if (!t || !/^\d{2}:\d{2}$/.test(t)) return '';
  const h = Number(t.slice(0, 2)); const m = t.slice(3, 5);
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

const POST_LABEL: Record<string, string> = {
  drhp_nod: 'DRHP filed / SEBI nod', price_band: 'Price band announced', countdown_t3: 'Countdown — 3 days to go',
  countdown_t2: 'Countdown — 2 days to go', countdown_t1: 'Countdown — opens tomorrow', opens_today: 'Issue opens today',
  explainer: 'Company explainer', how_to_apply: 'How to apply via UPI', weekend_reminder: 'Closes next working day',
  last_day: 'Last day to apply', upi_cutoff: 'UPI cut-off reminder', final_sub: 'Final subscription',
  allotment: 'Check allotment status', listing_preopen: 'Listing day', listing_live: 'Listing price', thank_you: 'Thank you / next IPO',
};

/**
 * The time slots of a campaign. Bid days skip weekends and NSE holidays (the
 * open and close days always count). Snapshots on the last day stop before
 * the close, and the final post moves later when the IPO closes after 17:00.
 */
export function campaignSlots(f: CampaignIpoFacts, c: CampaignContent, s: CampaignSettings): CampaignCalendar {
  const slots: CampaignSlot[] = [];
  const skipped: CampaignCalendar['skipped'] = [];
  const open = f.openDate && ISO.test(f.openDate) ? f.openDate : null;
  const close = f.closeDate && ISO.test(f.closeDate) ? f.closeDate : null;
  const closeTime = f.closeTime && /^\d{2}:\d{2}$/.test(f.closeTime) ? f.closeTime : '17:00';
  const on = (k: CampaignPostType) => !!s.posts[k];
  const add = (postType: CampaignSlot['postType'], stageKey: string, date: string, time: string, kind: 'fixed' | 'live', label?: string, dayNo?: number) => {
    slots.push({ slotKey: `${postType}:${date}:${time}`, stageKey, postType, label: label ?? POST_LABEL[postType] ?? postType, date, time, dayNo, kind });
  };
  const skip = (postType: CampaignPostType, reason: string) => skipped.push({ postType, label: POST_LABEL[postType] ?? postType, reason });

  if (on('drhp_nod')) {
    if (c.filingDate && ISO.test(c.filingDate) && c.filingEvent) add('drhp_nod', 'drhp_nod', c.filingDate, '18:00', 'fixed');
    else skip('drhp_nod', 'Set the DRHP / SEBI event and its date in the campaign.');
  }
  if (on('price_band')) {
    if (c.priceBandDate && ISO.test(c.priceBandDate)) add('price_band', 'price_band', c.priceBandDate, '18:00', 'fixed');
    else skip('price_band', 'Set the price-band announcement date in the campaign.');
  }

  if (!open || !close || close < open) {
    for (const k of ['countdown_t3', 'countdown_t2', 'countdown_t1', 'opens_today', 'explainer', 'how_to_apply', 'weekend_reminder', 'last_day', 'upi_cutoff', 'final_sub'] as CampaignPostType[]) {
      if (on(k)) skip(k, 'The IPO has no open and close dates yet.');
    }
  } else {
    if (on('countdown_t3')) add('countdown_t3', 'countdown', addDays(open, -3), '10:00', 'fixed');
    if (on('countdown_t2')) add('countdown_t2', 'countdown', addDays(open, -2), '10:00', 'fixed');
    if (on('countdown_t1')) add('countdown_t1', 'countdown', addDays(open, -1), '10:00', 'fixed');
    if (on('opens_today')) add('opens_today', 'opens_today', open, '08:30', 'fixed');

    let next = addDays(open, 1);
    while (next <= close && isTradingHoliday(next)) next = addDays(next, 1);
    if (on('explainer')) {
      if (next <= close) add('explainer', 'explainer', next, '10:00', 'fixed');
      else skip('explainer', 'The issue is open for one day only.');
    }
    if (on('how_to_apply')) {
      let wk: string | null = null;
      for (let d = open; d < close; d = addDays(d, 1)) if (dow(d) === 0 || dow(d) === 6) { wk = d; break; }
      if (wk) add('how_to_apply', 'how_to_apply', wk, '11:00', 'fixed');
      else if (next < close) add('how_to_apply', 'how_to_apply', next, '11:00', 'fixed');
      else skip('how_to_apply', 'No day in the window besides the open and close days.');
    }
    const eve = addDays(close, -1);
    if (on('weekend_reminder') && eve >= open && isTradingHoliday(eve)) add('weekend_reminder', 'weekend_reminder', eve, '18:00', 'fixed');
    if (on('last_day')) add('last_day', 'last_day', close, '08:30', 'fixed');
    if (on('upi_cutoff')) add('upi_cutoff', 'upi_cutoff', close, '14:00', 'fixed');
  }

  const bidDays: string[] = [];
  if (open && close && close >= open) {
    for (let d = open; d <= close; d = addDays(d, 1)) if (d === open || d === close || !isTradingHoliday(d)) bidDays.push(d);
    const dayEnd = [...s.snapshots.bidDay].sort().pop();
    bidDays.forEach((d, i) => {
      const dayNo = i + 1;
      if (d !== close) {
        for (const t of s.snapshots.bidDay) {
          const stage = t === dayEnd && t >= '17:00' ? 'sub_update' : 'snapshot';
          add('snapshot', stage, d, t, 'live', stage === 'sub_update' ? `Day ${dayNo} day-end subscription` : `Day ${dayNo} subscription at ${campaignTime(t)}`, dayNo);
        }
      } else {
        for (const t of s.snapshots.lastDay) {
          if (minutes(t) >= minutes(closeTime)) continue;
          const last = minutes(t) >= minutes(closeTime) - 90;
          add('snapshot', last ? 'snapshot_last' : 'snapshot', d, t, 'live', last ? 'Last 90 minutes' : `Day ${dayNo} subscription at ${campaignTime(t)}`, dayNo);
        }
        if (on('final_sub')) {
          const finalT = hhmm(Math.min(minutes('22:00'), Math.max(minutes(s.finalTime), minutes(closeTime) + 150)));
          add('final_sub', 'final_sub', d, finalT, 'live', undefined, dayNo);
        }
      }
    });
  }

  if (on('allotment')) {
    if (f.allotmentDate && ISO.test(f.allotmentDate)) add('allotment', 'allotment', f.allotmentDate, '19:00', 'fixed');
    else skip('allotment', 'The IPO has no allotment date yet.');
  }
  const listing = f.listingDate && ISO.test(f.listingDate) ? f.listingDate : null;
  for (const [k, t] of [['listing_preopen', '08:30'], ['listing_live', '10:15']] as [CampaignPostType, string][]) {
    if (!on(k)) continue;
    if (listing) add(k, k, listing, t, k === 'listing_live' ? 'live' : 'fixed');
    else skip(k, 'The IPO has no listing date yet.');
  }
  if (on('thank_you')) {
    if (listing) add('thank_you', 'thank_you', addDays(listing, 1), '11:00', 'fixed');
    else skip('thank_you', 'The IPO has no listing date yet.');
  }

  slots.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || a.slotKey.localeCompare(b.slotKey));
  return { slots, skipped, bidDays };
}

export interface CampaignTarget { platform: CampaignPlatform; lang: CampaignLang; format: 'en_long' | 'en_short' | 'gu_short' | 'x_en' }

/** Which text a platform and language take from a template. YouTube Shorts scripts come later. */
export function campaignFormat(platform: CampaignPlatform, lang: CampaignLang): CampaignTarget['format'] | null {
  if (platform === 'youtube') return null;
  if (platform === 'x') return lang === 'en' ? 'x_en' : null;
  if (lang === 'gu') return platform === 'linkedin' ? null : 'gu_short';
  return platform === 'whatsapp' ? 'en_short' : 'en_long';
}

/**
 * The platform x language targets of one slot: the settings', narrowed to the
 * platforms the template allows (e.g. the UPI cut-off is WhatsApp only), and
 * to texts the template actually has.
 */
export function campaignTargets(s: CampaignSettings, modeContent: Record<string, unknown> | undefined, allowedPlatforms?: string[] | null): CampaignTarget[] {
  const out: CampaignTarget[] = [];
  if (!modeContent) return out;
  for (const p of s.platforms) {
    if (allowedPlatforms?.length && !allowedPlatforms.includes(p)) continue;
    for (const l of s.languages[p] ?? []) {
      const f = campaignFormat(p, l);
      if (f && typeof modeContent[f] === 'string' && (modeContent[f] as string).trim()) out.push({ platform: p, lang: l, format: f });
    }
  }
  return out;
}

/** Placeholders whose values only exist once live figures are read (step 6). */
export const CAMPAIGN_LIVE_KEYS = new Set([
  'asof', 'total_x', 'retail_x', 'nii_x', 'qib_x', 'category', 'category_x', 'milestone_text', 'milestone_text_gu', 'milestone_title', 'listing_price',
]);

const num = (n?: number | null) => (n == null || !Number.isFinite(Number(n)) ? '' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const exchangeWords = (list: string[]) => {
  const xs = list.map((x) => String(x).trim()).filter(Boolean);
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
};
const firstSentences = (text: string, max = 320) => {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.'));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`;
};

const FILING: Record<CampaignFilingEvent, { en: string; gu: string; short: string }> = {
  drhp: { en: 'has filed its draft red herring prospectus (DRHP) with SEBI', gu: 'એ SEBI માં DRHP file કર્યું છે', short: 'DRHP filed with SEBI' },
  sebi_observations: { en: "has received SEBI's observations on its DRHP", gu: 'ને DRHP પર SEBI ના observations મળ્યા છે', short: 'SEBI observations received' },
  exchange_approval: { en: 'has received in-principle approval from the exchange', gu: 'ને exchange તરફથી in-principle approval મળ્યું છે', short: 'Exchange approval received' },
};
const COUNTDOWN: Record<string, { en: string; gu: string; title: string }> = {
  countdown_t3: { en: 'opens in 3 days', gu: '3 દિવસમાં ઓપન થશે', title: 'Opens in 3 Days' },
  countdown_t2: { en: 'opens in 2 days', gu: '2 દિવસમાં ઓપન થશે', title: 'Opens in 2 Days' },
  countdown_t1: { en: 'opens tomorrow', gu: 'કાલે ઓપન થશે', title: 'Opens Tomorrow' },
};

/**
 * The placeholder values for one slot. Missing facts are simply absent, so
 * filling leaves those placeholders visible and the post is marked as needing
 * data — never filled with a guess.
 */
export function campaignValues(f: CampaignIpoFacts, c: CampaignContent, siteOrigin: string, slot?: Pick<CampaignSlot, 'postType' | 'dayNo'>): Record<string, string> {
  const v: Record<string, string> = {};
  const set = (k: string, x: string | null | undefined) => { if (x != null && String(x).trim()) v[k] = String(x); };
  const sme = f.type === 'sme';
  const cap = Number(f.priceBandMax) || Number(f.priceBandMin) || 0;
  const floor = Number(f.priceBandMin) || cap;
  const company = shortName(f.name);
  set('company', company);
  set('legal_name', titleCase(f.name));
  set('company_tag', company.replace(/[^A-Za-z0-9]/g, ''));
  if (cap) set('price_band', floor && floor !== cap ? `${num(floor)}–${num(cap)}` : num(cap));
  if (f.lotSize) set('lot_size', num(f.lotSize));
  const minBid = minApplicationShares('retail', { lotSize: f.lotSize ?? 0, priceCap: cap, sme });
  if (minBid) { set('min_bid', num(minBid)); if (cap) set('min_inv', num(minBid * cap)); }
  set('issue_size', f.issueSizeLabel);
  set('open_date', campaignDate(f.openDate));
  set('close_date', campaignDate(f.closeDate));
  const closeTime = f.closeTime && /^\d{2}:\d{2}$/.test(f.closeTime) ? f.closeTime : '17:00';
  set('close_time', campaignTime(closeTime));
  const cut = f.upiCutoff && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(f.upiCutoff) ? f.upiCutoff : (f.closeDate ? `${f.closeDate}T${closeTime}` : null);
  if (cut) {
    const d = new Date(`${cut.slice(0, 10)}T00:00:00Z`);
    set('upi_cutoff', `${campaignTime(cut.slice(11, 16))}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`);
  }
  set('allot_date', campaignDate(f.allotmentDate));
  set('credit_date', campaignDate(f.dematDate || f.refundDate));
  set('listing_date', campaignDate(f.listingDate));
  const ex = exchangeWords(f.exchanges ?? []);
  set('exchanges', ex);
  set('source_exchange', ex);
  const listingEx = (f.exchanges ?? []).some((x) => /nse/i.test(x)) ? 'NSE' : (f.exchanges ?? []).length ? 'BSE' : '';
  set('listing_exchange', listingEx);
  set('issue_price', num(f.finalIssuePrice || cap || null));
  set('listing_price', num(listingEx === 'NSE' ? f.nseListingPrice : f.bseListingPrice));
  set('registrar', f.registrar);
  set('registrar_link', f.registrarLink);
  set('rhp_date', c.rhpDate ? campaignDate(c.rhpDate).replace(/ \(\w+\)$/, ' ' + c.rhpDate.slice(0, 4)) : '');
  if (f.description) set('about', firstSentences(f.description));
  const hl = (c.highlights ?? []).map((x) => String(x).trim()).filter(Boolean);
  const hg = (c.highlightsGu ?? []).map((x) => String(x).trim()).filter(Boolean);
  if (hl.length) {
    set('highlights', hl.map((x) => `• ${x}`).join('\n'));
    set('highlights_short', hl.slice(0, 2).map((x) => `• ${x.length > 70 ? `${x.slice(0, 69)}…` : x}`).join('\n'));
    hl.slice(0, 3).forEach((x, i) => set(`h${i + 1}`, x));
  }
  if (hg.length) set('highlights_gu', hg.map((x) => `• ${x}`).join('\n'));
  set('brand_link', c.brandLink?.trim() || `${siteOrigin.replace(/\/$/, '')}/ipos/${f.slug || f.symbol}/`);
  if (c.filingEvent && FILING[c.filingEvent]) {
    set('filing_text', FILING[c.filingEvent].en);
    set('filing_text_gu', FILING[c.filingEvent].gu);
    set('filing_short', FILING[c.filingEvent].short);
  }
  if (c.filingDate && ISO.test(c.filingDate)) set('filing_date', campaignDate(c.filingDate).replace(/ \(\w+\)$/, ' ' + c.filingDate.slice(0, 4)));
  if (slot?.postType && COUNTDOWN[slot.postType]) {
    set('days_text', COUNTDOWN[slot.postType].en);
    set('days_text_gu', COUNTDOWN[slot.postType].gu);
    set('days_text_title', COUNTDOWN[slot.postType].title);
  }
  if (slot?.dayNo) set('day_no', String(slot.dayNo));
  return v;
}

/**
 * Fill a text: shared lines first (they can contain {brand_link}), then the
 * IPO's values. Returns the text and every placeholder still unfilled.
 */
export function fillCampaignText(text: string, values: Record<string, string>, shared: Record<string, unknown> = {}): { text: string; missing: string[] } {
  const one = (t: string) => t.replace(/\{([a-z0-9_]+)\}/g, (m, k) => {
    if (typeof shared[k] === 'string') return shared[k] as string;
    if (values[k] != null) return values[k];
    return m;
  });
  const out = one(one(String(text ?? '')));
  return { text: out, missing: [...new Set([...out.matchAll(/\{([a-z0-9_]+)\}/g)].map((r) => r[1]))] };
}

/** First three strengths as highlight suggestions, trimmed to a readable length. */
export function suggestHighlights(f: CampaignIpoFacts): string[] {
  return (f.strengths ?? []).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3)
    .map((s) => (s.length > 110 ? `${s.slice(0, 109).replace(/\s+\S*$/, '')}…` : s));
}

/** Text of an HTML fragment, and the items of its list. Used for descriptions and strengths. */
export function htmlText(html?: string | null): string {
  return String(html ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|li|div)>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ').trim();
}
export function htmlListItems(html?: string | null): string[] {
  const items = [...String(html ?? '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => htmlText(m[1])).filter(Boolean);
  return items.length ? items : htmlText(html).split(/(?<=\.)\s+/).filter((x) => x.length > 20);
}
