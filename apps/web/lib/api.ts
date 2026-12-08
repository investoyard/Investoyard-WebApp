/**
 * Investoyard web — API client + re-exported shared types.
 * Tier-0 reads are public. Mock fallback keeps SEO pages building when the API is down.
 */
import type { IpoListItem, IpoDetail, SubscriptionRow } from '@investoyard/shared-types';
import { EXCHANGES, effectiveIpoStatus, exchangeLabels, minAllotmentShares, istToday } from '@investoyard/shared-types';
export type { IpoListItem, IpoDetail };

/** Web-local enrichment for the live-data detail page (kept out of the shared contract). */
export type SubRow = SubscriptionRow & { reservedPct?: number };
export interface IpoFull extends Omit<IpoDetail, 'subscription'> {
  subscription?: SubRow[];
  gmpHistory?: { day: string; value: number }[];
  anchors?: { name: string; amount: string }[];
  leadManagers?: string[];
  exchanges?: string[];
  logo?: string;
  /* ---- extended detail-page fields (synthesized until the live API provides them; TODO(prod)) ---- */
  faceValue?: number;
  freshIssue?: string;
  offerForSale?: string;
  /** Share counts to display alongside the ₹ amounts on the detail page.
   *  Derived from the ₹ figure and the upper price band. Present only when
   *  both inputs are available. */
  freshIssueShares?: number;
  offerForSaleShares?: number;
  /** Applications needed for 1× — derived from the operator's REAL reservation
   *  table + real lot size; a category is absent when we can't compute it. */
  formsFor1x?: { retail?: number; sHni?: number; bHni?: number };
  totalApps?: number;
  financialYears?: string[];
  financialRows?: { metric: string; values: number[] }[];
  objects?: { text: string; amount?: string }[];
  strengths?: string[];
  strategies?: string[];
  promoters?: string[];
  faqs?: { q: string; a: string }[];
  /* operator-entered extended fields (rich HTML + structured data) persisted via the admin form */
  extra?: Record<string, any>;
  /** true when this detail came from the live API (a real catalog row with a server id),
   *  false/absent for the seeded MOCK fallback. Gates real apply submission. */
  live?: boolean;
}

// The browser uses NEXT_PUBLIC_API_URL (e.g. '/api', which IIS/nginx reverse-proxies
// to the API same-origin). But a RELATIVE base can't be fetched by Node during the
// static build — so at build (no `window`) a relative base is resolved against a local
// origin (API_INTERNAL_ORIGIN, default http://localhost:3000) so the exported pages are
// generated from live DB data. Set an absolute NEXT_PUBLIC_API_URL to bypass this.
export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';
export function apiUrl(path: string): string {
  // Server-only branch (dead-code-eliminated from the client bundle). At build the
  // static export fetches from the LOCAL live API so pages get real DB data even when
  // the public API URL (NEXT_PUBLIC_API_URL) isn't reachable from the build box:
  //   API_INTERNAL_URL  — explicit absolute base (e.g. http://localhost:3000/api)
  //   else a relative public base is resolved against API_INTERNAL_ORIGIN.
  if (typeof window === 'undefined') {
    if (process.env.API_INTERNAL_URL) return `${process.env.API_INTERNAL_URL}${path}`;
    if (API_BASE.startsWith('/')) {
      const origin = process.env.API_INTERNAL_ORIGIN ?? 'http://localhost:3000';
      return `${origin}${API_BASE}${path}`;
    }
  }
  return `${API_BASE}${path}`;
}

/**
 * Front-site fallback data was DELETED on 2026-09-16 (operator decision).
 * Previously this held a small demo catalog (ACME / BETA / ZETA / KESARI …)
 * that safeGet returned when the API was unreachable at build time; the
 * browser then re-fetched live data on hydration. The failure mode was
 * ugly: an unreachable API at build time produced a static export shipping
 * FAKE company names to users. Empty state is honest — the page shows
 * "No IPOs" if the API is truly down, rather than lying.
 */
