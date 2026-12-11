/**
 * IPO Campaign Module (2026-12-11) — the post types, the settings a plan
 * carries, the three starting plans, and the checks a settings object must
 * pass. Shared so the API (which builds calendars from these settings) and the
 * admin screens (which edit them) cannot disagree about what a setting means.
 *
 * A PLAN is a named set of defaults (Silver, Gold, Platinum). An IPO's campaign
 * picks a plan and may override any setting of it; `mergeCampaignSettings`
 * turns the two into the settings the calendar is built from.
 */

export type CampaignPlatform = 'instagram' | 'facebook' | 'whatsapp' | 'linkedin' | 'x' | 'youtube';
export type CampaignLang = 'en' | 'gu';
export type CampaignMode = 'brand' | 'ghost';

export const CAMPAIGN_PLATFORMS: { key: CampaignPlatform; label: string; langs: CampaignLang[] }[] = [
  { key: 'instagram', label: 'Instagram', langs: ['en', 'gu'] },
  { key: 'facebook', label: 'Facebook', langs: ['en', 'gu'] },
  { key: 'whatsapp', label: 'WhatsApp', langs: ['en', 'gu'] },
  { key: 'linkedin', label: 'LinkedIn', langs: ['en'] },
  { key: 'x', label: 'X', langs: ['en'] },
  { key: 'youtube', label: 'YouTube Shorts', langs: ['en'] },
];

export const CAMPAIGN_LANG_LABEL: Record<CampaignLang, string> = { en: 'English', gu: 'Gujarati' };

/** Post types a plan can switch on or off. Live snapshots and milestones are
 *  configured separately (times and multiples), not as on/off post types. */
export type CampaignPostType =
  | 'drhp_nod' | 'price_band' | 'countdown_t3' | 'countdown_t2' | 'countdown_t1'
  | 'opens_today' | 'explainer' | 'how_to_apply' | 'weekend_reminder' | 'last_day'
  | 'upi_cutoff' | 'final_sub' | 'allotment' | 'listing_preopen' | 'listing_live' | 'thank_you';

export interface CampaignPostTypeMeta {
  key: CampaignPostType;
  label: string;
  /** when it goes out, in words, for the screens */
  when: string;
  /** the template it is written from */
  template: string;
  live?: boolean;
}

export const CAMPAIGN_POST_TYPES: CampaignPostTypeMeta[] = [
  { key: 'drhp_nod', label: 'DRHP filed / SEBI nod', when: 'The day it is recorded', template: 'drhp_nod' },
  { key: 'price_band', label: 'Price band announced', when: 'Announcement day, 6:00 PM', template: 'price_band' },
  { key: 'countdown_t3', label: 'Countdown — 3 days to go', when: 'T‑3, 10:00 AM', template: 'countdown' },
  { key: 'countdown_t2', label: 'Countdown — 2 days to go', when: 'T‑2, 10:00 AM', template: 'countdown' },
  { key: 'countdown_t1', label: 'Countdown — opens tomorrow', when: 'T‑1, 10:00 AM', template: 'countdown' },
  { key: 'opens_today', label: 'Issue opens today', when: 'Open day, 8:30 AM', template: 'opens_today' },
  { key: 'explainer', label: 'Company explainer', when: 'Day after opening, 10:00 AM', template: 'explainer' },
  { key: 'how_to_apply', label: 'How to apply via UPI', when: 'First weekend day in the window, 11:00 AM', template: 'how_to_apply' },
  { key: 'weekend_reminder', label: 'Closes next working day', when: 'Day before close, if a holiday, 6:00 PM', template: 'weekend_reminder' },
  { key: 'last_day', label: 'Last day to apply', when: 'Close day, 8:30 AM', template: 'last_day' },
  { key: 'upi_cutoff', label: 'UPI cut-off reminder', when: 'Close day, 2:00 PM', template: 'upi_cutoff' },
  { key: 'final_sub', label: 'Final subscription', when: 'Close day, after bidding (final time)', template: 'final_sub', live: true },
  { key: 'allotment', label: 'Check allotment status', when: 'Allotment day, 7:00 PM', template: 'allotment' },
  { key: 'listing_preopen', label: 'Listing day', when: 'Listing day, 8:30 AM', template: 'listing_preopen' },
  { key: 'listing_live', label: 'Listing price', when: 'Listing day, 10:15 AM', template: 'listing_live', live: true },
  { key: 'thank_you', label: 'Thank you / next IPO', when: 'Day after listing, 11:00 AM', template: 'thank_you' },
];

