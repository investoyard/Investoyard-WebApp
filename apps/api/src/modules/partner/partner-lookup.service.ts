import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PAN_PATTERN, bidWebhookEvent } from '@investoyard/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { PiiVaultService } from '../../common/pii-vault.service';
import { tenantContext } from '../../common/tenant-context';
import { PartnerService } from './partner.service';
import { PartnerBidsService, type PartnerCtx } from './partner-bids.service';
import { allotmentResult, last4, maskUpi } from './partner-read.util';

export interface LookupQuery {
  ipoSymbol?: string;
  applicationNumber?: string;
  pan?: string;
}

/** An application number as we hand them out: our series numbers, test numbers, ASBA form numbers. */
const APP_NO = /^[A-Za-z0-9/_-]{1,32}$/;

/**
 * Most applications one answer carries. A PAN is usually on one or two, but a
 * partner that reuses a placeholder PAN can have dozens of printed forms on one
 * IPO (58 on ARDEE, measured) — the oldest are returned and `truncated` says so.
 */
export const LOOKUP_MAX = 100;

/** Bid statuses that end a bid without an allotment — an allotment block on them would read "pending" for ever. */
const NO_ALLOTMENT = new Set(['rejected', 'failed', 'dp_failed', 'cancelled', 'draft']);

const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const str = (v: unknown) => (v == null ? '' : String(v).trim());

/**
 * POST /partner/v1/applications/lookup (2026-12-07) — everything about one
 * application, by IPO + application number or by IPO + PAN.
 *
 * ONE ENDPOINT FOR BOTH CHANNELS. A partner's "application" is either an online
 * bid (its number is the exchange application number we assigned) or a printed
 * form (its number is the ASBA form number). Which of the two a key sees
 * follows its scopes: bids:read → bids, prints:read → prints.
 *
 * POST, NOT GET, BECAUSE OF THE PAN. A query string is written to the web
 * server's access log; a request body is not. The call changes nothing.
 *
 * Only the partner's OWN applications, under its tenant context (RLS) AND a
 * named tenantId. Online bids only in the key's own mode. PII masked, as every
 * partner read is.
 */
@Injectable()
export class PartnerLookupService {
  constructor(
    private prisma: PrismaService,
    private vault: PiiVaultService,
    private partner: PartnerService,
    private bids: PartnerBidsService,
  ) {}

  async lookup(ctx: PartnerCtx, allowlist: string[], scopes: string[], q: LookupQuery) {
    const symbol = str(q?.ipoSymbol);
    const appNo = str(q?.applicationNumber);
    const pan = str(q?.pan).toUpperCase().replace(/\s+/g, '');
    if (!symbol) throw new BadRequestException('ipoSymbol is required.');
    if (!appNo && !pan) throw new BadRequestException('Send applicationNumber or pan, with ipoSymbol.');
    if (appNo && pan) throw new BadRequestException('Send applicationNumber or pan, not both.');
    if (appNo && !APP_NO.test(appNo)) throw new BadRequestException('applicationNumber may hold only letters, digits, / _ and -, up to 32 characters.');
    if (pan && !PAN_PATTERN.test(pan)) throw new BadRequestException('pan must be a valid PAN (five letters, four digits, one letter).');

    const ipo: any = await tenantContext.runUnscoped(() =>
      this.prisma.ipo.findFirst({
        where: { symbol: { equals: symbol, mode: 'insensitive' }, hidden: false },
        select: {
          id: true, symbol: true, name: true, type: true, lotSize: true, priceBandMin: true, priceBandMax: true,
          openDate: true, closeDate: true, allotmentDate: true, listingDate: true,
        },
      }),
    );
    if (!ipo) throw new NotFoundException(`IPO '${symbol}' not found.`);

    /* What this key may see. A key that can read bids is held to the same
       rules as Get bids (a live key needs bidding open and an IP allowlist);
       when it can also read prints, a refusal there narrows the answer to
       prints rather than refusing the call. */
    const notIncluded: string[] = [];
    let withBids = scopes.includes('bids:read');
    const withPrints = scopes.includes('prints:read');
    if (withBids) {
      try {
        this.bids.assertCaller(ctx, allowlist);
      } catch (e: any) {
        if (!withPrints) throw e;
        withBids = false;
        notIncluded.push(`Online bids: ${e?.message ?? 'not available to this key.'}`);
      }
    } else {
      notIncluded.push('Online bids: this key does not have the bids:read scope.');
    }
    if (!withPrints) notIncluded.push('Printed forms: this key does not have the prints:read scope.');

    const tenantId = ctx.tenant.id;
    const [bidRows, printRows] = await Promise.all([
      withBids
        ? this.prisma.application.findMany({
          where: {
            tenantId, ipoId: ipo.id, testMode: ctx.mode === 'test', partnerOrderId: { not: null },
            ...(appNo ? { applicationNumber: appNo } : { bidApplicant: { panHash: this.vault.hash(pan) } }),
          },
          include: { ipo: true, bidApplicant: true },
          orderBy: { createdAt: 'asc' },
          take: LOOKUP_MAX + 1,
        })
        : Promise.resolve([] as any[]),
      withPrints
        ? this.prisma.application.findMany({
          where: {
            ...this.partner.ownPrintsWhere(tenantId), ipoId: ipo.id,
            // Every stored print payload carries its PAN trimmed and upper-cased
            // (measured: 5,099 of 5,099), so an exact JSON match finds them all —
            // including the prints whose client profile was deleted in September.
            ...(appNo ? { asbaFormNo: appNo } : { partnerPayload: { path: ['pan'], equals: pan } }),
          },
          include: { profile: { select: { fullName: true, panTokenRef: true } }, ipo: { select: { symbol: true } } },
          orderBy: { createdAt: 'asc' },
          take: LOOKUP_MAX + 1,
        })
        : Promise.resolve([] as any[]),
    ]);

    if (bidRows.length + printRows.length === 0) {
      const what = appNo ? 'with that application number' : 'for that PAN';
      const scope = withBids && withPrints ? '' : withBids ? ' (online bids only — this key cannot read prints)' : ' (printed forms only)';
      throw new NotFoundException(`No application of yours on ${ipo.symbol} ${what}${scope}.`);
    }

    const fileReceived = !!(await tenantContext.runUnscoped(() =>
      this.prisma.allotmentImport.findFirst({ where: { ipoId: ipo.id, status: 'done' }, select: { id: true } }),
    ));

    const truncated = printRows.length + bidRows.length > LOOKUP_MAX;
    // Online bids first: a PAN holds at most a few, and they must not be crowded out by prints.
    const bidsKept = (bidRows as any[]).slice(0, LOOKUP_MAX);
    const prints = (printRows as any[]).slice(0, LOOKUP_MAX - bidsKept.length);
    const applications: any[] = [];
    for (const a of bidsKept) applications.push(await this.bidDetail(a, ipo.lotSize, fileReceived));
    for (const r of prints) {
      applications.push({
        type: 'print',
        applicationNumber: r.asbaFormNo ?? null,
        ...(await this.partner.printDetailOf(r)),
        allotment: allotmentResult(r, ipo.lotSize, fileReceived),
      });
    }

    return {
      lookupBy: appNo ? 'applicationNumber' : 'pan',
      mode: ctx.mode,
      ipo: {
        symbol: ipo.symbol,
        name: ipo.name,
        board: ipo.type === 'sme' ? 'sme' : 'mainboard',
        priceBandMin: ipo.priceBandMin != null ? Number(ipo.priceBandMin) : null,
        priceBandMax: ipo.priceBandMax != null ? Number(ipo.priceBandMax) : null,
        lotSize: ipo.lotSize ?? null,
        openDate: day(ipo.openDate),
        closeDate: day(ipo.closeDate),
        allotmentDate: day(ipo.allotmentDate),
        listingDate: day(ipo.listingDate),
      },
      total: applications.length,
      truncated,
      applications,
      notIncluded,
    };
  }