const MOCK: IpoDetail[] = [];

async function safeGet<T>(path: string, fallback: T): Promise<T> {
  try {
    // Default (cacheable) fetch — required by `output: export`. The static pages are a
    // build-time snapshot of the DB; rebuild (clearing .next/cache) to refresh them.
    const res = await fetch(apiUrl(path));
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

/* ----------------------------------------------------------- live-data enrichment */
function hash(s: string): number { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
// Fallback reservation splits when the operator hasn't entered a real one on the
// IPO. Used only as a LAST resort — enrich() reads `ipo.extra.shareResv[cat].pct`
// first so per-IPO percentages drive the display, matching the ipopremium
// breakup (QIB / HNI-10L+ / HNI-2-10L / Retail / Employee / Shareholder).
const RESERVED: Record<string, number> = { qib: 50, hni: 10, hni2: 5, nii: 15, retail: 35, employee: 5, shareholder: 0, total: 100 };
const RESERVED_SME: Record<string, number> = { qib: 0, hni: 33.3, hni2: 16.7, nii: 50, retail: 50, employee: 0, shareholder: 0, total: 100 };
const ANCHOR_NAMES = ['Govt Pension Fund Global', 'HDFC Mutual Fund', 'SBI Life Insurance', 'Nomura Funds', 'Abu Dhabi Inv. Authority', 'ICICI Prudential MF', 'Morgan Stanley Asia'];

function gmpSeries(symbol: string, end: number): { day: string; value: number }[] {
  const pts: { day: string; value: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const base = end * (1 - i * 0.07);
    const wig = (hash(symbol + 'g' + i) % 7) - 3;
    pts.push({ day: i === 0 ? 'Today' : `D-${i}`, value: i === 0 ? end : Math.max(0, Math.round(base + wig)) });
  }
  return pts;
}
function pickAnchors(symbol: string, count: number): { name: string; amount: string }[] {
  const out: { name: string; amount: string }[] = [];
  for (let i = 0; out.length < count && i < count + 3; i++) {
    const name = ANCHOR_NAMES[hash(symbol + 'a' + i) % ANCHOR_NAMES.length];
    if (!out.find((o) => o.name === name)) out.push({ name, amount: `₹${60 + (hash(symbol + 'm' + i) % 240)} Cr` });
  }
  return out;
}
function issueCr(s?: string): number {
  if (!s) return 0;
  const m = s.replace(/,/g, '').match(/([\d.]+)\s*Cr/i);
  return m ? parseFloat(m[1]) : 0;
}
const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * The operator sets status manually and often forgets to advance it — never show
 * an EARLIER lifecycle stage than the dates prove (an IPO whose close date passed
 * can't still be "upcoming"). Explicit 'withdrawn' is always respected.
 */
/* The rule is `effectiveIpoStatus` in shared-types — one copy for web, mobile
   and the partner API, which reported the dead column until 2026-11-20. */
function effectiveStatus(ipo: Pick<IpoDetail, 'status' | 'openDate' | 'closeDate' | 'listingDate'>): IpoDetail['status'] {
  return effectiveIpoStatus(ipo) as IpoDetail['status'];
}

function enrich(ipo: IpoDetail): IpoFull {
  const res = ipo.type === 'sme' ? RESERVED_SME : RESERVED;
  const ex: any = (ipo as any).extra ?? {};
  // Prefer the IPO's OWN reservation percentages when the operator has entered
  // them — this is the same source the poller uses for its offered denominator,
  // so the "book size" cells on the card can't disagree with the "times" they
  // sit next to. The generic RESERVED map only fills in when a category is
  // missing (e.g. legacy imported rows).
  const shareResv: any = ex.shareResv ?? {};
  const pctFor = (cat: string): number => {
    if (cat === 'total') return 100;
    // Synthetic 'nii' row from the poller = hni + hni2 combined.
    if (cat === 'nii') {
      const a = Number(shareResv.hni?.pct); const b = Number(shareResv.hni2?.pct);
      if (a > 0 || b > 0) return (Number.isFinite(a) ? a : 0) + (Number.isFinite(b) ? b : 0);
    } else {
      const p = Number(shareResv[cat]?.pct);
      if (p > 0) return p;
    }
    return res[cat] ?? 0;
  };
  const f: IpoFull = {
    ...ipo,
    status: effectiveStatus(ipo),
    logo: (ipo as any).logoUrl ?? (ipo as any).logo, // API sends logoUrl; cards/hero read `logo`
    subscription: ipo.subscription?.map((s) => ({ ...s, reservedPct: pctFor(s.category) })),
    leadManagers: Array.isArray(ex.leads) && ex.leads.length ? ex.leads : (ipo.type === 'sme' ? ['Nuvama', 'JM Financial'] : ['Axis Capital', 'Nuvama', 'JM Financial']),
    // The API now sends what the issue ACTUALLY lists on. Only guess when it
    // is absent, and guess ONE SME platform — assuming both is what made every
    // SME issue read as "NSE SME · BSE SME" regardless of the truth.
    exchanges: Array.isArray((ipo as any).exchanges) && (ipo as any).exchanges.length
      ? (ipo as any).exchanges
      : (ipo.type === 'sme' ? [EXCHANGES.nseSme] : [EXCHANGES.nse, EXCHANGES.bse]),
  };
  // REAL data wins; synthesized series/anchors are for seed/demo rows ONLY
  // (live rows always carry an `extra` object — never show fabricated data there).
  const exAll: any = (ipo as any).extra;
  const fmtDay = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d)
    ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : d);
  if (Array.isArray(exAll?.gmpLog) && exAll.gmpLog.length) {
    f.gmpHistory = exAll.gmpLog.map((e: any) => ({ day: fmtDay(String(e.d ?? '')), value: Number(e.gmp) || 0 }));
  } else if (ipo.gmp != null && exAll == null) {
    f.gmpHistory = gmpSeries(ipo.symbol, ipo.gmp);
  }
  if (Array.isArray(exAll?.anchors) && exAll.anchors.length) {
    f.anchors = exAll.anchors.map((a: any) => ({ name: String(a?.name ?? a), amount: String(a?.amount ?? '') }));
  } else if (ipo.type === 'mainboard' && ipo.subscription && exAll == null) {
    f.anchors = pickAnchors(ipo.symbol, 4);
  }

  const cr = issueCr(ipo.issueSize);
  const upper = ipo.priceBandMax ?? ipo.priceBandMin ?? 1;
  const lot = ipo.lotSize ?? 1;
  f.faceValue = 10;
  /**
   * Fresh issue / Offer for sale.
   *
   * These were an 85/15 GUESS printed on the public detail page as if it came
   * from the RHP. Now shown only when the operator has actually entered the
   * split — an absent figure is better than an invented one.
   */
  const legCr = (leg: any): number | undefined => {
    if (!leg || leg.basis === 'none' || !leg.value) return undefined;
    if (leg.basis === 'amount') return Number(leg.value);
    return upper > 0 ? (Number(leg.value) * upper) / 1e7 : undefined;   // shares → ₹ Cr
  };
  const freshCr = legCr(exAll?.fresh);
  const ofsCr = legCr(exAll?.ofs);
  if (freshCr != null) f.freshIssue = `₹${Math.round(freshCr)} Cr`;
  if (ofsCr != null) f.offerForSale = `₹${Math.round(ofsCr)} Cr`;
  // Share counts alongside the ₹ amounts — operator ask 2026-09-22, matches
  // the Mehul Bumtaria issue sheets. Compute from ₹ ÷ upper band; only present
  // when both inputs land, so the display gracefully hides them otherwise.
  if (freshCr != null && upper > 0) f.freshIssueShares = Math.round((freshCr * 1e7) / upper);
  if (ofsCr != null && upper > 0) f.offerForSaleShares = Math.round((ofsCr * 1e7) / upper);

  /**
   * Applications required for 1× subscription — REAL data only.
   *
   * Derived from the operator's reservation table (extra.shareResv), the actual
   * lot size and issue size, and the SEBI category floors the bid engine uses
   * (retail ≤ ₹2L · S-HNI ₹2–10L · B-HNI > ₹10L). A category is omitted when its
   * reservation isn't set, and the whole block is omitted when the reservation
   * table hasn't been filled — an estimate presented as fact is worse than
   * showing nothing.
   */
  const resv: any = exAll?.shareResv;
  if (resv && cr && lot > 0 && upper > 0) {
    const pctOf = (k: string): number => {
      const raw = resv?.[k];
      const v = Number(String(raw?.pct ?? '').replace(/[^\d.]/g, ''));
      return raw?.on && Number.isFinite(v) && v > 0 ? v : 0;
    };
    const totalShares = (cr * 1e7) / upper;
    const perLot = lot * upper;                                   // ₹ for one lot
    const minLots = (floorAmt: number) => Math.floor(floorAmt / perLot) + 1;
    const formsFor = (pct: number, lots: number): number | undefined =>
      pct > 0 && lots > 0 ? Math.max(1, Math.round((totalShares * pct / 100) / (lots * lot))) : undefined;

    /**
     * Applications for 1x — same formula the subscription page uses (see
     * ipoCalc.ts::subscriptionTable): Retail ÷ lotSize, HNI ÷ sHNI-min-shares
     * where sHNI-min = ceil(₹2L / (lot × priceMax)) × lot. Bypasses
     * `computeIssue.appsFor1x` which returned undefined for many records —
     * operator report 2026-09-22: the block was silently hidden on every IPO.
     */
    /* Shared with `subscriptionTable()` and `lotLadder()`. This block used one
       ₹2 L divisor for BOTH HNI bands and a single lot for retail, so bHNI ran
       ~4.8× high on every issue and SME retail 2× high (2026-09-29). */
    const minApp = (cat: string): number =>
      minAllotmentShares(cat, { lotSize: lot, priceCap: upper, sme: ipo.type === 'sme' });
    const bookOf = (k: string): number => {
      const row = resv?.[k];
      if (!row) return 0;
      /* UPPER band first — the industry convention, and what `directOf()` and
         `reservation()` both use. This preferred `sharesLower` until
         2026-09-28, so the card's "Applications required for 1×" block and the
         Live Subscription table printed TWO answers to the same question on
         the SAME page: ORIENTCABL showed Retail 1,36,152 in the block and
         1,29,144 in the table, 7,008 apart, with the 4.93× multiple computed
         against the second. Found by grepping for the convention after fixing
         `reservation()` — three readers honoured it, two did not. */
      const direct = Number(row.sharesUpper) > 0 ? Number(row.sharesUpper)
        : Number(row.sharesLower) > 0 ? Number(row.sharesLower) : 0;
      if (direct > 0) return direct;
      const p = pctOf(k);
      return p > 0 ? (totalShares * p) / 100 : 0;
    };
    const formsForCat = (k: string) => {
      const b = bookOf(k);
      const m = minApp(k);
      return b > 0 && m > 0 ? Math.round(b / m) : undefined;
    };
    const retail = formsForCat('retail');
    const sHni = formsForCat('hni2');
    const bHni = formsForCat('hni');
    if (retail || sHni || bHni) f.formsFor1x = { retail, sHni, bHni };
    /*
     * APPLICATIONS RECEIVED — THE OPERATOR’S OWN FIGURE AND NOTHING ELSE.
     *
     * This used to FALL BACK TO A DERIVATION, and the detail page published
     * it under the same label the subscription pages use for the exchange’s
     * real count. On JPL that read **50,63,770 against 29,21,732** — and the
     * Application-wise table LOWER DOWN THE SAME PAGE said 29,16,171, so the
     * page disagreed with itself by 21 lakh (operator report, 2026-10-21).
     *
     * THE DERIVATION WAS NEVER A COUNT OF APPLICATIONS. It was
     * `forms-for-1x × the SHARE-wise multiple` — how many 1×-sized
     * applications’ worth of SHARES were bid, which over-counts wherever
     * anybody bids more than the minimum, i.e. always. It also read
     * `sub.snii` / `sub.bnii`, keys this codebase has never stored, so both
     * HNI bands silently fell through to the NII ROLL-UP and neither band’s
     * own multiple was ever used.
     *
     * MEASURED BEFORE REMOVING IT: of 1,304 visible records, **0 lose a
     * figure**. Every record the derivation could fire on also carries
     * exchange bid counts, so it only ever spoke where it was wrong.
     * `LiveSubscription` falls through to `total.bidCount` — the exact
     * expression the hub tile uses — so the two pages print one number.
     *
     * `noOfApp` is the legacy name for the same operator observation.
     */
    const entered = Number(String(exAll?.applicationsReceived ?? exAll?.noOfApp ?? '').replace(/[^\d]/g, ''));
    if (Number.isFinite(entered) && entered > 0) f.totalApps = entered;
  }

  // Financials / objects / strengths / strategies / promoters are OPERATOR-ENTERED
  // only. If the operator hasn't filled them in via the admin IPO form, the
  // detail page simply omits those sections — an honest absence is better
  // than a fabricated table of 4-year revenue or a generic "Experienced
  // promoters and management team" string presented as if it came from the
  // RHP. Removed on 2026-09-16 alongside the MOCK catalog cleanup.
  if (Array.isArray(exAll?.financialRows) && exAll.financialRows.length) {
    f.financialRows = exAll.financialRows;
    f.financialYears = Array.isArray(exAll?.financialYears) && exAll.financialYears.length
      ? exAll.financialYears
      : ['FY26', 'FY25', 'FY24', 'FY23'];
  }
  if (Array.isArray(exAll?.objects) && exAll.objects.length) {
    f.objects = exAll.objects;
  }
  // ipo.objectsOfIssue (operator's rich HTML) renders on its own path in
  // IpoDetailView — no synthesis needed here.
  if (Array.isArray(exAll?.strengths) && exAll.strengths.length) {
    f.strengths = exAll.strengths.filter(Boolean).map((s: any) => String(s));
  }
  if (Array.isArray(exAll?.strategies) && exAll.strategies.length) {
    f.strategies = exAll.strategies.filter(Boolean).map((s: any) => String(s));
  }
  if (Array.isArray((ipo as any).promoters) && (ipo as any).promoters.length) {
    f.promoters = (ipo as any).promoters;
  } else if (Array.isArray(exAll?.promoters) && exAll.promoters.length) {
    f.promoters = exAll.promoters.filter(Boolean).map((s: any) => String(s));
  }
  f.faqs = [
    { q: `What is the minimum investment in the ${ipo.name} IPO?`, a: `One lot of ${lot} shares — ₹${(ipo.minAmount ?? 0).toLocaleString('en-IN')} at the upper price band of ₹${upper}.` },
    { q: 'How many bids can I place?', a: 'Up to 3 bids per application. Retail applications are capped at ₹2,00,000; above that you must apply in the HNI category.' },
    { q: 'When are the funds debited?', a: 'Funds are blocked via a UPI mandate at application and debited only on allotment. If shares are not allotted, the block is released automatically.' },
    { q: 'When will the shares list?', a: `Tentative listing on ${ipo.listingDate ?? 'the listing date'} on ${exchangeLabels(f.exchanges, ' / ') || (ipo.type === 'sme' ? 'NSE SME' : 'NSE & BSE')}.` },
  ];
  return f;
}


/** Published news posts (public; empty on failure). */
export interface PostView {
  slug: string; title: string; excerpt?: string | null; coverUrl?: string | null;
  ipoSymbol?: string | null; tags: string[]; author?: string | null; publishedAt?: string | null;
  body?: string;
}
export async function getPosts(limit = 24, ipo?: string): Promise<PostView[]> {
  return safeGet<PostView[]>(`/posts?limit=${limit}${ipo ? `&ipo=${encodeURIComponent(ipo)}` : ''}`, []);
}
export async function getPost(slug: string): Promise<PostView | null> {
  return safeGet<PostView | null>(`/posts/${encodeURIComponent(slug)}`, null);
}
/** Slugs for static generation — never empty (`output: export` needs ≥1 param). */
export async function postSlugs(): Promise<string[]> {
  const posts = await getPosts(60);
  const slugs = posts.map((p) => p.slug);
  return slugs.length ? slugs : ['welcome-to-investoyard'];
}

/** Admin-managed homepage banner slides (public; empty on failure). */
export interface BannerView {
  id: string; title: string; subtitle?: string | null; imageUrl?: string | null;
  linkUrl?: string | null; ctaLabel?: string | null;
}
export async function getBanners(): Promise<BannerView[]> {
  return safeGet<BannerView[]>('/banners', []);
}

/**
 * The archive's page of finished issues — filtered, sorted and counted on the
 * SERVER. It used to pull the whole catalog and filter in the browser, which
 * was fine at twelve rows and is not at two thousand.
 */
export interface ArchivePage { rows: IpoFull[]; total: number; page: number; perPage: number; years: string[] }
export async function getArchive(q: {
  year?: string; month?: string; board?: string; q?: string; page?: number; perPage?: number;
}): Promise<ArchivePage> {
  const sp = new URLSearchParams();
  if (q.year && q.year !== 'all') sp.set('year', q.year);
  if (q.month && q.month !== 'all') sp.set('month', q.month);
  if (q.board && q.board !== 'all') sp.set('board', q.board);
  if (q.q && q.q.trim()) sp.set('q', q.q.trim());
  if (q.page) sp.set('page', String(q.page));
  if (q.perPage) sp.set('perPage', String(q.perPage));
  const empty: ArchivePage = { rows: [], total: 0, page: 1, perPage: 50, years: [] };
  const r = await safeGet<{ rows: IpoDetail[]; total: number; page: number; perPage: number; years: string[] } | null>(
    `/ipos/archive?${sp.toString()}`, null);
  if (!r) return empty;
  return { ...r, rows: (r.rows ?? []).map(enrich) };
}

/**
 * ONE REQUEST PER PAGE, SHARED. Two components want the live catalogue on a
 * themed page — the explorer and Onyx's desk table — and the response is
 * ~2.8 MB, so a call each is a call too many. A module-level promise cache is
 * the pattern `useLiveIpo` already uses for the same reason on the detail page.
 *
 * BROWSER ONLY. At BUILD time this module persists across all 6,700 page
 * renders in one Node process, so caching there would serve every page the
 * catalogue as it stood when the first page was built — and the build path is
 * already cached by Next's own fetch cache, so there is nothing to win.
 */
let iposShared: Promise<IpoListItem[]> | null = null;

/** The IPO pipeline, baked at build time for the public page (the page re-fetches it live). Empty when the API is down. */
export async function getPipeline(): Promise<import('./pipeline').PipelineList> {
  return safeGet('/ipo-pipeline', { asOn: null, counts: {}, rows: [] });
}

export async function getIpos(): Promise<IpoListItem[]> {
  // API returns IpoDetail[] (mapped to the shared contract); enrich each into a card.
  // On failure safeGet returns [] — empty state, no fake demo rows.
  const run = async () => {
    const list = await safeGet<IpoDetail[]>('/ipos', []);
    return list.map(enrich);
  };
  if (typeof window === 'undefined') return run();
  if (!iposShared) {
    /* SHARED WHILE IN FLIGHT AND FOR A FEW SECONDS AFTER, NEVER LONGER. The
       first cut kept this promise for the life of the tab, so every 60-second
       poll on /subscription and /subscription/v2 got the FIRST response back
       and the live figures froze at page load (operator report, 2026-11-23).
       15 s covers components mounting together; a poll 60 s later fetches.
       An empty answer is never kept: safeGet turns a failure into [], and
       keeping that would hold a page empty after the API recovered. */
    const p = run();
    iposShared = p;
    p.then(
      (list) => {
        if (!list.length) { if (iposShared === p) iposShared = null; return; }
        setTimeout(() => { if (iposShared === p) iposShared = null; }, 15_000);
      },
      () => { if (iposShared === p) iposShared = null; },
    );
  }
  return iposShared;
}

/**
 * Live, upcoming and recently closed IPOs (closed in the last `days` days),
 * ENRICHED exactly as getIpos() enriches them — for the admin dashboard, which
 * must agree with the public pages but has no use for the whole 3 MB catalogue
 * (2026-11-23). Browser only. Throws on failure, so the caller can tell
 * "the API is unreachable" from "nothing is in play".
 */
export async function getRecentIposEnriched(days = 30): Promise<IpoListItem[]> {
  const res = await fetch(apiUrl(`/ipos?view=light&recentDays=${days}`), { cache: 'no-store' });
  if (!res.ok) throw new Error(`IPO list: HTTP ${res.status}`);
  return ((await res.json()) as IpoDetail[]).map(enrich);
}

export async function getIpoDetail(symbol: string): Promise<IpoFull | undefined> {
  // Live API only — no MOCK fallback (the placeholder-symbol page renders "not found"
  // when the API is unreachable rather than serving a fake company card).
  const fromApi = await safeGet<IpoDetail | null>(`/ipos/by-symbol/${symbol}`, null);
  if (fromApi) return { ...enrich(fromApi), live: true };
  return undefined;
}

/* `mockIpoBySymbol()` and `mockIpos()` were here, kept as no-ops after the mock
   catalogue was deleted so their callers would still compile. That cost more
   than it saved: the Portfolio watchlist looked each starred symbol up through
   the first one, got `undefined` every time, and rendered NOTHING — an empty
   tab for everyone who had ever starred an IPO, with the server holding their
   list perfectly well. The application card's allotment/listing line died the
   same way. A stub that silently answers "nothing" is worse than a missing
   function, which the compiler would have named. Both callers now read real
   data; use getIpos() or getIpoDetail(). */

/** Symbols to statically generate — the live DB list at build time.
 *  `output: export` rejects a dynamic route with zero params, so when the
 *  catalog is empty at build time we emit a single lightweight placeholder
 *  handle (`no-ipos`) so the build succeeds; the route's page falls back to
 *  a client-side live fetch, which is what actually populates it in a
 *  browser once the API is reachable. */
const PLACEHOLDER = ['no-ipos'];
export async function ipoSymbols(): Promise<string[]> {
  const list = await safeGet<IpoDetail[]>('/ipos', []);
  const symbols = list.map((i) => i.symbol);
  return symbols.length ? symbols : PLACEHOLDER;
}

/**
 * Every URL handle the IPO detail route should statically emit — both the
 * SEO-friendly `slug` (new) AND the raw `symbol` (backward compat).
 * External bookmarks still work; new internal links prefer the slug.
 */
export async function ipoUrlHandles(): Promise<string[]> {
  const list = await safeGet<IpoDetail[]>('/ipos', []);
  const handles = new Set<string>();
  for (const i of list) {
    if (i.symbol) handles.add(i.symbol);
    if (i.slug) handles.add(i.slug);
  }
  return handles.size ? [...handles] : PLACEHOLDER;
}
