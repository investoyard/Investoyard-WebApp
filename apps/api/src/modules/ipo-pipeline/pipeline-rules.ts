import type { FilingKind, SebiFiling, SebiReviewStatus, SebiStatusRow, SebiYearlyRow } from './sebi-parse';

/**
 * How a SEBI filing or a status-report row changes a company's pipeline record
 * (2026-12-07). Pure, so the rules are tested apart from the fetcher.
 *
 * TWO SOURCES, ONE RECORD. The filing lists say a DRHP or RHP was filed; the
 * weekly report says where the draft stands. Neither may undo what the other
 * established later: an RHP filed on 1 Dec outranks a report row about a draft
 * received in June, and a DRHP filed after a withdrawal is a REFILING.
 */

export type PipelineStatus = 'drhp_filed' | SebiReviewStatus | 'rhp_filed';

export const PIPELINE_STATUSES: PipelineStatus[] = [
  'drhp_filed', 'under_review', 'query_raised', 'exchange_approval_awaited', 'other_regulator_awaited', 'on_hold',
  'approved', 'withdrawn', 'returned', 'rhp_filed',
];

/** The fields the rules read and write. A database row satisfies it. */
export interface PipelineFields {
  company: string;
  status: PipelineStatus | string;
  statusOn: string | null;
  leadManager: string | null;
  issueType: string | null;
  preFiling: boolean;
  drhpFiledOn: string | null;
  receivedOn: string | null;
  lastCommunicationOn: string | null;
  approvedOn: string | null;
  withdrawnOn: string | null;
  returnedOn: string | null;
  rhpFiledOn: string | null;
  statusAsOn: string | null;
}

export interface PipelineEventInput {
  status: PipelineStatus;
  on: string | null;
  source: 'sebi-list' | 'sebi-status' | 'sebi-yearly' | 'nse-sme' | 'admin';
  reportAsOn?: string | null;
  detail?: Record<string, unknown>;
}

export interface RuleResult {
  /** the full record after the change (for a new company: the record to create) */
  next: PipelineFields;
  /** a status change worth recording, or null */
  event: PipelineEventInput | null;
}

export const emptyPipeline = (company: string): PipelineFields => ({
  company, status: 'drhp_filed', statusOn: null, leadManager: null, issueType: null, preFiling: false,
  drhpFiledOn: null, receivedOn: null, lastCommunicationOn: null, approvedOn: null, withdrawnOn: null,
  returnedOn: null, rhpFiledOn: null, statusAsOn: null,
});

const later = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : a ?? b);
const earlier = (a: string | null, b: string | null) => (a && b ? (a < b ? a : b) : a ?? b);
const MAIN_DRAFT: FilingKind[] = ['drhp', 'udrhp'];

/** A filing from SEBI's DRHP or RHP list. */
export function applyFiling(current: PipelineFields | null, f: SebiFiling, listKind: 'drhp' | 'rhp'): RuleResult {
  const rec: PipelineFields = { ...(current ?? emptyPipeline(f.company)) };
  const isNew = !current;
  let event: PipelineEventInput | null = null;
  const set = (status: PipelineStatus, on: string | null) => {
    if (rec.status === status && !isNew) return;
    rec.status = status;
    rec.statusOn = on;
    event = { status, on, source: 'sebi-list', detail: { kind: f.kind, title: f.title } };
  };

  if (MAIN_DRAFT.includes(f.kind)) {
    rec.drhpFiledOn = earlier(rec.drhpFiledOn, f.filedOn);
    if (f.kind === 'udrhp') rec.preFiling = true;
    const closedOn = later(rec.withdrawnOn, rec.returnedOn);
    if (isNew) set('drhp_filed', f.filedOn);
    // A draft filed AFTER a withdrawal or a return is a new attempt.
    else if ((rec.status === 'withdrawn' || rec.status === 'returned') && closedOn && f.filedOn > closedOn) {
      rec.drhpFiledOn = f.filedOn;
      set('drhp_filed', f.filedOn);
    }
  } else if (f.kind === 'rhp') {
    rec.rhpFiledOn = later(rec.rhpFiledOn, f.filedOn);
    set('rhp_filed', f.filedOn);
  } else if (isNew) {
    // An addendum, corrigendum or notice for a company we have not met: its
    // main filing predates what we hold. The list it is on says how far it got.
    set(listKind === 'rhp' ? 'rhp_filed' : 'drhp_filed', null);
  }
  return { next: rec, event };
}

