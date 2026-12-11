/**
 * OPERATOR ALERT EMAILS — which alert goes to whom, and which are switched off
 * (operator ask, 2026-12-09).
 *
 * Until then one address list on Provider Keys → "Operator alerts — email"
 * received every alert, and no alert could be switched off. This module is the
 * ONE place that knows the alert types and the routing rule, so the API (which
 * sends the email and validates a save) and the admin card (which edits it)
 * cannot disagree about what an alert is called or who gets it.
 *
 * Operator decisions, 2026-12-09:
 *  - Switching an alert off stops its EMAIL only. The alert is still raised and
 *    still shows on the admin dashboard and in the bell, so a real problem is
 *    never hidden.
 *  - The "Resolved" email goes to the same people as the opening email.
 *  - A row with its own "Send to" list REPLACES the default list; a blank row
 *    uses the default list.
 *
 * Stored in the existing `alerts` provider row's settings, so there is no
 * schema change: `{ emails: "a@x, b@y", routes: { "<kind>": { on, emails } } }`.
 */

export type OperatorAlertKind =
  | 'login-rejected'
  | 'login-failing'
  | 'feed-stopped'
  | 'no-reservation'
  | 'pipeline-fetch'
  | 'pipeline-approval'
  | 'pipeline-drhp'
  | 'campaign-live-ready'
  | 'campaign-held';

export type OperatorAlertLevel = 'critical' | 'warning' | 'notice';

export interface OperatorAlertType {
  kind: OperatorAlertKind;
  /** What the row is called on the admin card. */
  label: string;
  /** One line on when it is sent. */
  what: string;
  level: OperatorAlertLevel;
}

/** In the order the admin card lists them. */
export const OPERATOR_ALERT_TYPES: readonly OperatorAlertType[] = [
  {
    kind: 'login-rejected',
    label: 'Exchange rejected our login',
    what: 'An exchange refused the password for one of our member logins. Everything using that login is paused until a new password is saved on Exchange Rails.',
    level: 'critical',
  },
  {
    kind: 'login-failing',
    label: 'Exchange login keeps failing',
    what: 'Calls to an exchange have failed for 10 minutes (network or timeout, not a wrong password).',
    level: 'warning',
  },
  {
    kind: 'feed-stopped',
    label: 'Exchange feed stopped updating',
    what: "One exchange's subscription figures for an open IPO stopped changing during bidding while the other exchange's kept moving.",
    level: 'critical',
  },
  {
    kind: 'no-reservation',
    label: 'IPO has no reservation table',
    what: "An open or upcoming IPO has no reservation split, so its subscription can't be worked out.",
    level: 'critical',
  },
  {
    kind: 'pipeline-fetch',
    label: 'IPO pipeline fetch failed',
    what: "Reading SEBI's or NSE's IPO filings failed.",
    level: 'warning',
  },
  {
    kind: 'pipeline-approval',
    label: 'New SEBI / NSE approvals',
    what: 'A company in the IPO pipeline was approved by SEBI or NSE. A notice, not a fault.',
    level: 'notice',
  },
  {
    kind: 'pipeline-drhp',
    label: 'New DRHPs / RHPs filed',
    what: 'A company filed a draft offer document (DRHP) or a red herring prospectus (RHP) with SEBI or NSE. The email carries the issue size, BRLMs, registrar and other details read from its cover pages, and for an RHP the dates, price band and lot size when stated. A notice, not a fault.',
    level: 'notice',
  },
  {
    kind: 'campaign-live-ready',
    label: 'Campaign live post ready',
    what: "A campaign's live subscription or milestone post has its figures and is ready to post from Admin → Campaigns → Posts due. A notice, not a fault.",
    level: 'notice',
  },
  {
    kind: 'campaign-held',
    label: 'Campaign post held',
    what: "A campaign's live post was held because its figures could not be trusted (none yet, too old, an exchange feed stopped, or lower than what was already posted). Someone with approval rights can release it.",
    level: 'warning',
  },
];

