/**
 * @investoyard/shared-types — one contract for api, web, and mobile.
 * View/DTO types only (no server internals), plus the pure bid engine
 * (packages/shared-types/src/bidEngine.ts) shared by every apply surface.
 * Keep in sync with the API responses.
 */

export * from './bidEngine';
export * from './glossary';
export * from './format';
export * from './issueRules';
export * from './computeIssue';
export * from './stage';
export * from './moment';
export * from './feedHealth';
export * from './operatorAlerts';
export * from './issueSize';
export * from './holidays';
export * from './carveouts';
export * from './minApplication';
export * from './offerTotals';
export * from './issueInputs';
export * from './ipoDerive';
export * from './demat';
import type { DematAccountView } from './demat';

export type IpoType = 'mainboard' | 'sme';
export type IpoStatus = 'upcoming' | 'open' | 'closed' | 'listed' | 'withdrawn';
export type Depository = 'NSDL' | 'CDSL';
export type ApplyMethod = 'native' | 'pdf';

export type ApplicationStatus =
  | 'draft' | 'submitted' | 'dp_verified' | 'dp_failed' | 'mandate_pending'
  | 'upi_blocked' | 'confirmed' | 'allotted' | 'not_allotted' | 'released'
  | 'rejected' | 'failed'
  /** withdrawn by the operator or the investor — distinct from 'released' (money back) */
  | 'cancelled';

/**
 * Statuses that are NOT a live application — a bid that never reached the
 * exchange or was turned away by it.
 *
 * LIFTED VERBATIM out of the apply screen, where it was an inline `DEAD` array.
 * It decides whether an applicant has already applied for an issue, so a second
 * reading of it elsewhere is how two screens come to disagree about whether a
 * family is in an issue — and the Moments engine needs exactly this answer to
 * decide whether to show them a result.
 *
 * `cancelled` IS DELIBERATELY ABSENT, because that is what the apply screen has
 * always done and this change is meant to move the rule, not rewrite it. Worth
 * settling: a cancelled application arguably should not block re-applying, but
 * adding it here changes who the apply picker lets through, which is its own
 * measured change.
 */
export const DEAD_APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  'draft',
  'failed',
  'rejected',
] as const;

export const isLiveApplication = (status: ApplicationStatus): boolean =>
  !DEAD_APPLICATION_STATUSES.includes(status);

export interface IpoListItem {
  id: string;
  symbol: string;
  /** SEO-friendly slug used in the public URL — `/ipos/<slug>`.
   *  Undefined on legacy rows until the backfill runs; readers fall
   *  back to `symbol` for the URL when absent. */
  slug?: string;
  name: string;
  type: IpoType;
  status: IpoStatus;
  openDate?: string;
  closeDate?: string;
  priceBandMin?: number;
  priceBandMax?: number;
  lotSize?: number;
  minAmount?: number;
  /** overall subscription (× times), for the list signal */
  subscriptionTimes?: number;
  /**
   * Per-category subscription rows, and when the poller last wrote them.
   *
   * THE LIST ENDPOINT HAS ALWAYS SENT BOTH and the type never declared them,
   * so every reader cast through `any` — the same hazard as
   * `ApplicationView.investorProfileId`, and the reason the day-wise modal
   * could say "no fetch is added" while nothing documented why. Declared here
   * because a hero card showing a live multiple needs them.
   *
   * `subscriptionAsOf` is a RAW ISO string: format it where it is rendered,
   * never at the call site. Passing it already-formatted is what had the detail
   * page printing "Updated 2026-10-22T09:48:09.015Z" to customers.
   */
  subscription?: SubscriptionRow[];
  subscriptionAsOf?: string;
  /** grey-market premium per share (unofficial — always render with disclaimer) */
  gmp?: number;
  /** GMP as % of upper price band (semantic up/down color) */
  gmpPct?: number;
  listingGainPct?: number;
}

export interface IpoDetail extends IpoListItem {
  about?: string;
  objectsOfIssue?: string;
  issueSize?: string;
  registrar?: string;
  listingDate?: string;
  allotmentDate?: string;
  /* `subscription` and `subscriptionAsOf` are INHERITED from IpoListItem — the
     list endpoint sends them too. They were declared here as well, identically,
     which TS allows and which is how a parent and a child come to disagree
     about a field the day one of them is widened. */
  /** admin per-IPO switch for the live subscription poller */
  autoPollSubscription?: boolean;
  financials?: { label: string; value: string }[];
  documents?: { type: string; url: string }[];
  /** SME issues — per the Mar-2025 ICDR norms */
  smeCompliance?: { meetsNorms?: boolean; ebitdaTest?: boolean; ofsPct?: number; gcpPct?: number };
  /** Reserved applicant quotas this issue offers, e.g. ["shareholder","employee"]. */
  reservations?: string[];
}