export interface CampaignSettings {
  /** fixed post types on or off */
  posts: Record<CampaignPostType, boolean>;
  /** live snapshot times, 'HH:MM' IST. bidDay: each bid day except the last;
   *  its last entry is the day-end post. lastDay: the last bid day, before the
   *  final post. */
  snapshots: { bidDay: string[]; lastDay: string[] };
  /** the final subscription post on the last bid day, 'HH:MM' IST */
  finalTime: string;
  /** overall multiples announced as milestones, and whether a category
   *  becoming fully subscribed is announced */
  milestones: { overall: number[]; categories: boolean };
  /** most subscription posts (snapshots + milestones) per platform per day */
  maxLivePerDay: number;
  platforms: CampaignPlatform[];
  languages: Record<CampaignPlatform, CampaignLang[]>;
  /** Ghost posts too — only takes effect once Ghost mode is switched on globally */
  ghost: boolean;
}

const ALL_OFF = Object.fromEntries(CAMPAIGN_POST_TYPES.map((p) => [p.key, false])) as Record<CampaignPostType, boolean>;
const on = (...keys: CampaignPostType[]) => ({ ...ALL_OFF, ...Object.fromEntries(keys.map((k) => [k, true])) }) as Record<CampaignPostType, boolean>;
const NO_LANGS: Record<CampaignPlatform, CampaignLang[]> = { instagram: [], facebook: [], whatsapp: [], linkedin: [], x: [], youtube: [] };

const SILVER_POSTS: CampaignPostType[] = ['opens_today', 'last_day', 'final_sub', 'allotment', 'listing_preopen'];
const GOLD_POSTS: CampaignPostType[] = [...SILVER_POSTS, 'price_band', 'countdown_t1', 'explainer', 'how_to_apply', 'weekend_reminder', 'upi_cutoff', 'listing_live', 'thank_you'];
const PLATINUM_POSTS: CampaignPostType[] = [...GOLD_POSTS, 'drhp_nod', 'countdown_t3', 'countdown_t2'];

export interface CampaignPlanDefault { key: string; name: string; rank: number; description: string; settings: CampaignSettings }

/** The agreed starting plans (2026-12-11). Editable afterwards on the Plans screen. */
export const DEFAULT_CAMPAIGN_PLANS: CampaignPlanDefault[] = [
  {
    key: 'silver', name: 'Silver', rank: 1, description: 'Small SME issues, low demand',
    settings: {
      posts: on(...SILVER_POSTS),
      snapshots: { bidDay: ['18:30'], lastDay: [] },
      finalTime: '19:30',
      milestones: { overall: [], categories: false },
      maxLivePerDay: 1,
      platforms: ['instagram', 'facebook', 'whatsapp'],
      languages: { ...NO_LANGS, instagram: ['en'], facebook: ['en'], whatsapp: ['en', 'gu'] },
      ghost: false,
    },
  },
  {
    key: 'gold', name: 'Gold', rank: 2, description: 'Most mainboard issues',
    settings: {
      posts: on(...GOLD_POSTS),
      snapshots: { bidDay: ['13:00', '18:30'], lastDay: ['13:00', '15:30'] },
      finalTime: '19:30',
      milestones: { overall: [1], categories: true },
      maxLivePerDay: 3,
      platforms: ['instagram', 'facebook', 'whatsapp', 'linkedin', 'x'],
      languages: { ...NO_LANGS, instagram: ['en', 'gu'], facebook: ['en', 'gu'], whatsapp: ['en', 'gu'], linkedin: ['en'], x: ['en'] },
      ghost: false,
    },
  },
  {
    key: 'platinum', name: 'Platinum', rank: 3, description: 'Large or high-interest issues',
    settings: {
      posts: on(...PLATINUM_POSTS),
      snapshots: { bidDay: ['13:00', '16:00', '18:30'], lastDay: ['13:00', '15:30'] },
      finalTime: '19:30',
      milestones: { overall: [1, 2, 5, 10, 25, 50, 100], categories: true },
      maxLivePerDay: 4,
      platforms: ['instagram', 'facebook', 'whatsapp', 'linkedin', 'x', 'youtube'],
      languages: { ...NO_LANGS, instagram: ['en', 'gu'], facebook: ['en', 'gu'], whatsapp: ['en', 'gu'], linkedin: ['en'], x: ['en'], youtube: ['en'] },
      ghost: true,
    },
  },
];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Earliest and latest time a campaign post may be scheduled, IST. */
export const CAMPAIGN_TIME_MIN = '07:00';
export const CAMPAIGN_TIME_MAX = '22:00';
const inWindow = (t: string) => HHMM.test(t) && t >= CAMPAIGN_TIME_MIN && t <= CAMPAIGN_TIME_MAX;

