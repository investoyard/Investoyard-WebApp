/**
 * The IPO pipeline (2026-12-07) — the vocabulary, shared by web and mobile so a
 * status reads the same on both (moved here from apps/web/lib/pipeline.ts on
 * 2026-12-08, when the mobile tile was added): companies in the draft-offer process —
 * mainboard drafts with SEBI, SME drafts with NSE Emerge (2026-12-08).
 * One place for the status vocabulary, so the public page, the home card and
 * the admin screen name every status the same way.
 *
 * "SEBI Approved" is the industry's word for what SEBI calls "observations
 * issued" (operator's choice, 2026-12-07); `explain` says what it really means,
 * and every surface that shows it carries that explanation.
 */

export type PipelineStatus =
  | 'drhp_filed' | 'under_review' | 'query_raised' | 'exchange_approval_awaited' | 'other_regulator_awaited'
  | 'on_hold' | 'approved' | 'withdrawn' | 'returned' | 'rhp_filed';

/** `tone` picks one of the outline chip styles — deliberately NOT the IPO stage colours, which are a legend of their own. */
export const PIPELINE_STATUS: Record<PipelineStatus, { label: string; tone: 'muted' | 'info' | 'warn' | 'ok' | 'bad' | 'brand'; explain: string }> = {
  drhp_filed: { label: 'DRHP filed', tone: 'muted', explain: 'The company has filed its draft red herring prospectus (DRHP) with SEBI.' },
  under_review: { label: 'Under SEBI review', tone: 'info', explain: 'SEBI is examining the draft offer document.' },
  query_raised: { label: 'SEBI query raised', tone: 'warn', explain: 'SEBI has asked for clarifications and is waiting for the lead manager’s reply.' },
  exchange_approval_awaited: { label: 'Awaiting exchange approval', tone: 'info', explain: 'SEBI is waiting for the stock exchanges’ in-principle approval.' },
  other_regulator_awaited: { label: 'Awaiting other regulators', tone: 'info', explain: 'SEBI has sought comments from other regulators or government agencies.' },
  on_hold: { label: 'On hold', tone: 'warn', explain: 'SEBI has kept the issue of its observations in abeyance.' },
  approved: { label: 'SEBI Approved', tone: 'ok', explain: 'SEBI has issued its observations on the draft offer document. This is not an endorsement of the issue.' },
  withdrawn: { label: 'Withdrawn', tone: 'bad', explain: 'The draft offer document was withdrawn.' },
  returned: { label: 'Returned by SEBI', tone: 'bad', explain: 'SEBI returned the draft offer document.' },
  rhp_filed: { label: 'RHP filed', tone: 'brand', explain: 'The company has filed its red herring prospectus (RHP) — the issue’s dates and price band are usually announced next.' },
};

/** The groups the public page filters on. "In review" covers every stage SEBI is still working through. */
export const PIPELINE_GROUPS: { key: string; label: string; statuses: PipelineStatus[] }[] = [
  { key: 'all', label: 'All', statuses: [] },
  { key: 'review', label: 'In review', statuses: ['under_review', 'query_raised', 'exchange_approval_awaited', 'other_regulator_awaited', 'on_hold'] },
  { key: 'approved', label: 'Approved', statuses: ['approved'] },
  { key: 'rhp', label: 'RHP filed', statuses: ['rhp_filed'] },
  { key: 'filed', label: 'DRHP filed', statuses: ['drhp_filed'] },
  { key: 'opened', label: 'Opened', statuses: [] },
  { key: 'closed', label: 'Withdrawn / returned', statuses: ['withdrawn', 'returned'] },
];

export const DOC_LABEL: Record<string, string> = {
  drhp: 'DRHP', udrhp: 'UDRHP', addendum: 'Addendum', corrigendum: 'Corrigendum', rhp: 'RHP', prospectus: 'Prospectus', notice: 'Notice', other: 'Document',
};

export interface PipelineDoc { kind: string; filedOn: string; title: string; url: string; pageUrl: string; abridgedUrl: string | null }
export interface PipelineRow {
  id: string;
  company: string;
  board: string;
  status: PipelineStatus;
  statusOn: string | null;
  leadManager: string | null;
  issueType: string | null;
  preFiling: boolean;
  drhpFiledOn: string | null;
  approvedOn: string | null;
  rhpFiledOn: string | null;
  withdrawnOn: string | null;
  returnedOn: string | null;
  inLatestReport: boolean;
  ipoSymbol: string | null;
  /** the catalogue IPO's open date once linked, else the open date NSE publishes (SME) */
  ipoOpenDate?: string | null;
  documents: PipelineDoc[];
  /** the company's logo: uploaded or found automatically, else the linked IPO's (2026-12-09) */
  logoUrl?: string | null;
  /** read from the DRHP's cover pages, when it has been (2026-12-09) */
  size?: PipelineSize | null;
  brlms?: string[];
}

/**
 * What the DRHP's cover pages state (2026-12-09). Every figure is optional: a
 * draft usually states SHARE COUNTS only, because the price is not fixed yet —
 * "₹ [●] million" is not a figure, so it is left out rather than guessed.
 */
export interface PipelineLeg { shares?: number; crore?: number }
export interface PipelineSize { fresh?: PipelineLeg; ofs?: PipelineLeg; total?: PipelineLeg }
export interface PipelineDetails extends PipelineSize {
  company?: string;
  brlms: string[];
  registrar?: string;
  website?: string;
  promoters: string[];
  exchanges: string[];
  faceValue?: number;
  mechanism?: 'book built' | 'fixed price';
  /**
   * From an RHP's cover pages, when stated (2026-12-11). An RHP usually carries
   * the bid/offer dates; the price band and lot size often come later in the
   * price-band advertisement, so they are frequently absent. Dates YYYY-MM-DD.
   */
  anchorDate?: string;
  openDate?: string;
  closeDate?: string;
  priceBand?: { min: number; max: number };
  lotSize?: number;
  /** ₹ per share off the issue price for the employee reservation */
  employeeDiscount?: number;
  /** the document it was read from */
  doc?: { kind: string; filedOn: string; url: string };
  readAt?: string;
}

