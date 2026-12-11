import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { campaignSettingsProblems, DEFAULT_CAMPAIGN_PLANS } from '@investoyard/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { tenantContext } from '../../common/tenant-context';
import { STARTER_TEMPLATES } from './starter-templates';

export interface PlanUpdateInput { key: string; name?: string; description?: string; settings: unknown }

/**
 * IPO Campaign Module (2026-12-11), step 1: plans and templates. Platform data
 * with no tenant, reached only by our own team (the controller requires scope
 * "all"). The module never writes to the IPO or subscription tables.
 */
@Injectable()
export class CampaignService {
  constructor(private prisma: PrismaService) {}

  private db(): any { return this.prisma as any; }
  private run<T>(fn: () => Promise<T>): Promise<T> { return tenantContext.runUnscoped(fn); }

  private async actorName(actorId?: string): Promise<string | null> {
    if (!actorId) return null;
    const u = await this.run(() => this.prisma.user.findUnique({ where: { id: actorId }, select: { name: true, username: true } }));
    return u?.name || u?.username || null;
  }

  private async log(action: string, actorId: string | undefined, actorName: string | null, detail: Record<string, unknown>, target: { campaignId?: string; postId?: string; label: string; id: string }) {
    await this.run(() => this.db().campaignLog.create({
      data: { action, actorId: actorId ?? null, actorName, campaignId: target.campaignId ?? null, postId: target.postId ?? null, detail: detail as any },
    })).catch(() => { /* best effort */ });
    await this.run(() => this.prisma.auditLog.create({
      data: { action: `campaign.${action}`, actorId: actorId ?? null, targetType: 'campaign', targetId: target.id, targetLabel: target.label, detail: detail as any },
    })).catch(() => { /* best effort */ });
  }

  /* ── plans ───────────────────────────────────────────────────────────── */

  /** The plans, creating the three agreed defaults the first time the table is read empty. */
  async listPlans() {
    const n = await this.run(() => this.db().campaignPlan.count());
    if (n === 0) {
      await this.run(() => this.db().campaignPlan.createMany({
        data: DEFAULT_CAMPAIGN_PLANS.map((p) => ({ key: p.key, name: p.name, description: p.description, rank: p.rank, settings: p.settings as any })),
        skipDuplicates: true,
      }));
    }
    return this.run(() => this.db().campaignPlan.findMany({ orderBy: [{ rank: 'asc' }, { name: 'asc' }] }));
  }

  async updatePlan(actorId: string | undefined, input: PlanUpdateInput) {
    const problems = campaignSettingsProblems(input.settings);
    const name = String(input.name ?? '').trim();
    if (input.name !== undefined && !name) problems.unshift('The plan needs a name.');
    if (problems.length) throw new BadRequestException({ message: `The plan was not saved: ${problems[0]}`, problems });
    const by = await this.actorName(actorId);
    const existing = await this.run(() => this.db().campaignPlan.findUnique({ where: { key: input.key } }));
    if (!existing) throw new NotFoundException('No such plan.');
    const row: any = await this.run(() => this.db().campaignPlan.update({
      where: { key: input.key },
      data: {
        ...(input.name !== undefined ? { name } : {}),
        ...(input.description !== undefined ? { description: String(input.description ?? '').trim() || null } : {}),
        settings: input.settings as any,
        updatedById: actorId ?? null,
        updatedByName: by,
      },
    }));
    await this.log('plan.update', actorId, by, { key: input.key }, { id: row.id, label: row.name });
    return row;
  }

  /* ── templates ───────────────────────────────────────────────────────── */

  /** Every template version, newest first within each post kind. */
  async listTemplates() {
    const rows = await this.run(() => this.db().campaignTemplate.findMany({
      orderBy: [{ stageKey: 'asc' }, { version: 'desc' }],
      select: {
        id: true, stageKey: true, version: true, name: true, status: true, needsNativeCheck: true, source: true,
        notes: true, timing: true, createdByName: true, createdAt: true, approvedByName: true, approvedAt: true,
      },
    }));
    return { rows, starterCount: STARTER_TEMPLATES.length };
  }

  async templateDetail(id: string) {
    const row = await this.run(() => this.db().campaignTemplate.findUnique({ where: { id } }));
    if (!row) throw new NotFoundException('No such template.');
    return row;
  }

  /**
   * Load the starter set as version 1 drafts. Only into an EMPTY table: once any
   * template exists, an import could only duplicate or overwrite work already
   * done on them.
   */
  async importStarter(actorId: string | undefined) {
    const existing: any = await this.run(() => this.db().campaignTemplate.count());
    if (existing > 0) throw new ConflictException('Templates are already loaded; edit them instead.');
    const by = await this.actorName(actorId);
    const res: any = await this.run(() => this.db().campaignTemplate.createMany({
      data: STARTER_TEMPLATES.map((t) => ({
        stageKey: t.stageKey, version: 1, name: t.name, status: 'draft',
        timing: (t.timing ?? undefined) as any, content: t.content as any,
        needsNativeCheck: t.needsNativeCheck, source: t.source, notes: t.notes,
        createdById: actorId ?? null, createdByName: by,
      })),
      skipDuplicates: true,
    }));
    await this.log('templates.import', actorId, by, { count: res.count }, { id: 'templates', label: 'Starter templates' });
    return { imported: res.count };
  }
}
