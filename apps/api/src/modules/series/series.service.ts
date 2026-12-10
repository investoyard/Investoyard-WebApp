import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  SERIES_KINDS, SERIES_KIND_LABEL, badEmails, blockHolds, formatSeriesNo, freeInStock, isSeriesKind, largestBlock, mergeRanges,
  ourSeriesRanges, overlaps, parseSeriesNo, pickBlock, seriesConflicts, seriesWidth, splitEmails, stockSummary,
  type GivenRow, type NumRange,
} from '@investoyard/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../../common/email.service';
import { tenantContext } from '../../common/tenant-context';
import { seriesEmail, standardSubject, type SeriesEmailIpo } from './series-email';

/** Most numbers one allocation may hand out — a guard against a typo like 5000000. */
export const SERIES_MAX_COUNT = 1_000_000;

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const clean = (v: unknown) => String(v ?? '').trim();
const emailList = (v: unknown) => splitEmails(v).join(', ');

/** What every allocation read needs: the broker or partner it went to, and the IPO. */
const ALLOC_INCLUDE = {
  broker: { select: { name: true } },
  tenant: { select: { name: true, code: true } },
  ipo: { select: { symbol: true, name: true } },
} as const;

/** Who an allocation goes to: a broker from our list, or one of our partners / branches. */
interface Recipient {
  type: 'broker' | 'partner';
  id: string;
  name: string;
  contactPerson: string | null;
  emails: string;
  defaultCc: string;
  active: boolean;
}

export interface BrokerInput { name: string; contactPerson?: string; mobile?: string; emails: string; defaultCc?: string; active?: boolean; notes?: string }
export interface StockInput { ipoId: string; member: string; kind: string; from: string; to: string; note?: string; printerId?: string }
export interface AllocateLine { member: string; kind: string; count: number }
export interface AllocateInput {
  /** exactly one of brokerId (a broker) or tenantId (a partner / branch) */
  ipoId: string; brokerId?: string; tenantId?: string; lines: AllocateLine[];
  to?: string; cc?: string; replyTo?: string; note?: string; subject?: string; send?: boolean;
}

/**
 * Application-number series given to brokers (2026-12-10). The arithmetic is in
 * shared-types `seriesAlloc.ts`; this is the I/O. None of these tables carries a
 * tenant: this is platform data, reached only by our own team (the controller
 * requires scope "all").
 */
@Injectable()
export class SeriesService {
  constructor(private prisma: PrismaService, private email: EmailService) {}

  private db(): any { return this.prisma as any; }
  private run<T>(fn: () => Promise<T>): Promise<T> { return tenantContext.runUnscoped(fn); }

  private async actorName(actorId?: string): Promise<string | null> {
    if (!actorId) return null;
    const u = await this.run(() => this.prisma.user.findUnique({ where: { id: actorId }, select: { name: true, username: true } }));
    return u?.name || u?.username || null;
  }

  private audit(actorId: string | undefined, action: string, targetId: string, label: string, detail: Record<string, unknown>) {
    return this.run(() => this.prisma.auditLog.create({
      data: { action, actorId: actorId ?? null, targetType: 'series', targetId, targetLabel: label, detail: detail as any },
    })).catch(() => { /* best effort */ });
  }

  /* ── brokers ─────────────────────────────────────────────────────────── */

