import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  DEFAULT_POLL_FROM_MIN, DEFAULT_POLL_TO_MIN, campaignLiveProblems, campaignLiveReading, campaignMilestoneFold,
  campaignMilestoneValues, campaignMilestones, campaignTargets, feedHealth, istToday, pollMinute, subscriptionTable,
} from '@investoyard/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { tenantContext } from '../../common/tenant-context';
import { AlertsService } from '../alerts/alerts.service';
import { CampaignBuildService } from './campaign-build.service';

/** Live subscription posts (read at their due time). */
const SUB_STAGES = ['snapshot', 'snapshot_last', 'sub_update', 'final_sub'];
/** How often due live posts and milestones are checked. */
const TICK_MS = 60_000;
/** A live post not filled within this long after its time is let go as "past". */
const LIVE_WINDOW_MS = 3 * 3600_000;
/** The poller keeps reading this long after the bidding close (DEFAULT_POLL_TO_MIN - 17:00). */
const POLL_GRACE_MIN = 60;
/** Minutes between a live post and the next milestone post. */
const MILESTONE_GAP_MIN = 45;
/** Statuses the Posts due list shows. */
const DUE_STATUSES = ['ready', 'approved', 'needs_image', 'held'];

const istHHMM = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(11, 16);
const istDayOf = (d: Date | string) => new Date(new Date(d).getTime() + 330 * 60_000).toISOString().slice(0, 10);
const dayStartMs = (day: string) => Date.parse(`${day}T00:00:00+05:30`);
const num = (d: any): number | undefined => (d == null ? undefined : Number(d));

/**
 * IPO Campaign Module, step 6: live posts.
 *
 * Every minute: live subscription posts that have reached their time get the
 * figures the website shows, frozen on the post (held when they cannot be
 * trusted); during bidding, milestones crossed since the last check become
 * posts unless a snapshot is close or the day's limit is reached. Two notice
 * emails tell the team when a live post is ready and when one is held.
 *
 * It only READS the IPO and its subscription rows.
 */
