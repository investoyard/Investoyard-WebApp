import { companyKey } from './sebi-parse';
import { emptyPipeline, type PipelineEventInput, type PipelineFields, type PipelineStatus } from './pipeline-rules';

/**
 * SME IPOs in the pipeline, from NSE Emerge (2026-12-08). Pure: no network, no
 * database — tested against real rows kept in `__fixtures__`.
 *
 * An SME draft is NOT filed with SEBI. It is filed with the exchange, and the
 * exchange approves it ("in-principle approval"), so this is a second source
 * beside SEBI's lists, with its own vocabulary. BSE SME is not covered: BSE's
 * API refuses this server.
 *
 * THE SOURCE is the JSON behind NSE's "Offer Documents → SME" page —
 * `/api/corporates/offerdocs?index=sme&from_date=DD-MM-YYYY&to_date=DD-MM-YYYY`.
 * One row per FILING, carrying the DRHP, RHP and final prospectus links, the
 * draft's status and the issue dates. Three things about it, all measured on
 * the live feed (two years: 397 rows):
 *
 * - A COMPANY CAN HAVE SEVERAL ROWS: a withdrawn draft and its refiling, or a
 *   separate row carrying only the RHP or the prospectus. So rows are grouped
 *   by company before any status is decided.
 * - THE `pan_no` FIELD CANNOT BE TRUSTED: two different companies share one
 *   (Blueocean Ecotech / Badri Cotsyn, Aarish Outdoors / Ravita Engineering).
 *   Grouping is by company name (`companyKey`), never by PAN.
 * - NO APPROVAL DATE IS GIVEN — only the status word. An approval is dated the
 *   day we first saw it, and only after the first load (see `applyNseSme`).
 */

export interface NseOfferDocRow {
  company?: string | null;
  drhpDate?: string | null;
  drhpStatus?: string | null;
  drhpAttach?: string | null;
  rhpDate?: string | null;
  rhpAttach?: string | null;
  fpDate?: string | null;
  fpAttach?: string | null;
  issue_open_date?: string | null;
  issue_close_date?: string | null;
}

export interface NseSmeDoc {
  kind: 'drhp' | 'rhp' | 'prospectus';
  filedOn: string;
  url: string;
  title: string;
}

/** Everything NSE says about one company, all its rows merged. */
export interface NseSmeCompany {
  key: string;
  company: string;
  /** the latest draft's filing day */
  drhpFiledOn: string | null;
  /** the latest draft's status, in our vocabulary; null when NSE gives none */
  draftStatus: PipelineStatus | null;
  /** the RHP or final prospectus, if filed on or after the latest draft */
  rhpFiledOn: string | null;
  issueOpenDate: string | null;
  issueCloseDate: string | null;
  docs: NseSmeDoc[];
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** "05-Dec-2026" → "2026-12-05"; "-", "" and anything else → null. */
export function nseDate(v: string | null | undefined): string | null {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(v ?? '').trim());
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  const d = Number(m[1]);
  if (!mo || d < 1 || d > 31) return null;
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** NSE's draft status word → ours. Unknown words are reported, never guessed. */
export function nseDraftStatus(v: string | null | undefined): PipelineStatus | null | 'unknown' {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'under process') return 'under_review';
  if (s === 'approved') return 'approved';
  if (s === 'withdrawn') return 'withdrawn';
  if (s === 'returned') return 'returned';
  return 'unknown';
}

const link = (v: string | null | undefined) => {
  const s = String(v ?? '').trim();
  return /^https:\/\//i.test(s) ? s : null;
};
const later = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : a ?? b);

/** "NSE's date range" is DD-MM-YYYY. */
export function nseRangeDate(d: Date): string {
  const iso = d.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
}