/** A row of SEBI's weekly processing-status report. */
export function applyStatusRow(current: PipelineFields | null, row: SebiStatusRow, asOn: string | null): RuleResult {
  const rec: PipelineFields = { ...(current ?? emptyPipeline(row.company)) };
  const isNew = !current;
  rec.leadManager = row.leadManager || rec.leadManager;
  rec.issueType = row.issueType || rec.issueType;
  rec.preFiling = rec.preFiling || row.preFiling;
  rec.receivedOn = row.receivedOn ?? rec.receivedOn;
  if (row.lastCommunicationOn) rec.lastCommunicationOn = row.lastCommunicationOn;
  rec.statusAsOn = asOn ?? rec.statusAsOn;

  const target = row.status;
  let on: string | null;
  if (row.section === 'VI') {
    on = row.outcomeOn;
    if (target === 'approved') rec.approvedOn = on;
    if (target === 'withdrawn') rec.withdrawnOn = on;
    if (target === 'returned') rec.returnedOn = on;
  } else {
    on = row.lastCommunicationOn ?? asOn;
  }

  // An RHP filed on or after the date this row speaks for has already moved the
  // company past it — the report is about an older step.
  const rowDate = row.section === 'VI' ? row.outcomeOn : row.receivedOn;
  const pastIt = rec.status === 'rhp_filed' && rec.rhpFiledOn && rowDate && rec.rhpFiledOn >= rowDate;
  let event: PipelineEventInput | null = null;
  if (!pastIt && (isNew || rec.status !== target)) {
    rec.status = target;
    rec.statusOn = on;
    event = { status: target, on, source: 'sebi-status', reportAsOn: asOn, detail: { section: row.section } };
  }
  return { next: rec, event };
}

/**
 * A row of SEBI's yearly outcome file (2026-12-08) — HISTORY, so it only fills
 * gaps: the outcome date, lead manager, issue type and receipt date where we
 * hold none. It changes the status in ONE case: a company still at
 * `drhp_filed` (never seen in a weekly report) that SEBI in fact approved,
 * returned or withdrew. A newer state — an RHP, a weekly-report stage — is
 * never overridden, and an outcome OLDER than the draft we hold belongs to an
 * earlier attempt and is ignored.
 */
export function applyYearlyRow(current: PipelineFields, row: SebiYearlyRow): RuleResult {
  const rec: PipelineFields = { ...current };
  const out = row.outcomeOn;
  // An outcome before the draft we hold is about an earlier attempt.
  if (out && rec.drhpFiledOn && out < rec.drhpFiledOn) return { next: rec, event: null };
  rec.leadManager = rec.leadManager || row.leadManager || null;
  rec.issueType = rec.issueType || row.issueType || null;
  rec.receivedOn = rec.receivedOn ?? row.receivedOn;
  if (row.status === 'approved' && !rec.approvedOn) rec.approvedOn = out;
  if (row.status === 'withdrawn' && !rec.withdrawnOn) rec.withdrawnOn = out;
  if (row.status === 'returned' && !rec.returnedOn) rec.returnedOn = out;
  let event: PipelineEventInput | null = null;
  if (rec.status === 'drhp_filed') {
    rec.status = row.status;
    rec.statusOn = out;
    event = { status: row.status, on: out, source: 'sebi-yearly', detail: { leadManager: row.leadManager } };
  }
  return { next: rec, event };
}

/** Edit distance, for spotting a new name that is probably an existing company misspelt. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Existing keys within two edits of `key` — candidates for "is this the same company?". */
export function nearKeys(key: string, keys: Iterable<string>): string[] {
  if (key.length < 8) return [];
  const out: string[] = [];
  for (const k of keys) {
    if (k === key || Math.abs(k.length - key.length) > 2) continue;
    if (editDistance(k, key) <= 2) out.push(k);
  }
  return out;
}