  /** One online bid with everything we know about it. */
  private async bidDetail(a: any, lotSize: number | null, fileReceived: boolean) {
    const [events, instructions, operations, webhooks] = await Promise.all([
      this.prisma.applicationStatusEvent.findMany({
        where: { applicationId: a.id }, orderBy: { at: 'asc' }, select: { status: true, detail: true, at: true },
      }),
      this.prisma.bidInstruction.findMany({
        where: { applicationId: a.id, tenantId: a.tenantId }, orderBy: { at: 'asc' },
        select: { action: true, consentRef: true, terms: true, at: true },
      }),
      this.prisma.bidOperation.findMany({
        where: { applicationId: a.id }, orderBy: { createdAt: 'asc' },
        select: { action: true, state: true, qty: true, price: true, atCutoff: true, reference: true, errorCode: true, reason: true, attempts: true, postedAt: true, createdAt: true },
      }),
      this.prisma.webhookDelivery.findMany({
        where: { applicationId: a.id, tenantId: a.tenantId }, orderBy: { createdAt: 'asc' },
        select: { event: true, state: true, attempts: true, lastStatus: true, lastError: true, deliveredAt: true, createdAt: true },
      }),
    ]);
    const b = a.bidApplicant;
    const recorded = !!a.allottedAt;
    return {
      type: 'bid',
      ...this.bids.view(a),
      applicant: b ? {
        fullName: b.fullName,
        panMasked: await this.maskOf(b.panTokenRef, (v) => this.vault.mask(v)),
        depository: b.depository,
        dpId: b.dpId || null,
        clientIdMasked: await this.maskOf(b.clientIdTokenRef, last4),
        upiMasked: await this.maskOf(b.upiTokenRef, maskUpi),
      } : null,
      allotment: recorded || !NO_ALLOTMENT.has(a.status) ? allotmentResult(a, lotSize, fileReceived) : null,
      history: events.map((e) => ({ event: bidWebhookEvent(e.status, e.detail as any), status: e.status, at: e.at })),
      instructions: instructions.map((i) => ({ action: i.action, consentRef: i.consentRef, terms: i.terms, at: i.at })),
      exchangeRequests: operations.map((o) => ({
        action: o.action,
        state: o.state,
        qty: o.qty,
        price: o.price != null ? Number(o.price) : null,
        atCutoff: o.atCutoff,
        exchangeReference: o.reference ?? null,
        errorCode: o.errorCode ?? null,
        reason: o.reason ?? null,
        attempts: o.attempts,
        queuedAt: o.createdAt,
        sentAt: o.postedAt ?? null,
      })),
      webhooks: webhooks.map((w) => ({
        event: w.event, state: w.state, attempts: w.attempts, lastHttpStatus: w.lastStatus ?? null,
        lastError: w.lastError ?? null, deliveredAt: w.deliveredAt ?? null, createdAt: w.createdAt,
      })),
    };
  }

  /** Resolve a vault token and mask it; null when it cannot be read. */
  private async maskOf(ref: string | null | undefined, mask: (v: string) => string): Promise<string | null> {
    if (!ref) return null;
    try { return mask(await this.vault.resolve(ref)); } catch { return null; }
  }
}