@Injectable()
export class CampaignLiveService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('CampaignLive');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private prisma: PrismaService, private build: CampaignBuildService, private alerts: AlertsService) {}

  private db(): any { return this.prisma as any; }
  private run<T>(fn: () => Promise<T>): Promise<T> { return tenantContext.runUnscoped(fn); }

  onModuleInit() {
    this.alerts.registerSample('campaign-live-ready', async () => ({ subject: 'Test: ATOMBERG — Day 2 subscription at 1:00 PM is ready to post', text: this.readyText('ATOMBERG', [{ label: 'Day 2 subscription at 1:00 PM', asof: '1:00 PM, 11 Dec', total: '1.85' }]), html: '' }));
    this.alerts.registerSample('campaign-held', async () => ({ subject: 'Test: ATOMBERG — Day 2 subscription at 1:00 PM held', text: this.heldText('ATOMBERG', [{ label: 'Day 2 subscription at 1:00 PM', problems: ['The BSE feed has stopped updating, so the figures may be short.'] }]), html: '' }));
    if (process.env.CAMPAIGN_JOBS_DISABLED === 'true') return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(e.message)), TICK_MS);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Fill due live posts and look for milestones, campaign by campaign. */
  async tick(now = Date.now()) {
    if (this.running) return;
    this.running = true;
    try {
      // a live post that never got figures is let go
      await this.run(() => this.db().campaignPost.updateMany({
        where: { status: 'awaiting_figures', kind: 'live', stageKey: { in: SUB_STAGES }, dueAt: { lt: new Date(now - LIVE_WINDOW_MS) } },
        data: { status: 'past' },
      }));
      const due: any[] = await this.run(() => this.db().campaignPost.findMany({
        where: { status: 'awaiting_figures', kind: 'live', stageKey: { in: SUB_STAGES }, dueAt: { lte: new Date(now), gte: new Date(now - LIVE_WINDOW_MS) } },
        select: { campaignId: true }, distinct: ['campaignId'],
      }));
      const today = new Date(`${istToday(now)}T00:00:00Z`);
      const camps: any[] = await this.run(() => this.db().campaign.findMany({ where: { enabled: true }, select: { id: true, ipoId: true } }));
      const bidding: any[] = camps.length ? await this.run(() => this.prisma.ipo.findMany({
        where: { id: { in: camps.map((c) => c.ipoId) }, openDate: { lte: today }, closeDate: { gte: today } }, select: { id: true },
      })) : [];
      const biddingIpos = new Set(bidding.map((i) => i.id));
      const ids = new Set<string>([...due.map((d) => d.campaignId), ...camps.filter((c) => biddingIpos.has(c.ipoId)).map((c) => c.id)]);
      for (const id of ids) {
        try { await this.runCampaign(id, now); } catch (e: any) { this.log.warn(`campaign ${id}: ${e.message}`); }
      }
    } finally { this.running = false; }
  }

  /** The website's subscription figures for an IPO, read now. */
  async reading(ipo: any) {
    const subs: any[] = await this.run(() => this.prisma.ipoSubscription.findMany({ where: { ipoId: ipo.id } }));
    const src: any = {
      id: ipo.id, symbol: ipo.symbol, type: ipo.type,
      issueSize: num(ipo.issueSize), priceBandMin: num(ipo.priceBandMin), priceBandMax: num(ipo.priceBandMax), lotSize: ipo.lotSize ?? undefined,
      extra: ipo.extra ?? undefined,
      subscription: subs.map((s) => ({
        category: s.category, timesSubscribed: Number(s.timesSubscribed), bidCount: s.bidCount ?? undefined,
        applicationsSubscribed: s.applicationsSubscribed != null ? Number(s.applicationsSubscribed) : undefined,
        nseShares: s.nseShares != null ? Number(s.nseShares) : undefined, bseShares: s.bseShares != null ? Number(s.bseShares) : undefined,
        asOf: s.asOf ? new Date(s.asOf).toISOString() : undefined,
      })),
    };
    const table = subscriptionTable(src);
    return campaignLiveReading(table ? { rows: table.rows.map((r) => ({ key: r.key, times: r.times })), total: { times: table.total.times } } : null,
      ipo.subscriptionAsOf ? new Date(ipo.subscriptionAsOf).toISOString() : null);
  }

  private feedStopped(ipo: any, now: number): string | null {
    const ex = (ipo.extra ?? {}) as any;
    const fromMin = pollMinute(ex.pollFromMin, DEFAULT_POLL_FROM_MIN);
    const toMin = pollMinute(ex.pollToMin, DEFAULT_POLL_TO_MIN);
    const base = dayStartMs(istToday(now));
    const h = feedHealth(ex.feedSeen && typeof ex.feedSeen === 'object' ? ex.feedSeen : {}, now, { startMs: base + fromMin * 60_000, closeMs: base + (toMin - POLL_GRACE_MIN) * 60_000 });
    return h.stale ? h.exchange ?? null : null;
  }

  private pollEndMs(ipo: any, day: string): number {
    return dayStartMs(day) + pollMinute((ipo.extra as any)?.pollToMin, DEFAULT_POLL_TO_MIN) * 60_000;
  }

  /** One campaign: fill its due live posts, then check for milestones. */
  async runCampaign(campaignId: string, now = Date.now()) {
    const inp: any = await this.build.inputs(campaignId);
    if (!inp || !inp.campaign.enabled) return { filled: 0, milestones: 0 };
    const ipo = inp.ipo;
    const reading = await this.reading(ipo);
    const feedStopped = this.feedStopped(ipo, now);
    const posts: any[] = await this.run(() => this.db().campaignPost.findMany({ where: { campaignId, status: { not: 'cancelled' } } }));
    const previousTotal = (dueMs: number) => {
      const xs = posts.filter((p) => ['live', 'milestone'].includes(p.kind) && new Date(p.dueAt).getTime() < dueMs && p.data?.live
        && (!(p.data.live.problems ?? []).length || p.data.live.released) && Number.isFinite(p.data.live.total)).map((p) => Number(p.data.live.total));
      return xs.length ? Math.max(...xs) : null;
    };
    const touched: string[] = [];

    // 1. due live posts: freeze the figures (one reading per slot and mode)
    const dueRows = posts.filter((p) => p.status === 'awaiting_figures' && p.kind === 'live' && SUB_STAGES.includes(p.stageKey)
      && new Date(p.dueAt).getTime() <= now && new Date(p.dueAt).getTime() >= now - LIVE_WINDOW_MS);
    const groups = new Map<string, any[]>();
    for (const p of dueRows) groups.set(`${p.slotKey}|${p.mode}`, [...(groups.get(`${p.slotKey}|${p.mode}`) ?? []), p]);
    for (const list of groups.values()) {
      const dueMs = new Date(list[0].dueAt).getTime();
      const problems = campaignLiveProblems({ reading, dueMs, pollEndMs: this.pollEndMs(ipo, istDayOf(list[0].dueAt)), feedStopped, previousTotal: previousTotal(dueMs) });
      const live = { values: reading.values, total: reading.total, asOf: reading.asOf, readAt: new Date(now).toISOString(), problems };
      for (const p of list) {
        await this.run(() => this.db().campaignPost.update({ where: { id: p.id }, data: { data: { ...(p.data ?? {}), live } } }));
        touched.push(p.id);
      }
    }

    // 2. milestones, during bidding only, on trustworthy figures
    let created = 0;
    const s = inp.settings;
    const today = istToday(now);
    const base = dayStartMs(today);
    const f = inp.facts;
    const closeMin = f.closeDate === today ? Number(String(f.closeTime ?? '17:00').slice(0, 2)) * 60 + Number(String(f.closeTime ?? '17:00').slice(3, 5)) : 17 * 60;
    const inBidding = f.openDate && f.closeDate && f.openDate <= today && today <= f.closeDate
      && now >= base + pollMinute((ipo.extra as any)?.pollFromMin, DEFAULT_POLL_FROM_MIN) * 60_000 && now <= base + closeMin * 60_000;
    const wantsMilestones = (s.milestones?.overall?.length ?? 0) > 0 || s.milestones?.categories;
    if (inBidding && wantsMilestones && !campaignLiveProblems({ reading, dueMs: now, pollEndMs: this.pollEndMs(ipo, today), feedStopped }).length) {
      const logs: any[] = await this.run(() => this.db().campaignLog.findMany({ where: { campaignId, action: { in: ['milestone.posted', 'milestone.folded', 'milestone.passed'] } }, select: { detail: true } }));
      const done = new Set<string>(logs.map((l) => String((l.detail as any)?.key ?? '')).filter(Boolean));
      const { post, passed } = campaignMilestones(s.milestones, reading, done);
      for (const m of passed) await this.logM(campaignId, 'milestone.passed', { key: m.key });
      const bidDays: string[] = this.build.desired(inp).bidDays;
      // One milestone per check, and not within 45 minutes of the last live post:
      // the rest wait for a later check (or fold into a snapshot that comes first).
      const lastLive = posts.filter((p) => ['live', 'milestone'].includes(p.kind) && p.mode === 'brand' && new Date(p.dueAt).getTime() <= now
        && !['cancelled', 'past', 'awaiting_figures'].includes(p.status)).map((p) => new Date(p.dueAt).getTime()).sort((a, b) => b - a)[0] ?? null;
      const spaced = lastLive == null || now - lastLive >= MILESTONE_GAP_MIN * 60_000;
      for (const m of post) {
        if (created || !spaced) break;
        const nextSnap = posts.filter((p) => SUB_STAGES.includes(p.stageKey) && new Date(p.dueAt).getTime() > now).map((p) => new Date(p.dueAt).getTime()).sort((a, b) => a - b)[0] ?? null;
        const liveToday = new Set(posts.filter((p) => ['live', 'milestone'].includes(p.kind) && p.mode === 'brand' && istDayOf(p.dueAt) === today
          && new Date(p.dueAt).getTime() <= now && !['cancelled', 'past'].includes(p.status)).map((p) => p.slotKey)).size;
        const fold = campaignMilestoneFold({ nowMs: now, nextSnapshotMs: nextSnap, liveToday, maxLivePerDay: s.maxLivePerDay });
        if (fold.fold) { await this.logM(campaignId, 'milestone.folded', { key: m.key, reason: fold.reason }); continue; }
        const mv = campaignMilestoneValues(m, reading);
        const t = inp.tpl.approved.get(mv.stageKey) ?? inp.tpl.newest.get(mv.stageKey);
        if (!t) { await this.logM(campaignId, 'milestone.folded', { key: m.key, reason: 'No template for this milestone.' }); continue; }
        const timing = (t.timing ?? {}) as any;
        const slot = { slotKey: `ms:${m.key}`, stageKey: mv.stageKey, label: mv.label, postType: 'milestone', date: today, time: istHHMM(now), kind: 'milestone', dayNo: bidDays.indexOf(today) + 1 || null };
        const modes: ('brand' | 'ghost')[] = ['brand'];
        if (s.ghost && inp.ghost && t.content?.ghost && (!timing.modes || timing.modes.includes('ghost'))) modes.push('ghost');
        const live = { values: { ...reading.values, ...mv.values }, total: reading.total, asOf: reading.asOf, readAt: new Date(now).toISOString(), problems: [] };
        const rows: any[] = [];
        for (const mode of modes) {
          for (const tg of campaignTargets(s, t.content?.[mode], timing.platforms)) {
            rows.push({
              campaignId, slotKey: slot.slotKey, stageKey: slot.stageKey, dayNo: slot.dayNo, dueAt: new Date(now + (mode === 'ghost' ? 15 * 60_000 : 0)),
              mode, platform: tg.platform, lang: tg.lang, kind: 'milestone', templateId: t.id, text: '', status: 'awaiting_figures',
              data: { label: slot.label, postType: 'milestone', slot, live },
            });
          }
        }
        if (!rows.length) { await this.logM(campaignId, 'milestone.folded', { key: m.key, reason: 'The plan has no platform for this post.' }); continue; }
        await this.run(() => this.db().campaignPost.createMany({ data: rows, skipDuplicates: true }));
        const made: any[] = await this.run(() => this.db().campaignPost.findMany({ where: { campaignId, slotKey: slot.slotKey }, select: { id: true } }));
        touched.push(...made.map((x) => x.id));
        await this.logM(campaignId, 'milestone.posted', { key: m.key, total: reading.total });
        created++;
      }
    }

    if (!touched.length) return { filled: 0, milestones: 0 };
    await this.build.rebuild(campaignId, null, null, { only: touched, quiet: true });
    await this.tellTeam(ipo.symbol, touched);
    return { filled: touched.length, milestones: created };
  }

  private async logM(campaignId: string, action: string, detail: any) {
    await this.run(() => this.db().campaignLog.create({ data: { campaignId, action, actorId: null, actorName: null, detail } })).catch(() => { /* best effort */ });
  }

  private readyText(symbol: string, items: { label: string; asof?: string; total?: string }[]) {
    return [
      `${symbol}: ${items.length === 1 ? 'a live post is' : `${items.length} live posts are`} ready to post.`,
      ...items.map((i) => `${i.label}${i.total ? ` — overall ${i.total}x` : ''}${i.asof ? ` (as of ${i.asof})` : ''}`),
      'Post them from Admin → Campaigns → Posts due.',
    ].join('\n');
  }

  private heldText(symbol: string, items: { label: string; problems: string[] }[]) {
    return [
      `${symbol}: ${items.length === 1 ? 'a live post was' : `${items.length} live posts were`} held, so they will not be listed to post.`,
      ...items.map((i) => `${i.label}: ${i.problems.join(' ')}`),
      'Someone with approval rights can release a held post, or refresh its figures, from Admin → Campaigns → Posts due.',
    ].join('\n');
  }

  /** One email per batch: what became ready, and what was held. One line per post slot, not per platform. */
  private async tellTeam(symbol: string, ids: string[]) {
    const rows: any[] = await this.run(() => this.db().campaignPost.findMany({ where: { id: { in: ids } } }));
    const bySlot = (pred: (r: any) => boolean) => {
      const m = new Map<string, any>();
      for (const r of rows.filter(pred)) if (!m.has(r.slotKey)) m.set(r.slotKey, r);
      return [...m.values()];
    };
    const ready = bySlot((r) => ['ready', 'approved', 'needs_image'].includes(r.status) && r.mode === 'brand');
    const held = bySlot((r) => r.status === 'held');
    try {
      if (ready.length) {
        const items = ready.map((r) => ({ label: r.data?.label ?? r.stageKey, asof: r.data?.live?.values?.asof, total: r.data?.live?.values?.total_x }));
        await this.alerts.notify('campaign-live-ready', `${symbol}: ${items.length === 1 ? items[0].label : `${items.length} live posts`} ready to post`, this.readyText(symbol, items));
      }
      if (held.length) {
        const items = held.map((r) => ({ label: r.data?.label ?? r.stageKey, problems: r.data?.live?.problems ?? [] }));
        await this.alerts.notify('campaign-held', `${symbol}: ${items.length === 1 ? items[0].label : `${items.length} live posts`} held`, this.heldText(symbol, items));
      }
    } catch (e: any) { this.log.warn(`notify: ${e.message}`); }
  }

  /* ── Posts due ─────────────────────────────────────────────────────── */

  /** Posts to put out now (due within the hour, or late by up to a day), and those posted in the last day. */
  async dueList(now = Date.now()) {
    const rows: any[] = await this.run(() => this.db().campaignPost.findMany({
      where: {
        OR: [
          { status: { in: DUE_STATUSES }, dueAt: { lte: new Date(now + 3600_000), gte: new Date(now - 24 * 3600_000) } },
          { status: 'posted', postedAt: { gte: new Date(now - 24 * 3600_000) } },
        ],
      },
      orderBy: [{ dueAt: 'asc' }, { mode: 'asc' }, { platform: 'asc' }, { lang: 'asc' }],
      take: 500,
      select: { id: true, campaignId: true, slotKey: true, stageKey: true, dayNo: true, dueAt: true, mode: true, platform: true, lang: true, kind: true, templateId: true, text: true, imageUrl: true, imageSource: true, status: true, edited: true, data: true, checks: true, postedAt: true, postedByName: true },
    }));
    const camps: any[] = rows.length ? await this.run(() => this.db().campaign.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.campaignId))] } }, select: { id: true, ipoId: true } })) : [];
    const ipos: any[] = camps.length ? await this.run(() => this.prisma.ipo.findMany({ where: { id: { in: camps.map((c) => c.ipoId) } }, select: { id: true, symbol: true, name: true, logoUrl: true } })) : [];
    const ipoOf = new Map(camps.map((c) => [c.id, ipos.find((i) => i.id === c.ipoId)]));
    return rows.map((r) => {
      const i = ipoOf.get(r.campaignId);
      return { ...r, symbol: i?.symbol ?? null, ipoName: i?.name ?? null, logoUrl: i?.logoUrl ?? null };
    });
  }

  /** Counts for the bell and the dashboard. */
  async summary(now = Date.now()) {
    const from = new Date(now - 24 * 3600_000);
    const [due, held, needsImage, approval] = await Promise.all([
      this.run(() => this.db().campaignPost.count({ where: { status: { in: ['ready', 'approved'] }, dueAt: { lte: new Date(now + 15 * 60_000), gte: from } } })),
      this.run(() => this.db().campaignPost.count({ where: { status: 'held', dueAt: { gte: from } } })),
      this.run(() => this.db().campaignPost.count({ where: { status: 'needs_image', dueAt: { lte: new Date(now + 3600_000), gte: from } } })),
      this.run(() => this.db().campaignPost.count({ where: { status: 'needs_approval', dueAt: { gte: new Date(now) } } })),
    ]);
    return { due, held, needsImage, needsApproval: approval };
  }

  private async rows(ids: string[]) {
    const uniq = [...new Set(ids.map(String))].slice(0, 100);
    if (!uniq.length) throw new BadRequestException('No posts chosen.');
    const rows: any[] = await this.run(() => this.db().campaignPost.findMany({ where: { id: { in: uniq } } }));
    if (rows.length !== uniq.length) throw new NotFoundException('Some of those posts no longer exist.');
    return rows;
  }

  private async refresh(rows: any[]) {
    const by = new Map<string, string[]>();
    for (const r of rows) by.set(r.campaignId, [...(by.get(r.campaignId) ?? []), r.id]);
    for (const [cid, ids] of by) await this.build.rebuild(cid, null, null, { only: ids, quiet: true });
  }

  private async logPosts(rows: any[], action: string, actorId: string | null, by: string | null, detail: any = {}) {
    for (const r of rows) {
      await this.run(() => this.db().campaignLog.create({ data: { campaignId: r.campaignId, postId: r.id, action, actorId, actorName: by, detail } })).catch(() => { /* best effort */ });
    }
  }

  /** Staff posted these by hand. Only a post that is ready (or approved) can be marked. */
  async markPosted(actorId: string | undefined, ids: string[]) {
    const rows = await this.rows(ids);
    const bad = rows.find((r) => !['ready', 'approved'].includes(r.status));
    if (bad) {
      const why = bad.status === 'needs_image' ? 'its image is not drawn yet' : bad.status === 'held' ? 'it is held' : `it is "${bad.status.replace(/_/g, ' ')}"`;
      throw new BadRequestException(`${bad.data?.label ?? bad.stageKey} (${bad.platform}) cannot be marked posted: ${why}.`);
    }
    const by = await this.build.nameOf(actorId);
    await this.run(() => this.db().campaignPost.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: 'posted', postedAt: new Date(), postedById: actorId ?? null, postedByName: by } }));
    await this.logPosts(rows, 'post.posted', actorId ?? null, by);
    return { done: rows.length };
  }

  /** Undo "Mark posted" within a day. */
  async unmarkPosted(actorId: string | undefined, ids: string[]) {
    const rows = await this.rows(ids);
    const bad = rows.find((r) => r.status !== 'posted' || !r.postedAt || Date.now() - new Date(r.postedAt).getTime() > 24 * 3600_000);
    if (bad) throw new BadRequestException('Only a post marked posted in the last day can be unmarked.');
    const by = await this.build.nameOf(actorId);
    await this.run(() => this.db().campaignPost.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: 'ready', postedAt: null, postedById: null, postedByName: null } }));
    await this.logPosts(rows, 'post.unposted', actorId ?? null, by);
    await this.refresh(rows);
    return { done: rows.length };
  }

  /** Release held live posts as they are (campaign.approve). */
  async release(actorId: string | undefined, ids: string[], note?: string) {
    const rows = await this.rows(ids);
    if (rows.some((r) => r.status !== 'held')) throw new BadRequestException('Only held posts can be released.');
    const by = await this.build.nameOf(actorId);
    const released = { byId: actorId ?? null, byName: by, at: new Date().toISOString(), note: String(note ?? '').trim().slice(0, 500) || null };
    for (const r of rows) {
      await this.run(() => this.db().campaignPost.update({ where: { id: r.id }, data: { data: { ...(r.data ?? {}), live: { ...(r.data?.live ?? {}), released } } } }));
    }
    await this.logPosts(rows, 'post.release', actorId ?? null, by, released.note ? { note: released.note } : {});
    await this.refresh(rows);
    return { done: rows.length };
  }

  /** Read the figures again for held live posts (campaign.prepare). */
  async refreshFigures(actorId: string | undefined, ids: string[]) {
    const rows = await this.rows(ids);
    if (rows.some((r) => r.status !== 'held' || r.kind !== 'live')) throw new BadRequestException('Only held subscription posts can have their figures read again.');
    if (rows.some((r) => Date.now() - new Date(r.dueAt).getTime() > LIVE_WINDOW_MS)) throw new BadRequestException('That post is more than 3 hours old; its figures can no longer be read again.');
    const by = await this.build.nameOf(actorId);
    for (const r of rows) {
      const data = { ...(r.data ?? {}) };
      delete data.live;
      await this.run(() => this.db().campaignPost.update({ where: { id: r.id }, data: { data, status: 'awaiting_figures' } }));
    }
    await this.logPosts(rows, 'post.refresh-figures', actorId ?? null, by);
    const out = { done: rows.length };
    for (const cid of new Set(rows.map((r) => r.campaignId))) await this.runCampaign(cid);
    return out;
  }
}
