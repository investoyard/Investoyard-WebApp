/**
 * IPO Campaign Module — checks and status of one post (step 5, 2026-12-11).
 *
 * Pure. The API runs these on every rebuild, so a post's status always
 * reflects its current text, image and approval; the screens only show it.
 *
 * A post is READY on its own only when it comes from an approved template,
 * every check passes and nobody changed its text or image. A human change
 * (edited text, uploaded image) needs a second person's approval, and the
 * approval holds only for the exact text and image it was given for.
 */
import { xLength } from './campaign';

export interface PostCheckInput {
  text: string;
  platform: string;
  lang: string;
  mode: 'brand' | 'ghost';
  /** the shared lines (risk lines, disclaimer, banned words) the post was filled with */
  shared: Record<string, unknown>;
  /** the IPO is hidden from the website, so a Brand link to it would not open */
  ipoHidden?: boolean;
  /** placeholders already reported as missing data or awaited figures; not repeated as an error */
  ignore?: string[];
}
export interface PostCheckResult { errors: string[]; warnings: string[] }

const lower = (s: unknown) => String(s ?? '').toLowerCase();
const PHONE = /(?:\+91[\s-]?)?\b[6-9]\d{9}\b/;
const LINK = /https?:\/\/\S+|\bwww\.\S+/i;

/** Every automatic check on a post's final text. Errors block it; warnings are shown. */
export function campaignPostChecks(p: PostCheckInput): PostCheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const t = String(p.text ?? '');
  if (!t.trim()) return { errors: ['The post has no text.'], warnings };
  const gu = p.lang === 'gu';
  const x = p.platform === 'x';
  const sh = p.shared ?? {};

  const banned = (Array.isArray(gu ? sh.banned_gu : sh.banned_en) ? (gu ? sh.banned_gu : sh.banned_en) as unknown[] : []).map(String).filter((w) => w.trim());
  const extra = gu && Array.isArray(sh.banned_en) ? (sh.banned_en as unknown[]).map(String) : [];
  const hits = [...new Set([...banned, ...extra].filter((w) => lower(t).includes(w.trim().toLowerCase())))];
  if (hits.length) errors.push(`Contains banned words: ${hits.join(', ')}.`);

  const risk = String((x ? sh.risk_x : gu ? sh.risk_gu : sh.risk_en) ?? '').trim();
  if (risk && !t.includes(risk)) errors.push(x ? 'The short risk line is missing.' : 'The risk line is missing.');
  if (p.mode === 'brand' && !x) {
    const disc = String((gu ? sh.brand_disclaimer_gu : sh.brand_disclaimer) ?? '').trim();
    if (disc && !t.includes(disc)) errors.push('The disclaimer is missing.');
  }
  if (p.mode === 'ghost') {
    if (/investoyard|safal/i.test(t)) errors.push('A Ghost post names Investoyard or Safal Capital.');
    if (LINK.test(t)) errors.push('A Ghost post carries a link.');
    if (PHONE.test(t)) errors.push('A Ghost post carries a phone number.');
  }
  if (p.mode === 'brand' && p.ipoHidden) errors.push('The IPO is hidden from the website, so the link in this post would not open.');

  const left = [...t.matchAll(/\{([a-z0-9_]+)\}/g)].map((m) => m[1]).filter((k) => !(p.ignore ?? []).includes(k));
  if (left.length) errors.push(`Unfilled: ${[...new Set(left)].join(', ')}.`);

  if (x) {
    const n = xLength(t);
    if (n > 280) errors.push(`${n} characters; X allows 280.`);
  }
  if (p.platform === 'instagram') {
    if (t.length > 2200) errors.push(`${t.length} characters; Instagram allows 2,200.`);
    const tags = (t.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
    if (tags > 30) errors.push(`${tags} hashtags; Instagram allows 30.`);
  }
  if (p.platform === 'linkedin' && t.length > 3000) errors.push(`${t.length} characters; LinkedIn allows 3,000.`);
  return { errors, warnings };
}

/** A short hash of a text, so an approval can be tied to the exact words approved. */
export function campaignTextHash(text: string): string {
  let h = 0x811c9dc5;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${h.toString(16).padStart(8, '0')}-${s.length}`;
}

export type CampaignPostStatus =
  | 'needs_template' | 'needs_data' | 'waiting_template' | 'awaiting_figures' | 'held' | 'blocked'
  | 'rejected' | 'needs_approval' | 'approved' | 'needs_image' | 'ready';

export interface PostStatusInput {
  hasTemplate: boolean;
  templateApproved: boolean;
  /** placeholders still unfilled that the IPO record should supply */
  dataMissing: string[];
  /** live figures not in yet */
  liveMissing: string[];
  /** live figures that cannot be trusted, and nobody has released the post */
  held?: boolean;
  checks: PostCheckResult;
  edited: boolean;
  imageUploaded: boolean;
  imageUrl: string | null;
  /** an image is required (Instagram) */
  imageRequired: boolean;
  text: string;
  approval?: { textHash: string; imageUrl: string | null } | null;
  rejection?: { textHash: string; imageUrl: string | null } | null;
}

/**
 * A post's status, in order of what has to happen first. An approval or a
 * rejection applies only while the text and image are the ones it was given
 * for: change either and the post goes back for approval.
 */
export function campaignPostStatus(p: PostStatusInput): CampaignPostStatus {
  if (!p.hasTemplate) return 'needs_template';
  if (p.dataMissing.length) return 'needs_data';
  if (!p.templateApproved) return 'waiting_template';
  if (p.liveMissing.length) return 'awaiting_figures';
  if (p.held) return 'held';
  if (p.checks.errors.length) return 'blocked';
  const hash = campaignTextHash(p.text);
  const same = (a?: { textHash: string; imageUrl: string | null } | null) => !!a && a.textHash === hash && (a.imageUrl ?? null) === (p.imageUrl ?? null);
  if (p.edited || p.imageUploaded) {
    if (same(p.rejection)) return 'rejected';
    if (!same(p.approval)) return 'needs_approval';
    return 'approved';
  }
  if (p.imageRequired && !p.imageUrl) return 'needs_image';
  return 'ready';
}

/** Statuses a post can be posted in (step 6 lists these as due). */
export const CAMPAIGN_POSTABLE = new Set<string>(['ready', 'approved']);