const trim2 = (n: number) => String(Math.round(n * 100) / 100);
/** 19700000 → "1.97 Cr", 6500000 → "65 L", 45000 → "45,000" (Indian units, as the market writes share counts). */
export function shareCountText(n: number): string {
  if (n >= 1e7) return `${trim2(n / 1e7)} Cr`;
  if (n >= 1e5) return `${trim2(n / 1e5)} L`;
  return Math.round(n).toLocaleString('en-IN');
}
/** Two initials for a company with no logo: "Gujarat Victory Forgings Limited" → "GV". The same on web and mobile. */
export function companyInitials(name: string): string {
  const words = String(name ?? '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/)
    .filter((w) => w && !/^(limited|ltd|private|pvt|the|and|of|india)$/i.test(w));
  return (words.slice(0, 2).map((w) => w[0]).join('') || String(name ?? '').slice(0, 2)).toUpperCase();
}

/** 1250 → "₹1,250 Cr", 49.5 → "₹49.5 Cr". */
export function croreText(n: number): string {
  return n >= 100 ? `₹${Math.round(n).toLocaleString('en-IN')} Cr` : `₹${trim2(n)} Cr`;
}
const legText = (l?: PipelineLeg) => (l?.crore ? croreText(l.crore) : l?.shares ? `${shareCountText(l.shares)} shares` : null);

/**
 * The issue size as the document states it, in one line — the same on web and
 * mobile. Rupees when stated; otherwise share counts, labelled as shares. No
 * figure is derived from a price the document does not give.
 *   "₹1,250 Cr · Fresh ₹500 Cr + OFS ₹750 Cr"
 *   "1.97 Cr shares · Fresh 65 L shares + OFS 1.32 Cr shares"
 */
export function pipelineSizeText(s: PipelineSize | null | undefined): string | null {
  if (!s) return null;
  const { fresh, ofs, total } = s;
  let head: string | null = null;
  if (total?.crore) head = croreText(total.crore);
  else if (fresh && ofs && fresh.crore && ofs.crore) head = croreText(fresh.crore + ofs.crore);
  else if (total?.shares) head = `${shareCountText(total.shares)} shares`;
  else if (fresh && ofs && fresh.shares && ofs.shares && !fresh.crore && !ofs.crore) head = `${shareCountText(fresh.shares + ofs.shares)} shares`;
  const f = legText(fresh), o = legText(ofs);
  const parts = f && o ? `Fresh ${f} + OFS ${o}` : f ? (head ? 'Fresh issue' : `Fresh ${f}`) : o ? (head ? 'Offer for sale' : `OFS ${o}`) : null;
  if (!head) return parts;
  return parts ? `${head} · ${parts}` : head;
}
export interface PipelineList { asOn: string | null; counts: Record<string, number>; rows: PipelineRow[] }
export interface PipelineSummary { asOn: string | null; counts: Record<string, number>; recentApprovals: { company: string; approvedOn: string | null; board?: string }[] }

/**
 * A status as a reader should see it, for its board. An SME draft is reviewed
 * and approved by NSE Emerge, not SEBI, so the SME wording names NSE; saying
 * "SEBI Approved" there would credit the wrong regulator.
 */
export function pipelineStatus(status: string, board: string | null | undefined) {
  const base = PIPELINE_STATUS[status as PipelineStatus] ?? PIPELINE_STATUS.drhp_filed;
  if (board !== 'sme') return base;
  if (status === 'approved') return { ...base, label: 'NSE Approved', explain: 'NSE Emerge has given its in-principle approval to the draft offer document. This is not an endorsement of the issue.' };
  if (status === 'under_review') return { ...base, label: 'Under NSE review', explain: 'NSE Emerge is examining the draft offer document.' };
  if (status === 'returned') return { ...base, label: 'Returned by NSE', explain: 'NSE Emerge returned the draft offer document.' };
  if (status === 'drhp_filed') return { ...base, explain: 'The company has filed its draft offer document with NSE Emerge.' };
  if (status === 'rhp_filed') return { ...base, label: 'RHP / prospectus filed', explain: 'The company has filed its red herring prospectus or prospectus — the issue dates are usually announced next.' };
  return base;
}

export const PIPELINE_BOARDS = [{ key: 'all', label: 'All boards' }, { key: 'mainboard', label: 'Mainboard' }, { key: 'sme', label: 'SME' }] as const;

/**
 * Has this company's IPO already opened? Then it is no longer in the pipeline:
 * it sits in the 'Opened' group (linking to its IPO page when we carry it)
 * instead of reading as still DRHP- or RHP-filed. India day, so no reader's
 * timezone moves it.
 */
export function pipelineOpened(r: PipelineRow, today: string): boolean {
  return !!(r.ipoOpenDate && r.ipoOpenDate <= today);
}

/** Which filter group a row belongs to. */
export function pipelineGroupOf(r: PipelineRow, today: string): string {
  if (pipelineOpened(r, today)) return 'opened';
  return PIPELINE_GROUPS.find((g) => g.statuses.includes(r.status))?.key ?? 'filed';
}

/** "2026-12-04" → "4 Dec 2026". Text dates, so no timezone can move them. */
export function pipelineDate(d: string | null | undefined): string {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return '—';
  const [y, m, day] = d.split('-').map(Number);
  return `${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
}