export type ConsentType = 'service' | 'marketing' | 'data_sharing_rail' | 'analytics';

/** A versioned consent notice the client must show before capturing consent (DPDP). */
export interface ConsentNotice {
  type: ConsentType;
  version: string;
  summary: string;
}

/** One family member's bid inside a bulk apply. */
export interface BulkApplicant {
  investorProfileId: string;
  /** Which demat this applicant credits to. Omit or null = the profile default. */
  dematAccountId?: string | null;
  lots: number;
  atCutoff?: boolean;
  bidPrice?: number;
  applicantType?: ApplicantCategory;
}

/** Family / group apply — submitted to the rail as ONE addbulk call (≤100). */
export interface CreateBulkApplicationInput {
  ipoId: string;
  category: string;
  applicants: BulkApplicant[];
  applyMethod: 'native';
  dataSharingConsent: boolean;
  consentNoticeVersion?: string;
}

/** An in-app / push notification (allotment, listing, status). */
export interface NotificationView {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, any>;
  read: boolean;
  createdAt: string;
}

/** A recorded consent (grant/withdraw history) — the DPDP data-principal view. */
export interface ConsentView {
  id: string;
  type: ConsentType;
  noticeVersion: string;
  grantedAt: string;
  withdrawnAt: string | null;
  active: boolean;
  channel?: string;
}

export interface IpoGmpView {
  value?: number;
  trend?: 'up' | 'down' | 'flat';
  asOf?: string;
  disclaimer: string;
}

export interface SubscriptionRow {
  // The full ipopremium-style breakdown:
  //   qib     — QIB (institutional)
  //   hni     — HNI (10 L+, Big / "HNIAT")
  //   hni2    — HNI (2-10 L, Small / "HNIBT")
  //   nii     — combined hni + hni2, for compact readers that want one NII line
  //   retail / employee / shareholder / total
  category: 'qib' | 'hni' | 'hni2' | 'nii' | 'retail' | 'employee' | 'shareholder' | 'total';
  /** number of applications/bids in this category (= nseBids + bseBids) */
  bidCount?: number;
  /** subscription by APPLICATIONS (bids ÷ max allottees) — retail allotment-odds driver */
  applicationsSubscribed?: number;
  timesSubscribed: number;
  asOf: string;
  // Per-exchange breakdown — matches the additive IpoSubscription columns
  // populated by the poller. Useful for the day-wise report page and for a
  // "NSE / BSE split" view under the LiveSubscription card. BSE per-category
  // bid counts are back-solved from NSE's shares-per-bid ratio (see the
  // `bucketize` note in apps/api subscription.service.ts).
  nseShares?: number;
  bseShares?: number;
  nseBids?: number;
  bseBids?: number;
}

export interface ProfileView {
  id: string;
  relationship: 'self' | 'spouse' | 'child' | 'mother' | 'father' | 'parent' | 'sibling' | 'other';
  fullName: string;
  pan: string;            // masked
  /** The profile's OWN demat — its default. Unchanged, and still what every
   *  existing reader uses; `demats[0]` is the same account. */
  depository: Depository;
  dpId: string;
  clientId: string;
  /**
   * EVERY demat on this profile, default first, built server-side by
   * `dematAccountsFor()` so no client re-derives the join (2026-10-08).
   * Always at least one. Optional on the type only so an older client that has
   * not been rebuilt still compiles.
   */
  demats?: DematAccountView[];
  hasUpi: boolean;
  hasBank: boolean;
  kycStatus: 'unverified' | 'verified' | 'failed';
}