/**
 * Everything wrong with a settings object, in words for the screen. Empty means
 * it may be saved. Reports every problem at once.
 */
export function campaignSettingsProblems(s: any): string[] {
  const out: string[] = [];
  if (!s || typeof s !== 'object') return ['Settings are missing.'];
  const posts = s.posts ?? {};
  for (const p of CAMPAIGN_POST_TYPES) {
    if (typeof posts[p.key] !== 'boolean') out.push(`Post "${p.label}" must be on or off.`);
  }
  for (const k of Object.keys(posts)) if (!CAMPAIGN_POST_TYPES.some((p) => p.key === k)) out.push(`Unknown post type "${k}".`);

  const times = (label: string, list: any, max: number) => {
    if (!Array.isArray(list)) { out.push(`${label} must be a list of times.`); return; }
    if (list.length > max) out.push(`${label}: at most ${max} times.`);
    const bad = list.filter((t: any) => typeof t !== 'string' || !inWindow(t));
    if (bad.length) out.push(`${label}: each time must be HH:MM between ${CAMPAIGN_TIME_MIN} and ${CAMPAIGN_TIME_MAX} (got ${bad.join(', ')}).`);
    if (new Set(list).size !== list.length) out.push(`${label}: the same time is listed twice.`);
  };
  times('Snapshot times on a bid day', s.snapshots?.bidDay, 6);
  times('Snapshot times on the last bid day', s.snapshots?.lastDay, 6);
  if (typeof s.finalTime !== 'string' || !inWindow(s.finalTime)) out.push(`Final post time must be HH:MM between ${CAMPAIGN_TIME_MIN} and ${CAMPAIGN_TIME_MAX}.`);
  else if (s.finalTime < '17:00') out.push('Final post time must be after bidding closes (17:00 or later).');
  else if (Array.isArray(s.snapshots?.lastDay) && s.snapshots.lastDay.some((t: string) => t >= s.finalTime)) out.push('Last-day snapshots must be before the final post.');

  const m = s.milestones;
  if (!m || !Array.isArray(m.overall)) out.push('Milestones must list the overall multiples.');
  else {
    const bad = m.overall.filter((x: any) => !(typeof x === 'number' && x > 0 && x <= 1000));
    if (bad.length) out.push('Each milestone multiple must be a number between 0 and 1000.');
    if (new Set(m.overall).size !== m.overall.length) out.push('A milestone multiple is listed twice.');
  }
  if (typeof m?.categories !== 'boolean') out.push('"Category fully subscribed" must be on or off.');

  if (!(Number.isInteger(s.maxLivePerDay) && s.maxLivePerDay >= 0 && s.maxLivePerDay <= 8)) out.push('Most subscription posts per day must be a whole number from 0 to 8.');
  const snapCount = Math.max(s.snapshots?.bidDay?.length ?? 0, s.snapshots?.lastDay?.length ?? 0);
  if (Number.isInteger(s.maxLivePerDay) && snapCount > s.maxLivePerDay) out.push(`Most subscription posts per day (${s.maxLivePerDay}) is less than the number of snapshot times (${snapCount}).`);

  const plats: any[] = Array.isArray(s.platforms) ? s.platforms : [];
  if (!Array.isArray(s.platforms)) out.push('Platforms must be a list.');
  if (!plats.length) out.push('Choose at least one platform.');
  for (const p of plats) {
    const meta = CAMPAIGN_PLATFORMS.find((x) => x.key === p);
    if (!meta) { out.push(`Unknown platform "${p}".`); continue; }
    const langs: any[] = s.languages?.[p] ?? [];
    if (!Array.isArray(langs) || !langs.length) out.push(`${meta.label}: choose at least one language.`);
    else for (const l of langs) if (!meta.langs.includes(l)) out.push(`${meta.label} cannot carry ${CAMPAIGN_LANG_LABEL[l as CampaignLang] ?? l}.`);
  }
  if (typeof s.ghost !== 'boolean') out.push('Ghost must be on or off.');
  return out;
}

