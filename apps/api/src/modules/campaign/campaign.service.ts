import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CAMPAIGN_TEMPLATE_CHECKLIST, CAMPAIGN_TEMPLATE_KEYS, campaignSettingsProblems, campaignTemplateChecks,
  DEFAULT_CAMPAIGN_PLANS, gujaratiChanged,
} from '@investoyard/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { tenantContext } from '../../common/tenant-context';
import { STARTER_TEMPLATES } from './starter-templates';

export interface PlanUpdateInput { key: string; name?: string; description?: string; settings: unknown }
export interface TemplateSaveInput { baseId: string; name?: string; content: unknown; notes?: string }
export interface TemplateApproveInput { id: string; checklist: string[]; nativeChecked?: boolean; note?: string }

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

  /**
   * The shared lines used to check and preview a template: the approved version
   * when there is one, otherwise the newest. A draft of the shared lines is
   * checked against its own content.
   */
  private async sharedContent(): Promise<Record<string, unknown>> {
    const rows: any[] = await this.run(() => this.db().campaignTemplate.findMany({
      where: { stageKey: '_shared', status: { in: ['approved', 'draft'] } }, orderBy: { version: 'desc' },
    }));
    const pick = rows.find((r) => r.status === 'approved') ?? rows[0];
    return (pick?.content ?? {}) as Record<string, unknown>;
  }

  /** Who wrote a version, for maker-checker. The starter set was written before
   *  import (not by whoever clicked the button), so it has no author to exclude. */
  private authorOf(row: any): string | null { return row.source === 'edited' ? row.createdById ?? null : null; }

  private async latestVersion(stageKey: string): Promise<number> {
    const top: any = await this.run(() => this.db().campaignTemplate.findFirst({ where: { stageKey }, orderBy: { version: 'desc' }, select: { version: true } }));
    return top?.version ?? 0;
  }

  async templateDetail(id: string) {
    const row: any = await this.run(() => this.db().campaignTemplate.findUnique({ where: { id } }));
    if (!row) throw new NotFoundException('No such template.');
    const shared = row.stageKey === '_shared' ? row.content : await this.sharedContent();
    const [history, approvals, latest] = await Promise.all([
      this.run(() => this.db().campaignTemplate.findMany({
        where: { stageKey: row.stageKey }, orderBy: { version: 'desc' },
        select: { id: true, version: true, status: true, source: true, needsNativeCheck: true, createdByName: true, createdAt: true, approvedByName: true, approvedAt: true },
      })),
      this.run(() => this.db().campaignApproval.findMany({ where: { targetType: 'template', targetId: id }, orderBy: { createdAt: 'desc' } })),
      this.latestVersion(row.stageKey),
    ]);
    return {
      ...row,
      authorId: this.authorOf(row),
      isLatest: row.version === latest,
      shared,
      checks: campaignTemplateChecks(row.stageKey, row.content, shared as Record<string, unknown>),
      history,
      approvals,
    };
  }

  /**
   * Save an edit as a NEW version (draft). Only the newest version can be
   * edited, so two people cannot branch one template. Older drafts and
   * rejected versions are retired; the approved version stays in use until the
   * new one is approved. A Gujarati change needs a fresh native check.
   */
  async saveTemplate(actorId: string | undefined, input: TemplateSaveInput) {
    const base: any = await this.run(() => this.db().campaignTemplate.findUnique({ where: { id: input.baseId } }));
    if (!base) throw new NotFoundException('No such template.');
    if (base.version !== await this.latestVersion(base.stageKey)) throw new ConflictException('A newer version of this template exists; open that one to edit.');
    const content = input.content as any;
    if (!content || typeof content !== 'object' || Array.isArray(content)) throw new BadRequestException('The template content is missing.');
    if (base.stageKey !== '_shared') {
      const extra = Object.keys(content).filter((k) => k !== 'brand' && k !== 'ghost');
      if (extra.length) throw new BadRequestException(`Unknown part of a template: ${extra.join(', ')}.`);
    }
    if (JSON.stringify(content) === JSON.stringify(base.content) && (input.name ?? base.name) === base.name) {
      throw new BadRequestException('Nothing was changed.');
    }
    const by = await this.actorName(actorId);
    const name = String(input.name ?? base.name).trim() || base.name;
    const row: any = await this.run(() => this.prisma.$transaction(async (tx: any) => {
      await tx.campaignTemplate.updateMany({ where: { stageKey: base.stageKey, status: { in: ['draft', 'rejected'] } }, data: { status: 'retired' } });
      return tx.campaignTemplate.create({
        data: {
          stageKey: base.stageKey, version: base.version + 1, name, status: 'draft',
          timing: base.timing ?? undefined, content,
          needsNativeCheck: base.needsNativeCheck || gujaratiChanged(base.content, content),
          source: 'edited', notes: String(input.notes ?? '').trim() || base.notes || null,
          createdById: actorId ?? null, createdByName: by,
        },
      });
    }));
    await this.log('template.edit', actorId, by, { stageKey: row.stageKey, version: row.version }, { id: row.id, label: `${row.name} v${row.version}` });
    return row;
  }

  /**
   * Approve a draft. Refused when: it is not the newest version, the approver
   * wrote it, an automatic check fails, a checklist item is not ticked, or the
   * Gujarati needs a native check that was not confirmed. Approving retires the
   * previously approved version.
   */
  async approveTemplate(actorId: string | undefined, input: TemplateApproveInput) {
    if (!actorId) throw new ForbiddenException('Sign in again.');
    const row: any = await this.run(() => this.db().campaignTemplate.findUnique({ where: { id: input.id } }));
    if (!row) throw new NotFoundException('No such template.');
    if (row.status !== 'draft') throw new ConflictException(`Only a draft can be approved; this version is ${row.status}.`);
    if (row.version !== await this.latestVersion(row.stageKey)) throw new ConflictException('A newer version exists; approve that one.');
    if (this.authorOf(row) === actorId) throw new ForbiddenException('You wrote this version, so someone else must approve it.');
    const shared = row.stageKey === '_shared' ? row.content : await this.sharedContent();
    const problems = [...campaignTemplateChecks(row.stageKey, row.content, shared).errors];
    const ticked = new Set(input.checklist ?? []);
    const missing = CAMPAIGN_TEMPLATE_CHECKLIST.filter((c) => !ticked.has(c.key));
    if (missing.length) problems.push(`Not ticked: ${missing.map((c) => c.label).join('; ')}.`);
    if (row.needsNativeCheck && !input.nativeChecked) problems.push('Confirm that a native speaker has checked the Gujarati.');
    if (problems.length) throw new BadRequestException({ message: `Not approved: ${problems[0]}`, problems });
    const by = await this.actorName(actorId);
    const updated: any = await this.run(() => this.prisma.$transaction(async (tx: any) => {
      await tx.campaignTemplate.updateMany({ where: { stageKey: row.stageKey, status: 'approved', id: { not: row.id } }, data: { status: 'retired' } });
      const u = await tx.campaignTemplate.update({
        where: { id: row.id },
        data: { status: 'approved', approvedById: actorId, approvedByName: by, approvedAt: new Date(), needsNativeCheck: false },
      });
      await tx.campaignApproval.create({
        data: {
          targetType: 'template', targetId: row.id, preparedById: row.createdById ?? null, preparedByName: row.createdByName ?? null,
          approverId: actorId, approverName: by, decision: 'approved',
          checklist: { items: [...ticked], nativeChecked: !!input.nativeChecked } as any,
          note: String(input.note ?? '').trim() || null,
        },
      });
      return u;
    }));
    await this.log('template.approve', actorId, by, { stageKey: row.stageKey, version: row.version }, { id: row.id, label: `${row.name} v${row.version}` });
    return updated;
  }

  async rejectTemplate(actorId: string | undefined, input: { id: string; note: string }) {
    if (!actorId) throw new ForbiddenException('Sign in again.');
    const note = String(input.note ?? '').trim();
    if (!note) throw new BadRequestException('Say what needs to change.');
    const row: any = await this.run(() => this.db().campaignTemplate.findUnique({ where: { id: input.id } }));
    if (!row) throw new NotFoundException('No such template.');
    if (row.status !== 'draft') throw new ConflictException(`Only a draft can be rejected; this version is ${row.status}.`);
    const by = await this.actorName(actorId);
    const updated: any = await this.run(() => this.prisma.$transaction(async (tx: any) => {
      const u = await tx.campaignTemplate.update({ where: { id: row.id }, data: { status: 'rejected' } });
      await tx.campaignApproval.create({
        data: {
          targetType: 'template', targetId: row.id, preparedById: row.createdById ?? null, preparedByName: row.createdByName ?? null,
          approverId: actorId, approverName: by, decision: 'rejected', note,
        },
      });
      return u;
    }));
    await this.log('template.reject', actorId, by, { stageKey: row.stageKey, version: row.version, note }, { id: row.id, label: `${row.name} v${row.version}` });
    return updated;
  }

  /** The keys a template may have (for the screens). */
  templateKeys() { return CAMPAIGN_TEMPLATE_KEYS; }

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
