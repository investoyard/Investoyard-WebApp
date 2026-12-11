import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  CAMPAIGN_LIVE_KEYS, campaignDate, campaignFormat, campaignPostChecks, campaignPostStatus, campaignTextHash, campaignSettingsProblems, campaignSlots, campaignTargets, campaignValues, fillCampaignText,
  htmlListItems, htmlText, mergeCampaignSettings, suggestHighlights,
  type CampaignContent, type CampaignIpoFacts, type CampaignSettings,
} from '@investoyard/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { tenantContext } from '../../common/tenant-context';

const SITE_ORIGIN = process.env.SITE_ORIGIN || 'https://investoyard.com';
/** How often enabled campaigns are checked for changed IPO facts, plans or templates. */
const TICK_MS = 5 * 60_000;
/** Post statuses a rebuild must never overwrite. */
const DONE = new Set(['posted', 'exported']);

export interface CampaignSaveInput {
  ipoId: string;
  enabled: boolean;
  planKey: string;
  overrides?: Partial<CampaignSettings> | null;
  content?: CampaignContent;
}

const day = (d: unknown): string | null => {
  if (!d) return null;
  if (d instanceof Date) return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null;
  const s = String(d);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};
/** JSON with keys sorted: Postgres stores jsonb with its own key order, so a
 *  plain JSON.stringify comparison reports every stored object as changed. */
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const numOr = (v: unknown): number | null => {
  const n = Number(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * IPO Campaign Module, step 3: each IPO's campaign and its post calendar.
 *
 * A rebuild turns the IPO's facts, the campaign's settings and content, and
 * the templates into CampaignPost rows. It runs when a campaign is saved, on
 * "Rebuild now", and every 5 minutes for enabled campaigns whose inputs
 * changed (an IPO date edited, a plan changed, a template approved). It only
 * READS the IPO record.
 */
@Injectable()
export class CampaignBuildService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Campaign');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private prisma: PrismaService) {}

  private db(): any { return this.prisma as any; }
  private run<T>(fn: () => Promise<T>): Promise<T> { return tenantContext.runUnscoped(fn); }

  onModuleInit() {
    if (process.env.CAMPAIGN_JOBS_DISABLED === 'true') return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(e.message)), TICK_MS);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Rebuild every enabled campaign whose inputs changed since its last build. */
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const rows: any[] = await this.run(() => this.db().campaign.findMany({ where: { enabled: true }, select: { id: true, ipoId: true, builtFrom: true } }));
      for (const r of rows) {
        try {
          const inputs = await this.inputs(r.id);
          if (!inputs) continue;
          if (inputs.listingPast) continue;
          if ((r.builtFrom as any)?.hash !== inputs.hash) await this.rebuild(r.id, null, null);
        } catch (e: any) { this.log.warn(`campaign ${r.id}: ${e.message}`); }
      }
    } finally { this.running = false; }
  }

  /* ── facts ─────────────────────────────────────────────────────────── */

  /** The facts the calendar and texts are built from, read off the IPO record. */
  async facts(ipo: any): Promise<CampaignIpoFacts> {
    const x = ipo.extra ?? {};
    const close = day(ipo.closeDate);
    const exClose = typeof x.closeDate === 'string' ? x.closeDate : '';
    const closeTime = close && exClose.slice(0, 10) === close && /T\d{2}:\d{2}/.test(exClose) ? exClose.slice(11, 16) : '17:00';
    let registrarLink: string | null = typeof x.registrarUrl === 'string' && x.registrarUrl.trim() ? x.registrarUrl.trim() : null;
    if (!registrarLink && ipo.registrar) {
      const reg: any = await this.run(() => this.prisma.registrar.findFirst({
        where: { name: { equals: String(ipo.registrar).trim(), mode: 'insensitive' } }, select: { allotmentUrl: true },
      })).catch(() => null);
      registrarLink = reg?.allotmentUrl || null;
    }
    const cr = numOr(x.issueSizeCr) ?? (numOr(ipo.issueSize) ? Number(ipo.issueSize) / 1e7 : null);
    return {
      symbol: ipo.symbol, slug: ipo.slug, name: ipo.name, type: ipo.type, exchanges: ipo.exchanges ?? [],
      openDate: day(ipo.openDate), closeDate: close, closeTime,
      allotmentDate: day(ipo.allotmentDate), refundDate: day(x.refundDate), dematDate: day(x.dematDate), listingDate: day(ipo.listingDate),
      upiCutoff: typeof x.upiMandateCutoff === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x.upiMandateCutoff) ? x.upiMandateCutoff.slice(0, 16) : null,
      priceBandMin: numOr(ipo.priceBandMin), priceBandMax: numOr(ipo.priceBandMax), lotSize: ipo.lotSize ?? null,
      issueSizeLabel: cr ? `₹${cr.toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr` : null,
      registrar: ipo.registrar ?? null, registrarLink,
      finalIssuePrice: numOr(x.finalIssuePrice), nseListingPrice: numOr(x.nseListingPrice), bseListingPrice: numOr(x.bseListingPrice),
      description: htmlText(x.companyDescription) || null,
      strengths: htmlListItems(x.companyStrength),
    };
  }

  private async templates() {
    const rows: any[] = await this.run(() => this.db().campaignTemplate.findMany({
      where: { status: { in: ['approved', 'draft'] } }, orderBy: [{ stageKey: 'asc' }, { version: 'desc' }],
    }));
    const approved = new Map<string, any>();
    const newest = new Map<string, any>();
    for (const r of rows) {
      if (!newest.has(r.stageKey)) newest.set(r.stageKey, r);
      if (r.status === 'approved' && !approved.has(r.stageKey)) approved.set(r.stageKey, r);
    }
    return { approved, newest };
  }

  private async ghostOn(): Promise<boolean> {
    const row: any = await this.run(() => this.db().campaignSetting.findUnique({ where: { key: 'ghost' } }));
    return !!(row?.value as any)?.on;
  }

  /** Everything a build depends on, and a hash of it so the job can tell when to rebuild. */
  async inputs(campaignId: string) {
    const c: any = await this.run(() => this.db().campaign.findUnique({ where: { id: campaignId } }));
    if (!c) return null;
    const ipo: any = await this.run(() => this.prisma.ipo.findUnique({ where: { id: c.ipoId } }));
    if (!ipo) return null;
    const plan: any = await this.run(() => this.db().campaignPlan.findUnique({ where: { key: c.planKey } }));
    if (!plan) throw new BadRequestException(`Plan "${c.planKey}" does not exist.`);
    const settings = mergeCampaignSettings(plan.settings as CampaignSettings, c.overrides as any);
    const facts = await this.facts(ipo);
    const tpl = await this.templates();
    const shared = (tpl.approved.get('_shared') ?? tpl.newest.get('_shared'))?.content ?? {};
    const ghost = await this.ghostOn();
    const content = (c.content ?? {}) as CampaignContent;
    const tplIds = [...tpl.newest.values()].map((t) => `${t.id}:${t.status}`).sort();
    const hash = createHash('sha1').update(JSON.stringify({ facts, settings, content, tplIds, ghost, enabled: c.enabled })).digest('hex');
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const listingPast = !!facts.listingDate && facts.listingDate < new Date(Date.parse(`${today}T00:00:00Z`) - 3 * 86400_000).toISOString().slice(0, 10);
    return { campaign: c, ipo, plan, settings, facts, tpl, shared, ghost, content, hash, listingPast };
  }

  /* ── build ─────────────────────────────────────────────────────────── */

  /**
   * The posts a campaign should have now. `existing` (the stored rows by key)
   * supplies the figures frozen on live posts, and the milestone posts the live
   * job created, which are not on the calendar.
   */
  desired(inp: NonNullable<Awaited<ReturnType<CampaignBuildService['inputs']>>>, existing?: Map<string, any>) {
    const { settings, facts, content, tpl, ghost } = inp;
    const cal = campaignSlots(facts, content, settings);
    const posts: any[] = [];
    const rowOf = (slotKey: string, mode: string, platform: string, lang: string) => existing?.get(`${slotKey}|${mode}|${platform}|${lang}`);
    for (const slot of cal.slots) {
      const t = tpl.approved.get(slot.stageKey) ?? tpl.newest.get(slot.stageKey);
      const dueAt = new Date(`${slot.date}T${slot.time}:00+05:30`);
      const timing = (t?.timing ?? {}) as any;
      const modes: ('brand' | 'ghost')[] = ['brand'];
      if (settings.ghost && ghost && t?.content?.ghost && (!timing.modes || timing.modes.includes('ghost'))) modes.push('ghost');
      for (const mode of modes) {
        const targets = t ? campaignTargets(settings, t.content?.[mode], timing.platforms) : [];
        if (!t) {
          posts.push({ slot, mode, platform: settings.platforms[0] ?? 'instagram', lang: 'en', dueAt, templateId: null, text: '', missing: [], dataMissing: [], liveMissing: [], kind: slot.kind, templateApproved: false });
          continue;
        }
        for (const tg of targets) {
          // Ghost posts go 15 minutes after their Brand post
          const due = mode === 'ghost' ? new Date(dueAt.getTime() + 15 * 60_000) : dueAt;
          posts.push(this.buildOne(inp, slot, mode, tg, t, due, rowOf(slot.slotKey, mode, tg.platform, tg.lang)?.data?.live));
        }
      }
    }
    // milestone posts the live job created
    for (const e of existing?.values() ?? []) {
      if (e.kind !== 'milestone' || !e.data?.slot) continue;
      const slot = e.data.slot;
      const t = tpl.approved.get(slot.stageKey) ?? tpl.newest.get(slot.stageKey);
      const format = campaignFormat(e.platform, e.lang);
      if (!t || !format || typeof t.content?.[e.mode]?.[format] !== 'string') continue;
      posts.push(this.buildOne(inp, slot, e.mode, { platform: e.platform, lang: e.lang, format }, t, new Date(e.dueAt), e.data.live));
    }
    return { posts, skipped: cal.skipped, bidDays: cal.bidDays };
  }

  /** One post of one slot for one platform and language, with any frozen live figures merged in. */
  private buildOne(inp: any, slot: any, mode: 'brand' | 'ghost', tg: { platform: string; lang: string; format: string }, t: any, dueAt: Date, live?: any) {
    const { facts, content, shared } = inp;
    const values = { ...campaignValues(facts, content, SITE_ORIGIN, slot), ...(live?.values ?? {}) };
    const filled = fillCampaignText(t.content[mode][tg.format], values, shared);
    // The image text: Gujarati lines when the template has them, otherwise English.
    const cr = (tg.lang === 'gu' && t.content[mode].creative_gu) ? t.content[mode].creative_gu : t.content[mode].creative;
    const fillLine = (x: unknown) => fillCampaignText(String(x ?? ''), values, shared);
    const creative = cr ? (() => {
      const parts = [cr.headline, cr.subline, ...(Array.isArray(cr.points) ? cr.points : [])].map(fillLine);
      return {
        headline: parts[0].text, subline: parts[1].text, points: parts.slice(2).map((p) => p.text).filter(Boolean),
        dateText: live?.values?.asof ? `As of ${live.values.asof}` : campaignDate(slot.date),
        footer: String((shared as any)[mode === 'ghost' ? 'footer_ghost' : 'footer_brand'] ?? ''),
        missing: [...new Set(parts.flatMap((p) => p.missing))],
      };
    })() : null;
    const dataMissing = filled.missing.filter((k) => !CAMPAIGN_LIVE_KEYS.has(k));
    const liveMissing = filled.missing.filter((k) => CAMPAIGN_LIVE_KEYS.has(k));
    const held = !!live && Array.isArray(live.problems) && live.problems.length > 0 && !live.released;
    return {
      slot, mode, platform: tg.platform, lang: tg.lang, dueAt, templateId: t.id, text: filled.text, missing: filled.missing, dataMissing, liveMissing,
      kind: slot.kind, templateApproved: t.status === 'approved', creative, live: live ?? null, held,
    };
  }

  /**
   * A post's final text, check results and status, from what the calendar
   * wants (p) and the stored row (e): an edited post keeps its own text, and
   * its image, edit and approval state decide whether it needs approval.
   */
  private finalize(inp: any, p: any, e: any | null) {
    const text: string = e?.edited ? e.text : p.text;
    const results = p.templateId
      ? campaignPostChecks({ text, platform: p.platform, lang: p.lang, mode: p.mode, shared: inp.shared ?? {}, ipoHidden: !!inp.ipo?.hidden, ignore: p.missing })
      : { errors: [], warnings: [] };
    const c = (e?.checks ?? {}) as any;
    const status = campaignPostStatus({
      hasTemplate: !!p.templateId, templateApproved: !!p.templateApproved, dataMissing: p.dataMissing ?? [], liveMissing: p.liveMissing ?? [],
      held: !!p.held, checks: results, edited: !!e?.edited, imageUploaded: e?.imageSource === 'uploaded', imageUrl: e?.imageUrl ?? null,
      imageRequired: p.platform === 'instagram', text, approval: c.approval ?? null, rejection: c.rejection ?? null,
    });
    return { text, status, results };
  }

  /**
   * Rebuild a campaign's posts. Posts already posted are never changed (a
   * change after posting is flagged on the post instead); posts the calendar no
   * longer has are cancelled; a post whose text staff edited keeps its text.
   * A new post whose time has already passed is created as "past".
   */
  async rebuild(campaignId: string, actorId: string | null, actorName: string | null, opts: { only?: string[]; quiet?: boolean } = {}) {
    const inp = await this.inputs(campaignId);
    if (!inp) throw new NotFoundException('No such campaign.');
    let want: any[] = [];
    const key = (p: { slot?: any; slotKey?: string; mode: string; platform: string; lang: string }) => `${p.slot?.slotKey ?? p.slotKey}|${p.mode}|${p.platform}|${p.lang}`;
    const now = Date.now();
    const counts = { created: 0, updated: 0, cancelled: 0, unchanged: 0 };
    await this.run(() => this.prisma.$transaction(async (tx: any) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `campaign:${campaignId}`);
      const existing: any[] = await tx.campaignPost.findMany({ where: { campaignId } });
      const byKey = new Map(existing.map((e) => [key(e), e]));
      want = inp.campaign.enabled ? this.desired(inp, byKey).posts : [];
      const seen = new Set<string>();
      for (const p of want) {
        const k = key(p);
        seen.add(k);
        const e = byKey.get(k);
        // a status refresh after an edit, image or decision touches only those posts
        if (opts.only && (!e || !opts.only.includes(e.id))) continue;
        const data = {
          stageKey: p.slot.stageKey, dayNo: p.slot.dayNo ?? null, dueAt: p.dueAt, kind: p.kind,
          templateId: p.templateId,
          data: {
            label: p.slot.label, postType: p.slot.postType, missing: p.missing, creative: p.creative ?? null,
            ...(p.live ? { live: p.live } : {}), ...(p.kind === 'milestone' ? { slot: p.slot } : {}),
          } as any,
        };
        if (!e) {
          const f = this.finalize(inp, p, null);
          await tx.campaignPost.create({
            data: {
              ...data, campaignId, slotKey: p.slot.slotKey, mode: p.mode, platform: p.platform, lang: p.lang,
              text: f.text, status: p.dueAt.getTime() < now ? 'past' : f.status, checks: { results: f.results } as any,
            },
          });
          counts.created++;
          continue;
        }
        if (DONE.has(e.status)) {
          const changed = e.text !== p.text || new Date(e.dueAt).getTime() !== p.dueAt.getTime();
          if (changed && !(e.checks as any)?.changedAfterPost) {
            await tx.campaignPost.update({ where: { id: e.id }, data: { checks: { ...(e.checks ?? {}), changedAfterPost: true } } });
            counts.updated++;
          } else counts.unchanged++;
          continue;
        }
        const f = this.finalize(inp, p, e);
        const status = e.status === 'past' && new Date(e.dueAt).getTime() === p.dueAt.getTime() ? 'past' : f.status;
        const checks = { ...(e.checks ?? {}), results: f.results };
        const same = e.text === f.text && e.status === status && new Date(e.dueAt).getTime() === p.dueAt.getTime() && e.templateId === p.templateId
          && stable(e.data) === stable(data.data) && stable(e.checks) === stable(checks);
        if (same) { counts.unchanged++; continue; }
        await tx.campaignPost.update({ where: { id: e.id }, data: { ...data, text: f.text, status, checks: checks as any } });
        counts.updated++;
      }
      for (const e of opts.only ? [] : existing) {
        if (seen.has(key(e)) || DONE.has(e.status) || e.status === 'cancelled') continue;
        await tx.campaignPost.update({ where: { id: e.id }, data: { status: 'cancelled' } });
        counts.cancelled++;
      }
      if (!opts.only) await tx.campaign.update({ where: { id: campaignId }, data: { builtFrom: { hash: inp.hash } as any, builtAt: new Date() } });
    }, { timeout: 60_000 }));
    if (!opts.quiet) await this.run(() => this.db().campaignLog.create({
      data: { campaignId, action: 'rebuild', actorId, actorName, detail: counts as any },
    })).catch(() => { /* best effort */ });
    return counts;
  }

  /* ── campaigns ─────────────────────────────────────────────────────── */

  /** IPOs worth a campaign now (open, upcoming, recently closed or listed) plus any with a campaign. */
  async list() {
    const since = new Date(Date.now() - 30 * 86400_000);
    const camps: any[] = await this.run(() => this.db().campaign.findMany({ select: { id: true, ipoId: true, enabled: true, planKey: true, builtAt: true } }));
    const campByIpo = new Map(camps.map((c) => [c.ipoId, c]));
    const ipos: any[] = await this.run(() => this.prisma.ipo.findMany({
      where: {
        OR: [
          { id: { in: camps.map((c) => c.ipoId) } },
          { openDate: { gte: since } }, { closeDate: { gte: since } }, { listingDate: { gte: since } },
          { AND: [{ openDate: null }, { createdAt: { gte: new Date(Date.now() - 120 * 86400_000) } }] },
        ],
      },
      select: { id: true, symbol: true, name: true, type: true, openDate: true, closeDate: true, listingDate: true, hidden: true },
      orderBy: [{ openDate: { sort: 'desc', nulls: 'first' } }],
      take: 300,
    }));
    const groups: any[] = camps.length ? await this.run(() => this.db().campaignPost.groupBy({
      by: ['campaignId', 'status'], where: { campaignId: { in: camps.map((c) => c.id) } }, _count: { _all: true },
    })) : [];
    const nexts: any[] = camps.length ? await this.run(() => this.db().campaignPost.groupBy({
      by: ['campaignId'], where: { campaignId: { in: camps.map((c) => c.id) }, dueAt: { gte: new Date() }, status: { notIn: ['cancelled', 'past', 'posted'] } }, _min: { dueAt: true },
    })) : [];
    const countsBy = new Map<string, Record<string, number>>();
    for (const g of groups) {
      const m = countsBy.get(g.campaignId) ?? {};
      m[g.status] = g._count._all;
      countsBy.set(g.campaignId, m);
    }
    const nextBy = new Map(nexts.map((n) => [n.campaignId, n._min.dueAt]));
    return ipos.map((i) => {
      const c = campByIpo.get(i.id);
      return {
        ipoId: i.id, symbol: i.symbol, name: i.name, type: i.type, hidden: i.hidden,
        openDate: day(i.openDate), closeDate: day(i.closeDate), listingDate: day(i.listingDate),
        campaign: c ? { id: c.id, enabled: c.enabled, planKey: c.planKey, builtAt: c.builtAt, counts: countsBy.get(c.id) ?? {}, nextDue: nextBy.get(c.id) ?? null } : null,
      };
    });
  }

  /** One IPO's campaign page: facts, campaign (or a suggestion), plans, posts and what could not be scheduled. */
  async detail(symbol: string) {
    const ipo: any = await this.run(() => this.prisma.ipo.findUnique({ where: { symbol } }));
    if (!ipo) throw new NotFoundException('No such IPO.');
    const facts = await this.facts(ipo);
    const plans: any[] = await this.run(() => this.db().campaignPlan.findMany({ orderBy: { rank: 'asc' } }));
    const c: any = await this.run(() => this.db().campaign.findUnique({ where: { ipoId: ipo.id } }));
    const total: any = await this.run(() => this.prisma.ipoSubscription.findFirst({ where: { ipoId: ipo.id, category: 'total' }, select: { timesSubscribed: true } }));
    const demand = { total: total ? Number(total.timesSubscribed) : null, asOf: ipo.subscriptionAsOf };
    const suggestion = {
      planKey: ipo.type === 'sme' ? 'silver' : 'gold',
      content: { highlights: suggestHighlights(facts), highlightsGu: [], brandLink: '' } as CampaignContent,
    };
    if (!c) return { ipo: { id: ipo.id, symbol: ipo.symbol, name: ipo.name, type: ipo.type, hidden: ipo.hidden, logoUrl: ipo.logoUrl ?? null }, facts, plans, campaign: null, suggestion, demand, posts: [], skipped: [], bidDays: [] };
    const inp = await this.inputs(c.id);
    const plan = this.desired(inp!);
    const posts: any[] = await this.run(() => this.db().campaignPost.findMany({
      where: { campaignId: c.id }, orderBy: [{ dueAt: 'asc' }, { mode: 'asc' }, { platform: 'asc' }, { lang: 'asc' }],
      select: { id: true, slotKey: true, stageKey: true, dayNo: true, dueAt: true, mode: true, platform: true, lang: true, kind: true, templateId: true, text: true, imageUrl: true, imageSource: true, status: true, edited: true, data: true, checks: true, postedAt: true, postedByName: true },
    }));
    return {
      ipo: { id: ipo.id, symbol: ipo.symbol, name: ipo.name, type: ipo.type, hidden: ipo.hidden, logoUrl: ipo.logoUrl ?? null },
      facts, plans, campaign: c, suggestion, demand, posts, skipped: plan.skipped, bidDays: plan.bidDays,
      stale: (c.builtFrom as any)?.hash !== inp!.hash,
    };
  }

  /**
   * Attach an image to a group of posts of one campaign (the same slot, mode,
   * language and size share one image). A drawn image records the spec it was
   * drawn from, so the page can redraw it when the text changes; an uploaded
   * one is never replaced automatically, and the drawn one is kept to switch
   * back to. Posted posts are left alone.
   */
  async setImage(actorId: string | undefined, input: { campaignId: string; postIds: string[]; url: string; source: 'generated' | 'uploaded'; spec?: string }) {
    const ids = [...new Set(input.postIds)].slice(0, 50);
    if (!ids.length) throw new BadRequestException('No posts chosen.');
    const posts: any[] = await this.run(() => this.db().campaignPost.findMany({ where: { id: { in: ids }, campaignId: input.campaignId } }));
    if (posts.length !== ids.length) throw new BadRequestException('Those posts are not all in this campaign.');
    const by = await this.nameOf(actorId);
    let changed = 0;
    for (const p of posts) {
      if (DONE.has(p.status)) continue;
      const checks = { ...(p.checks ?? {}) } as any;
      if (input.source === 'generated') {
        if (p.imageSource === 'uploaded') { checks.generatedImage = input.url; checks.generatedSpec = input.spec ?? null; }
        else { checks.generatedImage = input.url; checks.imageSpec = input.spec ?? null; }
      } else {
        checks.imageUploadedBy = by; checks.imageUploadedById = actorId ?? null; checks.imageUploadedAt = new Date().toISOString(); checks.uploadSpec = checks.imageSpec ?? null;
      }
      const keepUploaded = input.source === 'generated' && p.imageSource === 'uploaded';
      await this.run(() => this.db().campaignPost.update({
        where: { id: p.id },
        data: keepUploaded ? { checks } : { imageUrl: input.url, imageSource: input.source, checks },
      }));
      changed++;
    }
    if (input.source === 'uploaded') {
      await this.run(() => this.db().campaignLog.create({
        data: { campaignId: input.campaignId, postId: ids[0], action: 'image.upload', actorId: actorId ?? null, actorName: by, detail: { posts: ids.length } as any },
      })).catch(() => { /* best effort */ });
    }
    if (changed) await this.rebuild(input.campaignId, actorId ?? null, by, { only: ids, quiet: true });
    return { changed };
  }

  /** Go back to the drawn image on posts that carry an uploaded one. */
  async revertImage(actorId: string | undefined, input: { campaignId: string; postIds: string[] }) {
    const posts: any[] = await this.run(() => this.db().campaignPost.findMany({ where: { id: { in: input.postIds.slice(0, 50) }, campaignId: input.campaignId } }));
    let changed = 0;
    for (const p of posts) {
      if (DONE.has(p.status) || p.imageSource !== 'uploaded') continue;
      const c = { ...(p.checks ?? {}) } as any;
      const url = c.generatedImage ?? null;
      delete c.imageUploadedBy; delete c.imageUploadedById; delete c.imageUploadedAt; delete c.uploadSpec;
      if (c.generatedSpec !== undefined) { c.imageSpec = c.generatedSpec; delete c.generatedSpec; }
      await this.run(() => this.db().campaignPost.update({ where: { id: p.id }, data: { imageUrl: url, imageSource: url ? 'generated' : null, checks: c } }));
      changed++;
    }
    const by = await this.nameOf(actorId);
    await this.run(() => this.db().campaignLog.create({
      data: { campaignId: input.campaignId, action: 'image.revert', actorId: actorId ?? null, actorName: by, detail: { posts: changed } as any },
    })).catch(() => { /* best effort */ });
    if (changed) await this.rebuild(input.campaignId, actorId ?? null, by, { only: posts.map((p) => p.id), quiet: true });
    return { changed };
  }

  /* ── post edits and approval (step 5) ──────────────────────────────── */

  private async postsOf(ids: string[]) {
    const uniq = [...new Set(ids.map(String))].slice(0, 50);
    if (!uniq.length) throw new BadRequestException('No posts chosen.');
    const posts: any[] = await this.run(() => this.db().campaignPost.findMany({ where: { id: { in: uniq } } }));
    if (posts.length !== uniq.length) throw new NotFoundException('Some of those posts no longer exist.');
    const done = posts.find((p) => DONE.has(p.status));
    if (done) throw new BadRequestException('A posted post cannot be changed.');
    return posts;
  }

  /** Refresh the statuses of these posts, campaign by campaign. */
  private async refresh(posts: any[], actorId: string | null, by: string | null) {
    const byCampaign = new Map<string, string[]>();
    for (const p of posts) byCampaign.set(p.campaignId, [...(byCampaign.get(p.campaignId) ?? []), p.id]);
    for (const [cid, ids] of byCampaign) await this.rebuild(cid, actorId, by, { only: ids, quiet: true });
  }

  private async logPosts(posts: any[], action: string, actorId: string | null, by: string | null, detail: any) {
    for (const p of posts) {
      await this.run(() => this.db().campaignLog.create({
        data: { campaignId: p.campaignId, postId: p.id, action, actorId, actorName: by, detail },
      })).catch(() => { /* best effort */ });
    }
  }

  /** Staff change a post's text. It then needs a second person's approval. */
  async editPost(actorId: string | undefined, input: { postId: string; text: string }) {
    const [p] = await this.postsOf([input.postId]);
    const text = String(input.text ?? '').replace(/\r\n/g, '\n').trim();
    if (!text) throw new BadRequestException('The post needs some text.');
    if (text.length > 5000) throw new BadRequestException('Keep the post under 5,000 characters.');
    if (!p.templateId) throw new BadRequestException('This post has no template yet, so there is nothing to edit.');
    const by = await this.nameOf(actorId);
    const c = { ...(p.checks ?? {}) } as any;
    c.editedById = actorId ?? null; c.editedBy = by; c.editedAt = new Date().toISOString();
    delete c.approval; delete c.rejection;
    await this.run(() => this.db().campaignPost.update({ where: { id: p.id }, data: { text, edited: true, checks: c } }));
    await this.logPosts([p], 'post.edit', actorId ?? null, by, { length: text.length });
    await this.refresh([p], actorId ?? null, by);
    return { ok: true };
  }

  /** Go back to the template's text. */
  async undoEdit(actorId: string | undefined, input: { postId: string }) {
    const [p] = await this.postsOf([input.postId]);
    if (!p.edited) return { ok: true };
    const by = await this.nameOf(actorId);
    const c = { ...(p.checks ?? {}) } as any;
    for (const k of ['editedById', 'editedBy', 'editedAt', 'approval', 'rejection']) delete c[k];
    await this.run(() => this.db().campaignPost.update({ where: { id: p.id }, data: { edited: false, checks: c } }));
    await this.logPosts([p], 'post.undo-edit', actorId ?? null, by, {});
    await this.refresh([p], actorId ?? null, by);
    return { ok: true };
  }

  /** Who prepared a post's human change: the editor of its text and the uploader of its image. */
  private preparers(p: any): { ids: string[]; names: string[] } {
    const c = (p.checks ?? {}) as any;
    const ids = [p.edited ? c.editedById : null, p.imageSource === 'uploaded' ? c.imageUploadedById : null].filter(Boolean) as string[];
    const names = [p.edited ? c.editedBy : null, p.imageSource === 'uploaded' ? c.imageUploadedBy : null].filter(Boolean) as string[];
    return { ids: [...new Set(ids)], names: [...new Set(names)] };
  }

  /**
   * Approve or reject posts that need approval. The approver may not be the
   * person who edited the text or uploaded the image, and a post that fails a
   * check cannot be approved. A decision holds only for the text and image it
   * was given for.
   */
  async decidePosts(actorId: string | undefined, input: { postIds: string[]; decision: 'approved' | 'rejected'; note?: string }) {
    if (!actorId) throw new BadRequestException('Sign in again.');
    const note = String(input.note ?? '').trim().slice(0, 2000);
    if (input.decision === 'rejected' && !note) throw new BadRequestException('Say why the post is rejected.');
    const posts = await this.postsOf(input.postIds);
    const problems: string[] = [];
    for (const p of posts) {
      const label = `${(p.data as any)?.label ?? p.stageKey} (${p.platform}, ${p.lang})`;
      if (!['needs_approval', 'rejected', 'approved'].includes(p.status)) problems.push(`${label} does not need approval.`);
      else if (this.preparers(p).ids.includes(actorId)) problems.push(`${label}: you prepared this change, so someone else must approve it.`);
      else if (input.decision === 'approved' && ((p.checks as any)?.results?.errors ?? []).length) problems.push(`${label} fails a check.`);
    }
    if (problems.length) throw new BadRequestException({ message: problems[0], problems });
    const by = await this.nameOf(actorId);
    const at = new Date().toISOString();
    for (const p of posts) {
      const c = { ...(p.checks ?? {}) } as any;
      const stamp = { byId: actorId, byName: by, at, textHash: campaignTextHash(p.text), imageUrl: p.imageUrl ?? null, note: note || null };
      if (input.decision === 'approved') { c.approval = stamp; delete c.rejection; } else { c.rejection = stamp; delete c.approval; }
      const prep = this.preparers(p);
      await this.run(() => this.prisma.$transaction(async (tx: any) => {
        await tx.campaignPost.update({ where: { id: p.id }, data: { checks: c } });
        await tx.campaignApproval.create({
          data: {
            targetType: 'post', targetId: p.id, preparedById: prep.ids[0] ?? null, preparedByName: prep.names.join(', ') || null,
            approverId: actorId, approverName: by, decision: input.decision, note: note || null,
            checklist: { textHash: stamp.textHash, imageUrl: stamp.imageUrl } as any,
          },
        });
      }));
    }
    await this.logPosts(posts, input.decision === 'approved' ? 'post.approve' : 'post.reject', actorId, by, note ? { note } : {});
    await this.refresh(posts, actorId, by);
    return { done: posts.length };
  }

  /** Posts waiting for a decision, across every campaign, soonest first. */
  async approvals() {
    const rows: any[] = await this.run(() => this.db().campaignPost.findMany({
      where: { status: { in: ['needs_approval', 'rejected'] } }, orderBy: [{ dueAt: 'asc' }], take: 300,
      select: { id: true, campaignId: true, stageKey: true, dueAt: true, mode: true, platform: true, lang: true, text: true, imageUrl: true, imageSource: true, status: true, edited: true, data: true, checks: true },
    }));
    const camps: any[] = rows.length ? await this.run(() => this.db().campaign.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.campaignId))] } }, select: { id: true, ipoId: true } })) : [];
    const ipos: any[] = camps.length ? await this.run(() => this.prisma.ipo.findMany({ where: { id: { in: camps.map((c) => c.ipoId) } }, select: { id: true, symbol: true, name: true } })) : [];
    const ipoOf = new Map(camps.map((c) => [c.id, ipos.find((i) => i.id === c.ipoId)]));
    return rows.map((r) => {
      const i = ipoOf.get(r.campaignId);
      const prep = this.preparers(r);
      return { ...r, symbol: i?.symbol ?? null, ipoName: i?.name ?? null, preparedById: prep.ids, preparedBy: prep.names };
    });
  }

  /** Create or update an IPO's campaign, then rebuild its posts. */
  async nameOf(actorId?: string): Promise<string | null> {
    if (!actorId) return null;
    const u: any = await this.run(() => this.prisma.user.findUnique({ where: { id: actorId }, select: { name: true, username: true } }));
    return u?.name || u?.username || null;
  }

  async save(actorId: string | undefined, input: CampaignSaveInput) {
    const actorName = await this.nameOf(actorId);
    const ipo: any = await this.run(() => this.prisma.ipo.findUnique({ where: { id: input.ipoId }, select: { id: true, symbol: true } }));
    if (!ipo) throw new NotFoundException('No such IPO.');
    const plan: any = await this.run(() => this.db().campaignPlan.findUnique({ where: { key: input.planKey } }));
    if (!plan) throw new BadRequestException('Choose a plan.');
    const overrides = input.overrides && Object.keys(input.overrides).length ? input.overrides : null;
    const problems = campaignSettingsProblems(mergeCampaignSettings(plan.settings as CampaignSettings, overrides as any));
    const content = cleanContent(input.content ?? {});
    problems.push(...contentProblems(content));
    if (problems.length) throw new BadRequestException({ message: `The campaign was not saved: ${problems[0]}`, problems });
    const row: any = await this.run(() => this.db().campaign.upsert({
      where: { ipoId: ipo.id },
      create: { ipoId: ipo.id, enabled: !!input.enabled, planKey: input.planKey, overrides: overrides as any, content: content as any, createdById: actorId ?? null, createdByName: actorName, updatedById: actorId ?? null, updatedByName: actorName },
      update: { enabled: !!input.enabled, planKey: input.planKey, overrides: (overrides ?? null) as any, content: content as any, updatedById: actorId ?? null, updatedByName: actorName },
    }));
    await this.run(() => this.db().campaignLog.create({
      data: { campaignId: row.id, action: 'campaign.save', actorId: actorId ?? null, actorName, detail: { enabled: row.enabled, planKey: row.planKey, custom: !!overrides } as any },
    })).catch(() => { /* best effort */ });
    await this.run(() => this.prisma.auditLog.create({
      data: { action: 'campaign.save', actorId: actorId ?? null, targetType: 'campaign', targetId: row.id, targetLabel: ipo.symbol, detail: { enabled: row.enabled, planKey: row.planKey } as any },
    })).catch(() => { /* best effort */ });
    const counts = await this.rebuild(row.id, actorId ?? null, actorName);
    return { campaign: row, counts };
  }
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
function cleanContent(c: any): CampaignContent {
  const list = (v: any) => (Array.isArray(v) ? v.map((x) => String(x ?? '').trim()).slice(0, 3) : []);
  const str = (v: any, max: number) => String(v ?? '').trim().slice(0, max);
  const out: CampaignContent = {
    highlights: list(c.highlights), highlightsGu: list(c.highlightsGu),
    hashtags: str(c.hashtags, 300), rhpDate: str(c.rhpDate, 10), priceBandDate: str(c.priceBandDate, 10),
    filingDate: str(c.filingDate, 10), brandLink: str(c.brandLink, 300),
  };
  if (['drhp', 'sebi_observations', 'exchange_approval'].includes(c.filingEvent)) out.filingEvent = c.filingEvent;
  for (const k of Object.keys(out) as (keyof CampaignContent)[]) {
    const v: any = out[k];
    if (v === '' || (Array.isArray(v) && !v.some(Boolean))) delete out[k];
  }
  return out;
}
function contentProblems(c: CampaignContent): string[] {
  const out: string[] = [];
  for (const [k, label] of [['rhpDate', 'RHP date'], ['priceBandDate', 'Price-band announcement date'], ['filingDate', 'DRHP / SEBI event date']] as const) {
    const v = c[k];
    if (v && !ISO.test(v)) out.push(`${label} must be a date.`);
  }
  if (c.brandLink && !/^https:\/\/[^\s]+$/.test(c.brandLink)) out.push('The Brand link must start with https://.');
  if (c.filingDate && !c.filingEvent) out.push('Choose what happened on the DRHP / SEBI date.');
  for (const h of [...(c.highlights ?? []), ...(c.highlightsGu ?? [])]) if (h.length > 160) out.push('Keep each highlight under 160 characters.');
  return out;
}