/** A plain JSON copy, so a merge can never share arrays with its inputs. */
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/**
 * The settings an IPO's calendar is built from: the plan's, with the IPO's
 * overrides laid over them. An override replaces a whole setting (a list is
 * replaced, never merged), except `posts` and `languages`, which are merged
 * key by key so one post type or one platform can be changed on its own.
 */
export function mergeCampaignSettings(plan: CampaignSettings, overrides?: Partial<CampaignSettings> | null): CampaignSettings {
  const out = copy(plan);
  if (!overrides) return out;
  const o = copy(overrides) as any;
  for (const k of Object.keys(o)) {
    if (o[k] == null) continue;
    if (k === 'posts' || k === 'languages') (out as any)[k] = { ...(out as any)[k], ...o[k] };
    else (out as any)[k] = o[k];
  }
  return out;
}

/** Which settings differ from the plan's — the form marks these as customised. */
export function campaignSettingsDiff(plan: CampaignSettings, s: CampaignSettings): string[] {
  const out: string[] = [];
  const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const p of CAMPAIGN_POST_TYPES) if (plan.posts[p.key] !== s.posts[p.key]) out.push(`posts.${p.key}`);
  if (!eq(plan.snapshots.bidDay, s.snapshots.bidDay)) out.push('snapshots.bidDay');
  if (!eq(plan.snapshots.lastDay, s.snapshots.lastDay)) out.push('snapshots.lastDay');
  if (plan.finalTime !== s.finalTime) out.push('finalTime');
  if (!eq(plan.milestones.overall, s.milestones.overall)) out.push('milestones.overall');
  if (plan.milestones.categories !== s.milestones.categories) out.push('milestones.categories');
  if (plan.maxLivePerDay !== s.maxLivePerDay) out.push('maxLivePerDay');
  if (!eq([...plan.platforms].sort(), [...s.platforms].sort())) out.push('platforms');
  for (const p of CAMPAIGN_PLATFORMS) {
    if (!eq([...(plan.languages[p.key] ?? [])].sort(), [...(s.languages[p.key] ?? [])].sort())) out.push(`languages.${p.key}`);
  }
  if (plan.ghost !== s.ghost) out.push('ghost');
  return out;
}

/* ── templates ─────────────────────────────────────────────────────────── */

/** Every template: one per post kind, plus `_shared` for the lines all posts use. */
export const CAMPAIGN_TEMPLATE_KEYS = [
  'drhp_nod', 'price_band', 'countdown', 'opens_today', 'explainer', 'sub_update', 'snapshot', 'snapshot_last',
  'how_to_apply', 'weekend_reminder', 'last_day', 'upi_cutoff', 'final_sub', 'allotment', 'listing_preopen',
  'listing_live', 'thank_you', 'milestone_overall', 'milestone_category', '_shared',
] as const;
export type CampaignTemplateKey = (typeof CAMPAIGN_TEMPLATE_KEYS)[number];

/** Text formats a template carries per mode. */
export const CAMPAIGN_FORMATS: { key: string; label: string; usedFor: string }[] = [
  { key: 'en_long', label: 'English, long', usedFor: 'Instagram, Facebook, LinkedIn' },
  { key: 'en_short', label: 'English, short', usedFor: 'WhatsApp' },
  { key: 'gu_short', label: 'Gujarati', usedFor: 'Instagram, Facebook, WhatsApp' },
  { key: 'x_en', label: 'X (280 characters)', usedFor: 'X' },
];

/** X counts every link as 23 characters whatever its length. */
export function xLength(text: string): number {
  return text.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).length;
}

/** The {placeholders} a text uses. */
export function templatePlaceholders(text: string): string[] {
  return [...new Set([...String(text).matchAll(/\{([a-z0-9_]+)\}/g)].map((m) => m[1]))];
}