export const OPERATOR_ALERT_KINDS: readonly OperatorAlertKind[] = OPERATOR_ALERT_TYPES.map((t) => t.kind);

export const isOperatorAlertKind = (v: unknown): v is OperatorAlertKind =>
  typeof v === 'string' && (OPERATOR_ALERT_KINDS as readonly string[]).includes(v);

export const operatorAlertType = (kind: OperatorAlertKind): OperatorAlertType =>
  OPERATOR_ALERT_TYPES.find((t) => t.kind === kind)!;

/** More than this in one box is a mistake, not a mailing list. */
export const ALERT_MAX_RECIPIENTS = 20;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface AlertRoute { on: boolean; emails: string }

export interface AlertRoutingSettings {
  /** The default recipients, comma-separated. Blank = the built-in default. */
  emails?: string;
  routes?: Partial<Record<OperatorAlertKind, Partial<AlertRoute>>>;
}

/**
 * Split a typed list on commas, semicolons or whitespace. Duplicates are
 * dropped case-insensitively, keeping the first spelling.
 */
export function parseEmailList(raw: unknown): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const part of String(raw ?? '').split(/[\s,;]+/)) {
    const s = part.trim();
    if (!s) continue;
    if (!EMAIL_RE.test(s)) { invalid.push(s); continue; }
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    valid.push(s);
  }
  return { valid, invalid };
}

/**
 * Who gets this kind of alert email.
 *
 *  - `settings` null means the card is disabled or was never saved: every
 *    alert goes to `fallback`, which is how it behaved before this existed.
 *  - A kind with no saved row is ON and uses the default list, so an alert
 *    type added later is never silently dropped.
 *  - An empty array means the email is switched off for this kind.
 */
export function alertRecipients(
  settings: AlertRoutingSettings | null | undefined,
  kind: OperatorAlertKind,
  fallback: readonly string[],
): string[] {
  if (!settings) return [...fallback];
  const route = settings.routes?.[kind];
  if (route && route.on === false) return [];
  const own = parseEmailList(route?.emails).valid;
  if (own.length) return own;
  const def = parseEmailList(settings.emails).valid;
  return def.length ? def : [...fallback];
}

/** Why a save would be refused, one sentence per problem. Empty = fine. */
export function alertRoutingProblems(settings: AlertRoutingSettings | null | undefined): string[] {
  const out: string[] = [];
  const check = (label: string, raw: unknown) => {
    const { valid, invalid } = parseEmailList(raw);
    if (invalid.length) {
      out.push(`${label}: ${invalid.map((s) => `"${s}"`).join(', ')} ${invalid.length === 1 ? 'is not an email address' : 'are not email addresses'}.`);
    }
    if (valid.length > ALERT_MAX_RECIPIENTS) out.push(`${label}: at most ${ALERT_MAX_RECIPIENTS} addresses.`);
  };
  check('Default recipients', settings?.emails);
  for (const t of OPERATOR_ALERT_TYPES) {
    const r = settings?.routes?.[t.kind];
    if (r) check(t.label, r.emails);
  }
  return out;
}

/**
 * The shape that gets stored: known kinds only, `on` a real boolean, each list
 * re-joined as "a@x, b@y". Call after `alertRoutingProblems` came back empty.
 */
export function cleanAlertRouting(settings: AlertRoutingSettings | null | undefined): Required<AlertRoutingSettings> {
  const routes: Partial<Record<OperatorAlertKind, AlertRoute>> = {};
  for (const t of OPERATOR_ALERT_TYPES) {
    const r = settings?.routes?.[t.kind];
    if (!r) continue;
    routes[t.kind] = { on: r.on !== false, emails: parseEmailList(r.emails).valid.join(', ') };
  }
  return { emails: parseEmailList(settings?.emails).valid.join(', '), routes };
}