  listBrokers() {
    return this.run(() => this.db().seriesBroker.findMany({
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { allocations: true } } },
    }));
  }

  private checkBroker(b: Partial<BrokerInput>) {
    if (b.name !== undefined && !clean(b.name)) throw new BadRequestException('Enter the broker’s name.');
    if (b.emails !== undefined) {
      if (!splitEmails(b.emails).length) throw new BadRequestException('Enter at least one email address.');
      const bad = badEmails(b.emails);
      if (bad.length) throw new BadRequestException(`Not a valid email address: ${bad.join(', ')}`);
    }
    if (b.defaultCc) {
      const bad = badEmails(b.defaultCc);
      if (bad.length) throw new BadRequestException(`Not a valid CC address: ${bad.join(', ')}`);
    }
  }

  private brokerData(b: Partial<BrokerInput>) {
    const d: Record<string, unknown> = {};
    if (b.name !== undefined) d.name = clean(b.name);
    if (b.contactPerson !== undefined) d.contactPerson = clean(b.contactPerson) || null;
    if (b.mobile !== undefined) d.mobile = clean(b.mobile) || null;
    if (b.emails !== undefined) d.emails = emailList(b.emails);
    if (b.defaultCc !== undefined) d.defaultCc = emailList(b.defaultCc) || null;
    if (b.active !== undefined) d.active = !!b.active;
    if (b.notes !== undefined) d.notes = clean(b.notes) || null;
    return d;
  }

  async createBroker(actorId: string | undefined, b: BrokerInput) {
    this.checkBroker(b);
    try {
      const row: any = await this.run(() => this.db().seriesBroker.create({ data: this.brokerData(b) }));
      await this.audit(actorId, 'series.broker.create', row.id, row.name, {});
      return row;
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException('A broker with that name already exists.');
      throw e;
    }
  }

  async updateBroker(actorId: string | undefined, id: string, b: Partial<BrokerInput>) {
    this.checkBroker(b);
    try {
      const row: any = await this.run(() => this.db().seriesBroker.update({ where: { id }, data: this.brokerData(b) }));
      await this.audit(actorId, 'series.broker.update', row.id, row.name, { fields: Object.keys(this.brokerData(b)) });
      return row;
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException('A broker with that name already exists.');
      if (e?.code === 'P2025') throw new NotFoundException('No such broker.');
      throw e;
    }
  }

  /* ── partners ────────────────────────────────────────────────────────── */

  /**
   * Suggested email addresses per partner: the contact email from its empanelment
   * profile, the support email from its published contact details, then the
   * emails of its Admin logins (or any other active login). Users are RLS-scoped, so
   * the read clears the tenant setting first (the pooled-connection rule).
   */
  private async partnerEmails(tenantIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!tenantIds.length) return out;
    const [, members, contacts, tenants]: any[] = await this.run(() => this.prisma.$transaction([
      this.prisma.$executeRaw`SELECT set_config('app.current_tenant_id', '', true)`,
      this.prisma.membership.findMany({
        where: { tenantId: { in: tenantIds }, status: 'active', user: { status: 'active', email: { not: null } } },
        select: { tenantId: true, role: { select: { name: true } }, user: { select: { email: true } } },
      }),
      this.prisma.tenantContent.findMany({ where: { tenantId: { in: tenantIds }, key: 'contact' }, select: { tenantId: true, value: true } }),
      this.prisma.tenant.findMany({ where: { id: { in: tenantIds } }, select: { id: true, profile: true } }),
    ]));
    for (const id of tenantIds) {
      const list: string[] = [];
      // the contact email from the partner's empanelment profile comes first: every partner has one
      const profileEmail = (tenants as any[]).find((t) => t.id === id)?.profile?.contactEmail;
      if (profileEmail) list.push(String(profileEmail));
      const support = (contacts as any[]).find((c) => c.tenantId === id)?.value?.supportEmail;
      if (support) list.push(String(support));
      const mine = (members as any[]).filter((m) => m.tenantId === id);
      const admins = mine.filter((m) => /admin/i.test(m.role?.name ?? '')).map((m) => m.user.email);
      list.push(...(admins.length ? admins : mine.map((m) => m.user.email)));
      const seen = new Set<string>();
      const good = splitEmails(list.join(',')).filter((e) => !badEmails(e).length && !seen.has(e.toLowerCase()) && seen.add(e.toLowerCase()));
      out.set(id, good.join(', '));
    }
    return out;
  }

  /** Our partners and branches that can be given numbers, with suggested email addresses. */
  async listPartners() {
    const rows: any[] = await this.run(() => this.prisma.tenant.findMany({
      where: { type: { in: ['partner', 'branch'] as any }, status: 'active' },
      select: { id: true, name: true, code: true, type: true, parent: { select: { name: true } }, _count: { select: { seriesAllocations: true } } } as any,
      orderBy: { name: 'asc' },
    }));
    const emails = await this.partnerEmails(rows.map((r) => r.id));
    return rows.map((r) => ({
      id: r.id, name: r.name, code: r.code ?? null, type: r.type, parentName: r.parent?.name ?? null,
      emails: emails.get(r.id) ?? '', allocationCount: r._count?.seriesAllocations ?? 0,
    }));
  }

  /** The broker or partner an allocation names. Exactly one of the two must be given. */
  private async recipient(a: { brokerId?: string; tenantId?: string }): Promise<Recipient> {
    const brokerId = clean(a.brokerId), tenantId = clean(a.tenantId);
    if (!!brokerId === !!tenantId) throw new BadRequestException('Pick a broker or a partner.');
    if (brokerId) {
      const b: any = await this.run(() => this.db().seriesBroker.findUnique({ where: { id: brokerId } }));
      if (!b) throw new NotFoundException('No such broker.');
      return { type: 'broker', id: b.id, name: b.name, contactPerson: b.contactPerson ?? null, emails: b.emails, defaultCc: b.defaultCc ?? '', active: b.active };
    }
    const t: any = await this.run(() => this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true, type: true, status: true } }));
    if (!t || (t.type !== 'partner' && t.type !== 'branch')) throw new NotFoundException('No such partner.');
    const emails = (await this.partnerEmails([t.id])).get(t.id) ?? '';
    return { type: 'partner', id: t.id, name: t.name, contactPerson: null, emails, defaultCc: '', active: t.status === 'active' };
  }

  /* ── IPOs ────────────────────────────────────────────────────────────── */

  /** The IPO picker: IPOs with series entered, plus those opening or closing within 60 days, or matching `q`. */
  async ipoOptions(q?: string) {
    const term = clean(q);
    const near = new Date(Date.now() - 60 * 86_400_000), far = new Date(Date.now() + 60 * 86_400_000);
    const rows = await this.run(() => this.prisma.ipo.findMany({
      where: term.length >= 2
        ? { OR: [{ symbol: { contains: term, mode: 'insensitive' } }, { name: { contains: term, mode: 'insensitive' } }] }
        : { OR: [{ seriesStock: { some: {} } }, { closeDate: { gte: near, lte: far } }, { openDate: { gte: near, lte: far } }] } as any,
      select: {
        id: true, symbol: true, name: true, type: true, openDate: true, closeDate: true,
        _count: { select: { seriesStock: true, seriesAllocations: true } },
      } as any,
      orderBy: { openDate: 'desc' },
      take: 60,
    }));
    return rows.map((r: any) => ({
      id: r.id, symbol: r.symbol, name: r.name, type: r.type, openDate: day(r.openDate), closeDate: day(r.closeDate),
      stockCount: r._count.seriesStock, allocationCount: r._count.seriesAllocations,
    }));
  }

  private async ipoRow(id: string) {
    const ipo = await this.run(() => this.prisma.ipo.findUnique({
      where: { id },
      select: { id: true, symbol: true, name: true, type: true, exchanges: true, openDate: true, closeDate: true, priceBandMin: true, priceBandMax: true, lotSize: true, extra: true },
    }));
    if (!ipo) throw new NotFoundException('No such IPO.');
    return ipo as any;
  }

  private emailIpo(ipo: any): SeriesEmailIpo {
    return {
      name: ipo.name, symbol: ipo.symbol, type: ipo.type, exchanges: ipo.exchanges ?? [],
      openDate: day(ipo.openDate), closeDate: day(ipo.closeDate),
      priceBandMin: ipo.priceBandMin ? Number(ipo.priceBandMin) : null,
      priceBandMax: ipo.priceBandMax ? Number(ipo.priceBandMax) : null,
      lotSize: ipo.lotSize ?? null,
    };
  }

  /** The syndicate members named on the IPO form (Basic Details → IPO Partner). */
  private partnerMembers(extra: any): string[] {
    const rows = Array.isArray(extra?.partners) ? extra.partners : [];
    return [...new Set<string>(rows.map((r: any) => clean(r?.member)).filter(Boolean))];
  }

  private stockOut(s: any) {
    return {
      id: s.id, member: s.member, kind: s.kind, from: num(s.fromNo), to: num(s.toNo), width: s.width, note: s.note, createdAt: s.createdAt,
      printerId: s.printerId ?? null, printerName: s.printer?.name ?? null,
    };
  }
  private allocOut(a: any) {
    return {
      id: a.id, ipoId: a.ipoId, brokerId: a.brokerId ?? null, tenantId: a.tenantId ?? null,
      recipientType: a.tenantId ? 'partner' : 'broker',
      // the display name of whoever got it, broker or partner (kept as brokerName so older screens still read it)
      brokerName: a.broker?.name ?? a.tenant?.name ?? null, partnerCode: a.tenant?.code ?? null,
      ipoSymbol: a.ipo?.symbol ?? null, ipoName: a.ipo?.name ?? null,
      member: a.member, kind: a.kind, from: num(a.fromNo), to: num(a.toNo), width: a.width, count: a.count,
      status: a.status, returnedToPool: a.returnedToPool, cancelledAt: a.cancelledAt, cancelReason: a.cancelReason, cancelledByName: a.cancelledByName,
      toEmails: a.toEmails, ccEmails: a.ccEmails, replyTo: a.replyTo,
      emailStatus: a.emailStatus, emailError: a.emailError, sentAt: a.sentAt, sendCount: a.sendCount,
      batchId: a.batchId ?? a.id, subject: a.subject ?? null,
      note: a.note, createdByName: a.createdByName, createdAt: a.createdAt,
    };
  }

  /** One IPO's whole picture: its blocks, our own ranges, what each broker holds, and what is free. */
  async ipoDetail(ipoId: string) {
    const ipo = await this.ipoRow(ipoId);
    const [stock, allocs] = await this.run(() => Promise.all([
      this.db().ipoSeriesStock.findMany({ where: { ipoId }, orderBy: { fromNo: 'asc' }, include: { printer: { select: { name: true } } } }),
      this.db().seriesAllocation.findMany({ where: { ipoId }, orderBy: { createdAt: 'desc' }, include: { broker: { select: { name: true } }, tenant: { select: { name: true, code: true } } } }),
    ]));
    const stockRows = (stock as any[]).map((s) => this.stockOut(s));
    const allocRows = await this.withPrinters((allocs as any[]).map((a) => this.allocOut(a)));
    const oursList = ourSeriesRanges(ipo.extra);
    const ours = oursList.map((o) => o.range);
    const given: GivenRow[] = allocRows.map((a) => ({ id: a.id, from: a.from, to: a.to, status: a.status, returnedToPool: a.returnedToPool }));
    const summaries = stockSummary(stockRows, ours, given);
    // Series an allocation can draw from: one per member + type that has stock.
    const groups = new Map<string, { member: string; kind: string; free: number; largest: number; next: number | null; width: number }>();
    for (const s of stockRows) {
      const k = `${s.member}\u0000${s.kind}`;
      const g = groups.get(k) ?? { member: s.member, kind: s.kind, free: 0, largest: 0, next: null, width: s.width };
      const free = freeInStock({ from: s.from, to: s.to }, ours, given);
      g.free += free.reduce((n, r) => n + (r.to - r.from + 1), 0);
      g.largest = Math.max(g.largest, largestBlock(free));
      if (free.length && (g.next === null || free[0].from < g.next)) g.next = free[0].from;
      groups.set(k, g);
    }
    return {
      ipo: { ...this.emailIpo(ipo), id: ipo.id },
      members: this.partnerMembers(ipo.extra),
      ours: oursList,
      stock: stockRows.map((s, i) => ({ ...s, ...summaries[i] })),
      series: [...groups.values()],
      allocations: allocRows,
      conflicts: seriesConflicts(ipo.extra, allocRows.map((a) => ({ id: a.id, label: `${a.brokerName} · ${formatSeriesNo(a.from, a.width)}–${formatSeriesNo(a.to, a.width)}`, from: a.from, to: a.to, status: a.status, returnedToPool: a.returnedToPool }))),
    };
  }

  /* ── stock ───────────────────────────────────────────────────────────── */

  async addStock(actorId: string | undefined, s: StockInput) {
    const ipo = await this.ipoRow(s.ipoId);
    const member = clean(s.member);
    if (!member) throw new BadRequestException('Pick the syndicate member the block came from.');
    if (!isSeriesKind(s.kind)) throw new BadRequestException('Pick the form type.');
    const from = parseSeriesNo(s.from), to = parseSeriesNo(s.to);
    if (from === null || to === null) throw new BadRequestException('From and To must be numbers (digits only, up to 15).');
    if (from > to) throw new BadRequestException('From must not be greater than To.');
    if (to - from + 1 > 50_000_000) throw new BadRequestException('That block has more than 5 crore numbers — check From and To.');
    const existing: any[] = await this.run(() => this.db().ipoSeriesStock.findMany({ where: { ipoId: s.ipoId } }));
    const clash = existing.find((e) => overlaps({ from, to }, { from: num(e.fromNo), to: num(e.toNo) }));
    if (clash) {
      throw new ConflictException(`This block overlaps one already entered (${formatSeriesNo(num(clash.fromNo), clash.width)}–${formatSeriesNo(num(clash.toNo), clash.width)}). Each number may be entered once.`);
    }
    const width = Math.max(seriesWidth(s.from), seriesWidth(s.to));
    const printerId = await this.checkPrinter(s.printerId);
    const row: any = await this.run(() => this.db().ipoSeriesStock.create({
      data: { ipoId: s.ipoId, member, kind: s.kind, fromNo: BigInt(from), toNo: BigInt(to), width, note: clean(s.note) || null, printerId, createdById: actorId ?? null },
      include: { printer: { select: { name: true } } },
    }));
    await this.audit(actorId, 'series.stock.add', row.id, `${ipo.symbol} ${formatSeriesNo(from, width)}–${formatSeriesNo(to, width)}`, { member, kind: s.kind, count: to - from + 1 });
    return this.stockOut(row);
  }

  /** A printer id from Masters -> Printers, or null. An inactive printer cannot be put on a block. */
  private async checkPrinter(id?: string | null): Promise<string | null> {
    const v = clean(id);
    if (!v) return null;
    const p: any = await this.run(() => this.db().seriesPrinter.findUnique({ where: { id: v } }));
    if (!p) throw new BadRequestException('No such printer. Add it under Masters -> Printers.');
    if (!p.active) throw new BadRequestException(`Printer ${p.name} is switched off. Switch it on under Masters -> Printers first.`);
    return p.id;
  }

  /** Change a block's printer or note. The numbers of a block never change; remove and re-add for that. */
  async updateStock(actorId: string | undefined, id: string, o: { printerId?: string | null; note?: string }) {
    const row: any = await this.run(() => this.db().ipoSeriesStock.findUnique({ where: { id }, include: { ipo: { select: { symbol: true } }, printer: { select: { name: true } } } }));
    if (!row) throw new NotFoundException('No such block.');
    const data: Record<string, unknown> = {};
    if (o.printerId !== undefined) data.printerId = o.printerId === row.printerId ? row.printerId : await this.checkPrinter(o.printerId);
    if (o.note !== undefined) data.note = clean(o.note) || null;
    if (!Object.keys(data).length) return this.stockOut(row);
    const out: any = await this.run(() => this.db().ipoSeriesStock.update({ where: { id }, data, include: { printer: { select: { name: true } } } }));
    await this.audit(actorId, 'series.stock.update', id, `${row.ipo?.symbol} ${formatSeriesNo(num(row.fromNo), row.width)}–${formatSeriesNo(num(row.toNo), row.width)}`, {
      printer: { from: row.printer?.name ?? null, to: out.printer?.name ?? null }, note: o.note !== undefined,
    });
    return this.stockOut(out);
  }

  async deleteStock(actorId: string | undefined, id: string) {
    const row: any = await this.run(() => this.db().ipoSeriesStock.findUnique({ where: { id }, include: { ipo: { select: { symbol: true } } } }));
    if (!row) throw new NotFoundException('No such block.');
    const r: NumRange = { from: num(row.fromNo), to: num(row.toNo) };
    const allocs: any[] = await this.run(() => this.db().seriesAllocation.findMany({ where: { ipoId: row.ipoId } }));
    const held = allocs.filter((a) => blockHolds({ id: a.id, from: num(a.fromNo), to: num(a.toNo), status: a.status, returnedToPool: a.returnedToPool })
      && overlaps(r, { from: num(a.fromNo), to: num(a.toNo) }));
    if (held.length) throw new ConflictException(`Numbers from this block have been given out (${held.length} allocation${held.length === 1 ? '' : 's'}). Cancel and return those first.`);
    await this.run(() => this.db().ipoSeriesStock.delete({ where: { id } }));
    await this.audit(actorId, 'series.stock.delete', id, `${row.ipo?.symbol} ${formatSeriesNo(r.from, row.width)}–${formatSeriesNo(r.to, row.width)}`, {});
    return { ok: true };
  }

  /* ── allocate ────────────────────────────────────────────────────────── */

  private checkCount(count: number) {
    if (!Number.isInteger(count) || count < 1) throw new BadRequestException('Enter how many numbers to give (a whole number).');
    if (count > SERIES_MAX_COUNT) throw new BadRequestException(`One allocation can give at most ${SERIES_MAX_COUNT.toLocaleString('en-IN')} numbers.`);
  }

  private checkAddresses(to: string, cc: string, replyTo: string) {
    if (!splitEmails(to).length) throw new BadRequestException('Enter at least one To address.');
    const bad = [...badEmails(to), ...badEmails(cc), ...badEmails(replyTo)];
    if (bad.length) throw new BadRequestException(`Not a valid email address: ${bad.join(', ')}`);
    if (splitEmails(replyTo).length > 1) throw new BadRequestException('Reply-To takes one address.');
  }

  /** The free ranges of one member + type, given what is held right now. */
  private freeFor(stock: any[], ours: NumRange[], allocs: any[], member: string, kind: string): NumRange[] {
    const given: GivenRow[] = allocs.map((a) => ({ id: a.id, from: num(a.fromNo), to: num(a.toNo), status: a.status, returnedToPool: a.returnedToPool }));
    const rows = stock.filter((s) => s.member === member && s.kind === kind);
    return mergeRanges(rows.flatMap((s) => freeInStock({ from: num(s.fromNo), to: num(s.toNo) }, ours, given)));
  }

  private widthFor(stock: any[], member: string, kind: string, block: NumRange): number {
    const s = stock.find((x) => x.member === member && x.kind === kind && num(x.fromNo) <= block.from && num(x.toNo) >= block.to);
    return s?.width ?? 0;
  }

  /** Every line checked before anything is read: at least one, each a known type, each type once, a sane count. */
  private checkLines(lines: AllocateLine[]) {
    if (!lines?.length) throw new BadRequestException('Add at least one line: a form type and how many.');
    const seen = new Set<string>();
    for (const l of lines) {
      if (!isSeriesKind(l.kind)) throw new BadRequestException('Pick the form type on every line.');
      if (seen.has(l.kind)) throw new BadRequestException(`${SERIES_KIND_LABEL[l.kind]} is on two lines. Each form type may be given once per email.`);
      seen.add(l.kind);
      if (!clean(l.member)) throw new BadRequestException(`Pick the series for ${SERIES_KIND_LABEL[l.kind]}.`);
      this.checkCount(l.count);
    }
  }

  /**
   * The block each line would get, in order. A block planned for one line is
   * counted as taken for the next, so even two lines on one series could never
   * be handed the same numbers.
   */
  private planLines(stock: any[], ours: NumRange[], allocs: any[], lines: AllocateLine[]) {
    const taken = [...allocs];
    return lines.map((l) => {
      const has = stock.some((s) => s.member === l.member && s.kind === l.kind);
      const free = has ? this.freeFor(stock, ours, taken, l.member, l.kind) : [];
      const block = pickBlock(free, l.count);
      const width = block ? this.widthFor(stock, l.member, l.kind, block) : 0;
      if (block) taken.push({ id: `plan-${l.kind}`, fromNo: block.from, toNo: block.to, status: 'active', returnedToPool: false });
      return { line: l, has, block, width, largest: largestBlock(free) };
    });
  }

  /** Lines in the order the screen and the email list form types. */
  private ordered<T extends { kind: string }>(rows: T[]): T[] {
    return [...rows].sort((a, b) => SERIES_KINDS.indexOf(a.kind as any) - SERIES_KINDS.indexOf(b.kind as any));
  }

  /** What an allocation would give and the email it would send — writes nothing. */
  async preview(a: AllocateInput) {
    this.checkLines(a.lines);
    const ipo = await this.ipoRow(a.ipoId);
    const broker = await this.recipient(a);
    const [stock, allocs] = await this.run(() => Promise.all([
      this.db().ipoSeriesStock.findMany({ where: { ipoId: a.ipoId } }),
      this.db().seriesAllocation.findMany({ where: { ipoId: a.ipoId } }),
    ]));
    const plan = this.planLines(stock as any[], ourSeriesRanges(ipo.extra).map((o) => o.range), allocs as any[], this.ordered(a.lines));
    const ok = plan.every((p) => p.block);
    const total = plan.reduce((n, p) => n + p.line.count, 0);
    const lines = plan.map((p) => ({
      member: p.line.member, kind: p.line.kind, count: p.line.count, largest: p.largest, hasStock: p.has,
      block: p.block ? { ...p.block, width: p.width, fromText: formatSeriesNo(p.block.from, p.width), toText: formatSeriesNo(p.block.to, p.width) } : null,
    }));
    const mail = ok
      ? seriesEmail({
        brokerName: broker.name, contactPerson: broker.contactPerson, ipo: this.emailIpo(ipo), note: a.note, subject: a.subject,
        blocks: plan.map((p) => ({ kind: p.line.kind, member: p.line.member, from: p.block!.from, to: p.block!.to, width: p.width, count: p.line.count })),
      })
      : null;
    return {
      ok, lines,
      standardSubject: standardSubject(ipo, total),
      broker: { name: broker.name, emails: broker.emails, defaultCc: broker.defaultCc || null, type: broker.type },
      email: mail ? { subject: mail.subject, html: mail.html } : undefined,
    };
  }

  /**
   * Give a broker one block per line and email them together. All blocks are
   * chosen and written under one per-IPO lock, so two allocations at the same
   * moment can never get overlapping numbers — and if any line does not fit,
   * nothing is given. The email is sent after the write: if it fails, the
   * blocks stay with the broker and the email can be resent.
   */
  async allocate(actorId: string | undefined, a: AllocateInput) {
    this.checkLines(a.lines);
    const ipo = await this.ipoRow(a.ipoId);
    const broker = await this.recipient(a);
    if (!broker.active) throw new BadRequestException(broker.type === 'broker' ? `${broker.name} is marked inactive. Make the broker active first.` : `${broker.name} is not an active partner.`);
    const to = emailList(a.to ?? broker.emails);
    const cc = emailList(a.cc ?? '');
    const replyTo = emailList(a.replyTo ?? '');
    this.checkAddresses(to, cc, replyTo);
    const byName = await this.actorName(actorId);
    const ours = ourSeriesRanges(ipo.extra).map((o) => o.range);
    const batchId = randomUUID();
    const lines = this.ordered(a.lines);

    const rows: any[] = await this.run(() => this.prisma.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'broker-series:' + a.ipoId}::text))`;
      const [stock, allocs] = await Promise.all([
        tx.ipoSeriesStock.findMany({ where: { ipoId: a.ipoId } }),
        tx.seriesAllocation.findMany({ where: { ipoId: a.ipoId } }),
      ]);
      const plan = this.planLines(stock, ours, allocs, lines);
      for (const p of plan) {
        const label = SERIES_KIND_LABEL[p.line.kind as keyof typeof SERIES_KIND_LABEL];
        if (!p.has) throw new BadRequestException(`No ${label} block from ${p.line.member} is entered for ${ipo.symbol}. Nothing was given.`);
        if (!p.block) {
          throw new ConflictException(p.largest
            ? `${label}: there is no continuous run of ${p.line.count.toLocaleString('en-IN')} free numbers (the largest is ${p.largest.toLocaleString('en-IN')}). Nothing was given.`
            : `${label}: no free numbers are left in this series. Nothing was given.`);
        }
      }
      const out: any[] = [];
      for (const p of plan) {
        out.push(await tx.seriesAllocation.create({
          data: {
            ipoId: a.ipoId, brokerId: broker.type === 'broker' ? broker.id : null, tenantId: broker.type === 'partner' ? broker.id : null,
            member: p.line.member, kind: p.line.kind,
            fromNo: BigInt(p.block!.from), toNo: BigInt(p.block!.to), width: p.width, count: p.line.count,
            batchId, subject: clean(a.subject) || null,
            toEmails: to, ccEmails: cc || null, replyTo: replyTo || null, note: clean(a.note) || null,
            createdById: actorId ?? null, createdByName: byName,
          },
        }));
      }
      return out;
    }, { timeout: 20_000 }));

    await this.audit(actorId, 'series.allocate', batchId, `${ipo.symbol} → ${broker.name}`, {
      recipient: { type: broker.type, id: broker.id },
      lines: rows.map((r) => ({ member: r.member, kind: r.kind, from: num(r.fromNo), to: num(r.toNo), count: r.count })),
    });
    if (a.send !== false) await this.sendBatch(batchId);
    return this.batchRows(batchId);
  }

  async getAllocation(id: string) {
    const a = await this.run(() => this.db().seriesAllocation.findUnique({
      where: { id }, include: ALLOC_INCLUDE,
    }));
    if (!a) throw new NotFoundException('No such allocation.');
    return this.allocOut(a);
  }

  /** The rows that went in one email. A row from before batches existed is its own batch. */
  private batchWhere(key: string) {
    return { OR: [{ batchId: key }, { id: key, batchId: null }] };
  }

  async batchRows(key: string) {
    const rows: any[] = await this.run(() => this.db().seriesAllocation.findMany({
      where: this.batchWhere(key), include: ALLOC_INCLUDE,
    }));
    return this.ordered(rows).map((r) => this.allocOut(r));
  }

  /** Send (or resend) one email with every line of the batch still active; record the outcome on those rows. */
  private async sendBatch(key: string) {
    const all: any[] = await this.run(() => this.db().seriesAllocation.findMany({ where: this.batchWhere(key), include: { broker: true, tenant: { select: { name: true } } } }));
    const rows = this.ordered(all.filter((r) => r.status !== 'cancelled'));
    if (!rows.length) throw new BadRequestException('Every line of this email was cancelled; there is nothing to send.');
    const first = rows[0];
    const ipo = await this.ipoRow(first.ipoId);
    const mail = seriesEmail({
      brokerName: first.broker?.name ?? first.tenant?.name ?? '', contactPerson: first.broker?.contactPerson ?? null, ipo: this.emailIpo(ipo), note: first.note, subject: first.subject,
      blocks: rows.map((r) => ({ kind: r.kind, member: r.member, from: num(r.fromNo), to: num(r.toNo), width: r.width, count: r.count })),
    });
    const res = await this.email.send(
      { to: first.toEmails, cc: first.ccEmails || undefined, replyTo: first.replyTo || undefined, subject: mail.subject, text: mail.text, html: mail.html },
      { templateKey: 'series.allocation' },
    );
    const status = res.sent ? 'sent' : res.dev ? 'dev' : 'failed';
    await this.run(() => this.db().seriesAllocation.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: {
        emailStatus: status, emailError: res.sent ? null : (res.error ?? (res.dev ? 'Email is not set up (Provider Keys → Email).' : 'Not sent.')),
        ...(res.sent ? { sentAt: new Date(), sendCount: { increment: 1 } } : {}),
      },
    }));
    return status;
  }

  /** Send the whole email again (every line not cancelled), optionally to changed addresses. */
  async resend(actorId: string | undefined, id: string, o: { to?: string; cc?: string; replyTo?: string }) {
    const a: any = await this.run(() => this.db().seriesAllocation.findUnique({ where: { id } }));
    if (!a) throw new NotFoundException('No such allocation.');
    const key = a.batchId ?? a.id;
    const data: Record<string, unknown> = {};
    if (o.to !== undefined) data.toEmails = emailList(o.to);
    if (o.cc !== undefined) data.ccEmails = emailList(o.cc) || null;
    if (o.replyTo !== undefined) data.replyTo = emailList(o.replyTo) || null;
    this.checkAddresses(String(data.toEmails ?? a.toEmails), String(data.ccEmails ?? a.ccEmails ?? ''), String(data.replyTo ?? a.replyTo ?? ''));
    if (Object.keys(data).length) await this.run(() => this.db().seriesAllocation.updateMany({ where: this.batchWhere(key), data }));
    const status = await this.sendBatch(key);
    await this.audit(actorId, 'series.resend', key, key, { status });
    return this.batchRows(key);
  }

  async cancel(actorId: string | undefined, id: string, o: { reason?: string; returnToPool?: boolean }) {
    const a: any = await this.run(() => this.db().seriesAllocation.findUnique({ where: { id }, include: { broker: { select: { name: true } }, tenant: { select: { name: true } }, ipo: { select: { symbol: true } } } }));
    if (!a) throw new NotFoundException('No such allocation.');
    if (a.status === 'cancelled') throw new BadRequestException('This allocation is already cancelled.');
    const byName = await this.actorName(actorId);
    await this.run(() => this.db().seriesAllocation.update({
      where: { id },
      data: { status: 'cancelled', returnedToPool: !!o.returnToPool, cancelledAt: new Date(), cancelReason: clean(o.reason) || null, cancelledByName: byName },
    }));
    await this.audit(actorId, 'series.cancel', id, `${a.ipo?.symbol} → ${a.broker?.name ?? a.tenant?.name}`, { returnToPool: !!o.returnToPool, reason: clean(o.reason) || null });
    return this.getAllocation(id);
  }

  /* ── records ─────────────────────────────────────────────────────────── */

  /**
   * The printer of each allocation, read from the block(s) its numbers came from
   * at read time, so setting a printer on a block later shows on what was already given.
   */
  private async withPrinters<T extends { ipoId: string; member: string; kind: string; from: number; to: number }>(rows: T[]): Promise<(T & { printerName: string | null })[]> {
    const ipoIds = [...new Set(rows.map((r) => r.ipoId))];
    const stock: any[] = ipoIds.length
      ? await this.run(() => this.db().ipoSeriesStock.findMany({ where: { ipoId: { in: ipoIds } }, include: { printer: { select: { name: true } } } }))
      : [];
    return rows.map((r) => {
      const names = [...new Set(stock
        .filter((s) => s.ipoId === r.ipoId && s.member === r.member && s.kind === r.kind && overlaps({ from: r.from, to: r.to }, { from: num(s.fromNo), to: num(s.toNo) }))
        .map((s) => s.printer?.name).filter(Boolean))];
      return { ...r, printerName: names.length ? names.join(', ') : null };
    });
  }

  async allocations(f: { ipoId?: string; brokerId?: string; tenantId?: string; take?: number }) {
    const rows = await this.run(() => this.db().seriesAllocation.findMany({
      where: { ...(f.ipoId ? { ipoId: f.ipoId } : {}), ...(f.brokerId ? { brokerId: f.brokerId } : {}), ...(f.tenantId ? { tenantId: f.tenantId } : {}) },
      include: ALLOC_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(f.take ?? 500, 1), 5000),
    }));
    return this.withPrinters((rows as any[]).map((a) => this.allocOut(a)));
  }

  async allocationsCsv(f: { ipoId?: string; brokerId?: string; tenantId?: string }): Promise<string> {
    const rows = await this.allocations({ ...f, take: 5000 });
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const ist = (d: any) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '');
    const head = ['Date (IST)', 'IPO', 'Given to', 'Broker / partner', 'Partner code', 'Syndicate member', 'Type', 'Printer', 'From', 'To', 'Count', 'Status', 'Returned to pool', 'Email', 'Sent at (IST)', 'To', 'CC', 'Reply-To', 'Given by', 'Note', 'Cancel reason'];
    const lines = rows.map((r) => [
      ist(r.createdAt), r.ipoSymbol, r.brokerName, r.recipientType === 'partner' ? 'Partner' : 'Broker', r.partnerCode ?? '', r.member,
      isSeriesKind(r.kind) ? SERIES_KIND_LABEL[r.kind] : r.kind, r.printerName ?? '',
      formatSeriesNo(r.from, r.width), formatSeriesNo(r.to, r.width), r.count, r.status, r.returnedToPool ? 'yes' : '',
      r.emailStatus ?? '', ist(r.sentAt), r.toEmails, r.ccEmails ?? '', r.replyTo ?? '', r.createdByName ?? '', r.note ?? '', r.cancelReason ?? '',
    ].map(esc).join(','));
    return '﻿' + [head.join(','), ...lines].join('\r\n');
  }

  /**
   * How many of each broker's numbers appear in the registrar's allotment file
   * for this IPO, and how many were allotted or rejected. Matches the number as
   * written (same digit count) and the registrar's zero-padded form.
   */
  async usage(ipoId: string) {
    const ipo = await this.ipoRow(ipoId);
    const imports = await this.run(() => this.prisma.allotmentImport.count({ where: { ipoId } }));
    const allocs: any[] = await this.run(() => this.db().seriesAllocation.findMany({
      where: { ipoId }, include: { broker: { select: { name: true } }, tenant: { select: { name: true, code: true } } }, orderBy: { fromNo: 'asc' },
    }));
    // Zero-padded form ("0000000048345307"), which the registrar writes for some
    // banks: read ONCE per IPO. The CTE is MATERIALIZED so Postgres finds the
    // numbers from the index alone and touches the table only for the matches —
    // without it, it fetched every padded row (~5 lakh on JPL, 12 s) to find 3.
    const padded: { n: bigint; allotted: boolean; rejected: boolean }[] = [];
    if (allocs.length) {
      const lo = BigInt(Math.min(...allocs.map((a) => num(a.fromNo)))), hi = BigInt(Math.max(...allocs.map((a) => num(a.toNo))));
      const rows: any[] = await this.prisma.$queryRaw`
        WITH m AS MATERIALIZED (
          SELECT "applicationNo" FROM "AllotmentRecord"
          WHERE "ipoId" = ${ipoId} AND "applicationNo" >= '0' AND "applicationNo" < '1'
            AND ltrim("applicationNo", '0') ~ '^[0-9]{1,15}$'
            AND ltrim("applicationNo", '0')::bigint BETWEEN ${lo} AND ${hi}
        )
        SELECT ltrim(r."applicationNo", '0')::bigint AS n,
               (r."allottedShares" > 0) AS allotted,
               (coalesce(r."allottedShares", 0) = 0 AND coalesce(r.reason, '') <> '') AS rejected
        FROM m JOIN "AllotmentRecord" r ON r."ipoId" = ${ipoId} AND r."applicationNo" = m."applicationNo"`;
      padded.push(...rows);
    }
    const out = [];
    for (const a of allocs) {
      const from = num(a.fromNo), to = num(a.toNo);
      let used = 0, allotted = 0, rejected = 0;
      // Plain form, one digit count at a time (index range on (ipoId, applicationNo)).
      for (let len = String(from).length; len <= String(to).length; len++) {
        const lo = Math.max(from, len === 1 ? 0 : 10 ** (len - 1)), hi = Math.min(to, 10 ** len - 1);
        if (lo > hi) continue;
        const r: any[] = await this.prisma.$queryRaw`
          SELECT count(*)::int AS used,
                 count(*) FILTER (WHERE "allottedShares" > 0)::int AS allotted,
                 count(*) FILTER (WHERE coalesce("allottedShares",0) = 0 AND coalesce(reason,'') <> '')::int AS rejected
          FROM "AllotmentRecord"
          WHERE "ipoId" = ${ipoId} AND "applicationNo" >= ${String(lo)} AND "applicationNo" <= ${String(hi)} AND length("applicationNo") = ${len}`;
        used += r[0].used; allotted += r[0].allotted; rejected += r[0].rejected;
      }
      for (const p of padded) {
        const v = Number(p.n);
        if (v < from || v > to) continue;
        used++; if (p.allotted) allotted++; if (p.rejected) rejected++;
      }
      out.push({
        id: a.id, brokerName: a.broker?.name ?? a.tenant?.name ?? null, recipientType: a.tenantId ? 'partner' : 'broker', member: a.member, kind: a.kind, status: a.status,
        from, to, width: a.width, count: a.count, used, unused: Math.max(a.count - used, 0), allotted, rejected,
      });
    }
    return { ipo: { id: ipo.id, symbol: ipo.symbol, name: ipo.name }, registrarFileImported: imports > 0, rows: out };
  }
}
