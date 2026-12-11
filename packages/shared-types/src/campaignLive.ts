/**
 * IPO Campaign Module — live figures for subscription posts and milestones
 * (step 6, 2026-12-11). Pure.
 *
 * The figures come from `subscriptionTable()`, the calculation the website's
 * subscription pages use, so a post always matches investoyard.com (QIB net of
 * the anchor, each category on its own book). A post's figures are read once,
 * at its due time, and frozen on the post.
 *
 * A post is HELD rather than posted when the figures cannot be trusted: none
 * yet, too old for the time the post claims, one exchange's feed stopped, or
 * lower than the figures the campaign already published. A person with
 * campaign.approve can release it.
 */

/** The subscription table rows this module reads (a subset of SubRowT). */
export interface LiveTableRow { key: string; times: number }
export interface LiveTable { rows: LiveTableRow[]; total: { times: number } }

export interface LiveReading {
  /** placeholder values: total_x, retail_x, nii_x, qib_x, asof */
  values: Record<string, string>;
  total: number | null;
  /** the three categories milestones watch, by key */
  cats: Record<'qib' | 'nii' | 'retail', number | null>;
  asOf: string | null;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "1:00 PM, 11 Dec" in India time. */
export function campaignAsOfLabel(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + 330 * 60_000);
  let h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

const fx = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '' : n.toFixed(2));

/** The figures a live post shows, from the website's subscription table. */
export function campaignLiveReading(table: LiveTable | null, asOfIso: string | null | undefined): LiveReading {
  const pick = (k: string) => {
    const r = table?.rows.find((x) => x.key === k);
    return r && Number.isFinite(r.times) ? r.times : null;
  };
  // NII: the combined row when the table keeps it, otherwise the one split row it has
  const nii = pick('nii') ?? pick('hni') ?? pick('hni2');
  const total = table && Number.isFinite(table.total?.times) ? table.total.times : null;
  const cats = { qib: pick('qib'), nii, retail: pick('retail') };
  const values: Record<string, string> = {};
  const set = (k: string, v: string) => { if (v) values[k] = v; };
  set('total_x', fx(total));
  set('qib_x', fx(cats.qib));
  set('nii_x', fx(cats.nii));
  set('retail_x', fx(cats.retail));
  set('asof', campaignAsOfLabel(asOfIso));
  return { values, total, cats, asOf: asOfIso ?? null };
}

export interface LiveCheckInput {
  reading: LiveReading;
  /** when the post is due, ms */
  dueMs: number;
  /** when the poller stops reading for the day, ms (figures cannot be newer than this) */
  pollEndMs: number;
  /** the exchange whose feed has stopped, if the stopped-feed detector says so */
  feedStopped?: string | null;
  /** the overall multiple of the campaign's previous live post, if any */
  previousTotal?: number | null;
}

/** Figures older than this, for the time the post claims, are stale. */
export const LIVE_FRESH_MIN = 30;

/** Why a live post's figures must not go out as they are. Empty = fine. */
export function campaignLiveProblems(p: LiveCheckInput): string[] {
  const out: string[] = [];
  const r = p.reading;
  if (r.total == null || r.total <= 0 || !r.asOf) return ['No subscription figures yet.'];
  const ref = Math.min(p.dueMs, p.pollEndMs) - LIVE_FRESH_MIN * 60_000;
  const at = Date.parse(r.asOf);
  if (!Number.isFinite(at) || at < ref) out.push(`The figures are from ${campaignAsOfLabel(r.asOf)}, more than ${LIVE_FRESH_MIN} minutes old for this post.`);
  if (p.feedStopped) out.push(`The ${p.feedStopped.toUpperCase()} feed has stopped updating, so the figures may be short.`);
  if (p.previousTotal != null && p.previousTotal > 0 && r.total < p.previousTotal * 0.98) {
    out.push(`Overall ${r.total.toFixed(2)}x is lower than the ${p.previousTotal.toFixed(2)}x already posted.`);
  }
  return out;
}

export interface Milestone {
  /** stable key: overall:2 or cat:retail */
  key: string;
  kind: 'overall' | 'category';
  threshold: number;
  cat?: 'qib' | 'nii' | 'retail';
}

const CAT_LABEL: Record<'qib' | 'nii' | 'retail', string> = { qib: 'QIB', nii: 'NII', retail: 'Retail' };

/**
 * The milestones a reading has newly crossed. Overall: only the HIGHEST new
 * threshold is posted; any lower ones it jumped past come back as `passed`, to
 * be recorded so they are never posted later. Categories: each one crossing 1x.
 */
export function campaignMilestones(
  milestones: { overall: number[]; categories: boolean },
  reading: LiveReading,
  done: Set<string>,
): { post: Milestone[]; passed: Milestone[] } {
  const post: Milestone[] = [];
  const passed: Milestone[] = [];
  const total = reading.total ?? 0;
  const crossed = [...milestones.overall].sort((a, b) => a - b).filter((m) => total >= m && !done.has(`overall:${m}`));
  if (crossed.length) {
    const top = crossed[crossed.length - 1];
    post.push({ key: `overall:${top}`, kind: 'overall', threshold: top });
    for (const m of crossed.slice(0, -1)) passed.push({ key: `overall:${m}`, kind: 'overall', threshold: m });
  }
  if (milestones.categories) {
    for (const c of ['qib', 'nii', 'retail'] as const) {
      const v = reading.cats[c];
      if (v != null && v >= 1 && !done.has(`cat:${c}`)) post.push({ key: `cat:${c}`, kind: 'category', threshold: 1, cat: c });
    }
  }
  return { post, passed };
}

/** The placeholder values and label a milestone post adds to the reading's. */
export function campaignMilestoneValues(m: Milestone, reading: LiveReading): { values: Record<string, string>; label: string; stageKey: string } {
  if (m.kind === 'category' && m.cat) {
    return {
      stageKey: 'milestone_category',
      label: `${CAT_LABEL[m.cat]} fully subscribed`,
      values: { category: CAT_LABEL[m.cat], category_x: fx(reading.cats[m.cat]) },
    };
  }
  const t = m.threshold;
  const n = Number.isInteger(t) ? String(t) : String(t);
  return {
    stageKey: 'milestone_overall',
    label: t === 1 ? 'Fully subscribed (1x)' : `Subscribed ${n}x`,
    values: {
      milestone_text: t === 1 ? 'fully subscribed (1x)' : `subscribed ${n}x`,
      milestone_text_gu: t === 1 ? 'પૂરેપૂરો subscribe થયો (1x)' : `${n}x subscribe થયો`,
      milestone_title: t === 1 ? 'Fully Subscribed' : `${n}x Subscribed`,
    },
  };
}

/** A milestone this close to the next snapshot is folded into it. */
export const MILESTONE_FOLD_MIN = 45;

/**
 * Post a milestone now, or fold it into the next snapshot: when a snapshot is
 * due within 45 minutes, or the day already has the plan's most subscription
 * posts per platform.
 */
export function campaignMilestoneFold(p: { nowMs: number; nextSnapshotMs: number | null; liveToday: number; maxLivePerDay: number }): { fold: boolean; reason?: string } {
  if (p.nextSnapshotMs != null && p.nextSnapshotMs >= p.nowMs && p.nextSnapshotMs - p.nowMs <= MILESTONE_FOLD_MIN * 60_000) {
    return { fold: true, reason: 'A subscription post is due within 45 minutes.' };
  }
  if (p.liveToday >= p.maxLivePerDay) return { fold: true, reason: `The day already has ${p.maxLivePerDay} subscription posts.` };
  return { fold: false };
}