/** Group the feed's rows by company and merge each group. */
export function groupNseSme(rows: NseOfferDocRow[]): { companies: NseSmeCompany[]; problems: string[] } {
  const problems: string[] = [];
  const groups = new Map<string, NseOfferDocRow[]>();
  for (const r of rows) {
    const key = companyKey(r.company ?? '');
    if (!key) { problems.push('A row had no company name.'); continue; }
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  const companies: NseSmeCompany[] = [];
  for (const [key, g] of groups) {
    // The name as the newest row writes it.
    const byNewest = [...g].sort((a, b) => rowDay(b).localeCompare(rowDay(a)));
    const company = String(byNewest[0].company ?? '').replace(/\s+/g, ' ').trim();

    const drafts = g.filter((r) => nseDate(r.drhpDate)).sort((a, b) => nseDate(a.drhpDate)!.localeCompare(nseDate(b.drhpDate)!));
    const latest = drafts.at(-1) ?? null;
    const drhpFiledOn = latest ? nseDate(latest.drhpDate) : null;
    let draftStatus: PipelineStatus | null = null;
    if (latest) {
      const s = nseDraftStatus(latest.drhpStatus);
      if (s === 'unknown') problems.push(`${company}: unknown draft status "${latest.drhpStatus}".`);
      else draftStatus = s;
    }

    let rhpFiledOn: string | null = null;
    let issueOpenDate: string | null = null;
    let issueCloseDate: string | null = null;
    const docs: NseSmeDoc[] = [];
    const seen = new Set<string>();
    const addDoc = (kind: NseSmeDoc['kind'], on: string | null, url: string | null, label: string) => {
      if (!on || !url || seen.has(url)) return;
      seen.add(url);
      docs.push({ kind, filedOn: on, url, title: `${company} — ${label}` });
    };
    for (const r of g) {
      const d = nseDate(r.drhpDate), rh = nseDate(r.rhpDate), fp = nseDate(r.fpDate);
      addDoc('drhp', d, link(r.drhpAttach), 'Draft Red Herring Prospectus');
      addDoc('rhp', rh, link(r.rhpAttach), 'Red Herring Prospectus');
      addDoc('prospectus', fp, link(r.fpAttach), 'Prospectus');
      // An RHP or prospectus counts only if it is not older than the latest
      // draft: one belonging to a withdrawn earlier attempt says nothing about
      // the current one.
      for (const day of [rh, fp]) if (day && (!drhpFiledOn || day >= drhpFiledOn)) rhpFiledOn = later(rhpFiledOn, day);
      issueOpenDate = later(issueOpenDate, nseDate(r.issue_open_date));
      issueCloseDate = later(issueCloseDate, nseDate(r.issue_close_date));
    }
    // Issue dates older than the latest draft belong to an earlier attempt.
    if (issueOpenDate && drhpFiledOn && issueOpenDate < drhpFiledOn) { issueOpenDate = null; issueCloseDate = null; }
    docs.sort((a, b) => b.filedOn.localeCompare(a.filedOn));
    companies.push({ key, company, drhpFiledOn, draftStatus, rhpFiledOn, issueOpenDate, issueCloseDate, docs });
  }
  return { companies, problems };
}

function rowDay(r: NseOfferDocRow): string {
  return [nseDate(r.drhpDate), nseDate(r.rhpDate), nseDate(r.fpDate)].filter(Boolean).sort().pop() ?? '';
}

export interface NseSmeResult {
  next: PipelineFields;
  issueOpenDate: string | null;
  event: PipelineEventInput | null;
}

/**
 * One company from NSE → its pipeline record.
 *
 * NSE gives the CURRENT state, not a history, so the record simply follows it:
 * an RHP or prospectus on or after the latest draft → `rhp_filed`; otherwise
 * the latest draft's status; a draft with no status → `drhp_filed`.
 *
 * Dates NSE does not give are NOT invented. On the FIRST load (`firstLoad`) an
 * approval, withdrawal or return is left undated; after that, a change is dated
 * `today` — the day we first saw it, at most one fetch interval late.
 */
export function applyNseSme(current: PipelineFields | null, c: NseSmeCompany, today: string, firstLoad: boolean): NseSmeResult {
  const rec: PipelineFields = { ...(current ?? emptyPipeline(c.company)) };
  rec.company = c.company;
  rec.drhpFiledOn = c.drhpFiledOn ?? rec.drhpFiledOn;
  rec.rhpFiledOn = c.rhpFiledOn ?? rec.rhpFiledOn;

  const target: PipelineStatus = c.rhpFiledOn ? 'rhp_filed' : c.draftStatus ?? 'drhp_filed';
  const changed = !current || current.status !== target;
  let on: string | null;
  if (target === 'rhp_filed') on = c.rhpFiledOn;
  else if (target === 'drhp_filed' || target === 'under_review') on = c.drhpFiledOn;
  else on = !current || firstLoad ? null : today;

  if (changed) {
    // A refiling clears the outcome dates of the attempt before it.
    if (target === 'drhp_filed' || target === 'under_review') { rec.approvedOn = null; rec.withdrawnOn = null; rec.returnedOn = null; }
    if (target === 'approved') rec.approvedOn = on;
    if (target === 'withdrawn') rec.withdrawnOn = on;
    if (target === 'returned') rec.returnedOn = on;
    rec.status = target;
    rec.statusOn = on;
  }
  const event: PipelineEventInput | null = changed
    ? { status: target, on, source: 'nse-sme', detail: { drhpFiledOn: c.drhpFiledOn, rhpFiledOn: c.rhpFiledOn, firstLoad } }
    : null;
  return { next: rec, issueOpenDate: c.issueOpenDate, event };
}