export interface ApplicationView {
  id: string;
  ipoId: string;
  /**
   * Which applicant placed it. `toView` has always sent this and the interface
   * never declared it, so web read it off the row through a local type — and a
   * field the API populates but the type does not declare is the same hazard as
   * one the type declares and nothing populates: the next surface that needs it
   * reaches for `any`. The apply picker needs it to tell an applicant who has
   * already applied for this issue from one who has not.
   *
   * Optional because a partner-API print carries no profile (`investorProfileId`
   * is nullable with ON DELETE SET NULL).
   */
  investorProfileId?: string;
  ipoSymbol?: string;
  ipoName?: string;
  status: ApplicationStatus;
  applyMethod: ApplyMethod;
  applicantType?: ApplicantCategory;
  amount: number;
  applicationNumber?: string;
  amountBlocked?: number;
  /** Allotment result (populated after the registrar's allotment is recorded). */
  allottedLots?: number;
  allottedAmount?: number;
  refundAmount?: number;
  allottedAt?: string;
  /** Listing-day P&L on the allotted shares (only once the IPO is listed & allotted). */
  ipoStatus?: IpoStatus;
  listingGainPct?: number;
  listingGain?: number;
  /** Live subscription for this application's category (shares basis), while the IPO is open. */
  categorySubscribedTimes?: number;
  /** Estimated retail allotment odds %, derived from by-applications subscription (retail only). */
  allotmentOddsPct?: number;
  /**
   * When the DEPOSITORY confirmed this applicant's demat account and PAN.
   *
   * It is read from the status-event log, not from `status`, because `status`
   * holds only the CURRENT value: an application that has moved on to
   * mandate_pending or allotted no longer says dp_verified while the
   * verification plainly did happen. Absent until `/appdpstatus` has been
   * received for it — nothing else on the platform establishes that a PAN owns
   * a demat account, and `InvestorProfile.kycStatus` in particular does not
   * (it has only ever been written 'unverified').
   */
  dpVerifiedAt?: string;
  /** The two dates the investor is waiting on (YYYY-MM-DD). */
  allotmentDate?: string;
  listingDate?: string;
  /** While 'submitted': applicant details still blocking the exchange bid (UPI / demat). */
  missingDetails?: string[];
  /**
   * The exchange's own sentence about the UPI mandate, and when it was observed.
   *
   * Shown BESIDE our status line, never instead of it: `status` collapses eleven
   * exchange codes onto five of ours, and the three rejections an investor can
   * act on differently — they declined it themselves, the UPI ID was invalid,
   * the sponsor bank refused — all land on `rejected`. Absent until the rail
   * reports on the bid, which is every application today.
   */
  upiStatusText?: string;
  upiStatusAt?: string;
  /**
   * The sponsor-bank unblock request (requirement 1), decided SERVER-SIDE by
   * `mayRequestUnblock` — the UI must not re-derive "is the bank late yet".
   * `unblockAvailable` is set only when the request would succeed;
   * `unblockReason` explains a no that is worth explaining (money outstanding
   * but inside the grace period or the cooldown), and is absent when there is
   * nothing stuck at all.
   */
  unblockAvailable?: boolean;
  unblockReason?: string;
  unblockStuckAmount?: number;
  unblockRequestedAt?: string;
}

export type ApplicantCategory = 'individual' | 'shareholder' | 'employee';

export interface CreateApplicationInput {
  investorProfileId: string;
  /** Which demat the allotment credits to. Omit or null = the profile default. */
  dematAccountId?: string | null;
  ipoId: string;
  category: string;
  applicantType?: ApplicantCategory;
  lots: number;
  atCutoff: boolean;
  bidPrice?: number;
  applyMethod: ApplyMethod;
  /** DPDP: the applicant's explicit consent to share their financial data with the
   *  partner rail/merchant-banker for THIS application. Required to submit. */
  dataSharingConsent: boolean;
  consentNoticeVersion?: string;
}
export * from './masterMatch';
export * from './operationalContract';
export * from './bidRules';
export * from './bidGate';
export * from './partnerScopes';
export * from './partnerBid';
export * from './partnerBidLimits';
export * from './ipoStatus';
export * from './unblockRules';
export * from './sponsorBank';
export * from './ipoDocs';
export * from './appWise';
export * from './shareWise';
/* The subscription tone ladder + the two money formatters, shared because the
   detail page had drifted from the hub about both the WORD and the COLOUR. */
export * from './subTone';
/* The subscription disclaimer, operator-locked 2026-09-18. Shared because a
   legal notice is the last thing that should exist in two copies. */
export * from './subDisclaimer';
export * from './applicantForm';
export * from './dayWise';
export * from './ipoClock';
export * from './pollWindow';
export * from './appNoSearch';
export * from './tenantSite';
export * from './tenantContent';
export * from './partnerSite';
export * from './richText';
export * from './asbaForm';

/* What each kind of sign-up agrees to, and the consent version it records. */
export * from './signupNotice';
export * from './partnerIpoDetails';
export * from './pipeline';
export * from './seriesAlloc';
export * from './cardResv';
export * from './campaign';
export * from './campaignTemplate';
export * from './campaignCalendar';
export * from './campaignPost';
export * from './campaignLive';
