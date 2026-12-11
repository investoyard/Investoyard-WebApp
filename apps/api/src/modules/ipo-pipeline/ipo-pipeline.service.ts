import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { tenantContext } from '../../common/tenant-context';
import { AlertsService } from '../alerts/alerts.service';
import {
  companyKey, isSebiBlockPage, parseSebiDetail, parseSebiList, parseSebiStatus, parseSebiYearly, sebiListTotal,
  type SebiFiling,
} from './sebi-parse';
import { applyFiling, applyStatusRow, applyYearlyRow, nearKeys, PIPELINE_STATUSES, type PipelineEventInput, type PipelineFields } from './pipeline-rules';
import { pdfItems } from './pdf-items';
import { applyNseSme, groupNseSme, nseRangeDate, type NseOfferDocRow } from './nse-sme';
import { attachPlan } from './attach-plan';
import { approvalEmail } from './approval-email';
import { drhpEmail, type DrhpItem } from './drhp-email';
import { istToday, pipelineSizeText, type PipelineDetails } from '@investoyard/shared-types';
import { Prisma } from '@prisma/client';
import { dateColumn, draftExchanges, draftExtra, issueSizeCrOf, matchMaster, suggestSymbol } from './catalogue-draft';
import { fillPlan, type IpoFillTarget } from './fill-plan';
import { PipelineDetailsService, StopBatch } from './pipeline-details.service';

/**
 * NSE Emerge — the SME source (2026-12-08). NSE serves its JSON only to a
 * caller holding the cookies its own page sets, so a run opens the page first.
 * `www.nseindia.com` now answers 301 to `.in`; we go straight there.
 */
const NSE = 'https://www.nseindia.in';
const NSE_PAGE = `${NSE}/companies-listing/corporate-filings-offer-documents`;
const NSE_SME_URL = (from: string, to: string) => `${NSE}/api/corporates/offerdocs?index=sme&from_date=${from}&to_date=${to}`;
/** Two years back on every run — one ~420 KB response — so a status change on an older draft is never missed. */
const SME_DAYS = 730;
const SME_ALERT_KEY = 'pipeline:nse';

const SEBI = 'https://www.sebi.gov.in';
const LIST_URL = (smid: number) => `${SEBI}/sebiweb/home/HomeAction.do?doListing=yes&sid=3&ssid=15&smid=${smid}`;
const AJAX_URL = `${SEBI}/sebiweb/ajax/home/getnewslistinfo.jsp`;
const STATUS_LIST_URL = `${SEBI}/sebiweb/home/HomeAction.do?doListing=yes&sid=3&ssid=14&smid=8`;
const LISTS = { drhp: { smid: 10, smText: 'Draft Offer Documents filed with SEBI' }, rhp: { smid: 11, smText: 'Red Herring Documents filed with ROC' } } as const;

/**
 * SEBI's firewall blocked four quick requests sent without the page's own
 * headers on 2026-12-07. So: the headers a browser on SEBI's own page sends,
 * ONE request at a time with a gap between them, and a block page stops the run
 * instead of being retried.
 */
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
};
const GAP_MS = Number(process.env.PIPELINE_GAP_MS ?? 4000);
const TICK_MS = 30 * 60_000;
const LIST_EVERY_MS = 3 * 3600_000;
const STATUS_EVERY_MS = 20 * 3600_000;
/** detail pages read per run for filings still missing their PDF link */
const DETAILS_PER_RUN = 120;
const YEARLY_EVERY_MS = 7 * 86400_000;
const BACKFILL_DAYS = 730;
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const ALERT_KEY = 'pipeline:sebi';

export type RunKind = 'lists' | 'status' | 'backfill' | 'sme' | 'yearly' | 'details';
/** DRHP cover pages read per run (2026-12-09) — every 30 minutes, so a backlog of ~230 clears in under a day. */
const DRHP_READS_PER_RUN = 12;
/**
 * The "New DRHPs / RHPs filed" email covers documents filed on or after this day — the
 * day it went live (2026-12-11, operator) — so the ~200 older drafts read in
 * the catch-up are never emailed.
 */
const DRHP_EMAIL_FROM = '2026-12-10';
/** A draft whose cover pages are still unread this long after we first saw it is emailed without the details. */
const DRHP_EMAIL_WAIT_MS = 24 * 3600_000;

class SebiBlocked extends Error {
  constructor() { super('SEBI’s firewall answered "Unauthorized Request Blocked" — the run stopped and will try again later.'); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Every kind a run row can carry. */
const RUN_KINDS = ['drhp-list', 'rhp-list', 'backfill', 'status', 'sme-list', 'yearly', 'yearly-file', 'details'];
/** The fetch log's "type" filter: one choice per thing the operator recognises. */
const RUN_GROUPS: Record<string, string[]> = {
  lists: ['drhp-list', 'rhp-list', 'backfill'], status: ['status'], sme: ['sme-list'], yearly: ['yearly', 'yearly-file'], details: ['details'],
};
/** YYYY-MM-DD plus n days, on the calendar alone. */
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
/** Midnight India time of a YYYY-MM-DD, as an instant. */
const istMidnight = (d: string) => new Date(`${d}T00:00:00+05:30`);
const PUBLIC_DOC_KINDS = ['drhp', 'udrhp', 'rhp', 'addendum', 'corrigendum', 'prospectus'];
const FIELDS: (keyof PipelineFields)[] = [
  'company', 'status', 'statusOn', 'leadManager', 'issueType', 'preFiling', 'drhpFiledOn', 'receivedOn',
  'lastCommunicationOn', 'approvedOn', 'withdrawnOn', 'returnedOn', 'rhpFiledOn', 'statusAsOn',
];
type Board = 'mainboard' | 'sme';
const byKey = (board: Board, companyKey: string) => ({ board_companyKey: { board, companyKey } });

/**
 * The IPO pipeline (2026-12-07): companies in SEBI's draft-offer process, read
 * from SEBI's DRHP and RHP lists (every 3 hours) and its weekly processing-
 * status PDF (checked daily, read only when a new one is published).
 *
 * The readers and the merge rules are pure and tested (`sebi-parse.ts`,
 * `pipeline-rules.ts`); this is the I/O around them. Nothing here downloads a
 * prospectus — we link to SEBI's own copy.
 */
@Injectable()
export class IpoPipelineService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('IpoPipeline');
  private timer?: NodeJS.Timeout;
  private boot?: NodeJS.Timeout;
  private busy = false;
  private lastRequestAt = 0;

  constructor(private prisma: PrismaService, private alerts: AlertsService, private details: PipelineDetailsService) {
    // "Send test" on this alert emails a real sample: the latest draft we have read.
    this.alerts.registerSample('pipeline-drhp', () => this.drhpSample());
  }

  private db(): any { return this.prisma as any; }

  onModuleInit() {
    // Same gate as the subscription poller: a second process (a boot test)
    // must not fetch from SEBI or write to the production database.
    if (process.env.PIPELINE_FETCH_DISABLED === 'true') return;
    this.boot = setTimeout(() => this.tick().catch((e) => this.log.warn(e.message)), 2 * 60_000);
    this.boot.unref();
    this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(e.message)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.boot) clearTimeout(this.boot);
  }

  /* ── scheduling ──────────────────────────────────────────────────────── */

  private async lastRun(kinds: string[]) {
    return tenantContext.runUnscoped(() => this.db().ipoPipelineRun.findFirst({ where: { kind: { in: kinds } }, orderBy: { startedAt: 'desc' } }));
  }

  /** Every 30 minutes: the history load once, then the lists every 3 hours and the status report daily. */
  async tick() {
    if (this.busy) return;
    await this.linkCatalogue().catch((e) => this.log.warn(`link: ${e.message}`));
    const backfilled = await tenantContext.runUnscoped(() => this.db().ipoPipelineRun.findFirst({ where: { kind: 'backfill', ok: true } }));
    if (!backfilled) { await this.run('backfill'); return; }
    const list = await this.lastRun(['drhp-list', 'rhp-list', 'backfill']);
    if (!list || Date.now() - new Date(list.startedAt).getTime() > LIST_EVERY_MS) await this.run('lists');
    const status = await this.lastRun(['status']);
    if (!status || Date.now() - new Date(status.startedAt).getTime() > STATUS_EVERY_MS) await this.run('status');
    const sme = await this.lastRun(['sme-list']);
    if (!sme || Date.now() - new Date(sme.startedAt).getTime() > LIST_EVERY_MS) await this.run('sme');
    const yearly = await this.lastRun(['yearly']);
    if (!yearly || Date.now() - new Date(yearly.startedAt).getTime() > YEARLY_EVERY_MS) await this.run('yearly');
    await this.run('details');
    await this.announceDrhps().catch((e) => this.log.warn(`drhp email: ${e.message}`));
  }

  /** One run, never two at once. Used by the timer and by the admin's "Run now". */
  async run(kind: RunKind): Promise<{ started: boolean; reason?: string }> {
    if (this.busy) return { started: false, reason: 'A fetch is already running.' };
    this.busy = true;
    try {
      if (kind === 'status') await this.runStatus();
      else if (kind === 'sme') await this.runSme();
      else if (kind === 'yearly') await this.runYearly();
      else if (kind === 'details') await this.runDetails();
      else await this.runLists(kind === 'backfill' ? BACKFILL_DAYS : 0);
      return { started: true };
    } finally {
      this.busy = false;
    }
  }

  /** Start a run in the background (the admin button must not wait a backfill out). */
  start(kind: RunKind): { started: boolean; reason?: string } {
    if (this.busy) return { started: false, reason: 'A fetch is already running.' };
    void this.run(kind).catch((e) => this.log.warn(`${kind}: ${e.message}`));
    return { started: true };
  }

  /* ── HTTP ────────────────────────────────────────────────────────────── */

  private async get(url: string, init: { method?: string; body?: string; referer?: string; cookie?: string; json?: boolean } = {}): Promise<Response> {
    const wait = this.lastRequestAt + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastRequestAt = Date.now();
    const res = await fetch(url, {
      method: init.method ?? 'GET',
      headers: {
        ...HEADERS,
        Referer: init.referer ?? `${SEBI}/`,
        ...(init.json ? { Accept: 'application/json, text/plain, */*' } : {}),
        ...(init.cookie ? { Cookie: init.cookie } : {}),
        ...(init.body ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' } : {}),
      },
      body: init.body,
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status} for ${url}`);
    return res;
  }

  private async getText(url: string, init?: { method?: string; body?: string; referer?: string }): Promise<string> {
    const html = await (await this.get(url, init)).text();
    if (isSebiBlockPage(html)) throw new SebiBlocked();
    return html;
  }

  /** Page `n` (1-based) of a filing list. Page 1 is SEBI's own page; later pages come from its ajax endpoint. */
  private async listPage(kind: 'drhp' | 'rhp', n: number): Promise<string> {
    const { smid, smText } = LISTS[kind];
    if (n === 1) return this.getText(LIST_URL(smid));
    const body = new URLSearchParams({
      nextValue: '1', next: 'n', search: '', fromDate: '', toDate: '', fromYear: '', toYear: '', deptId: '-1',
      sid: '3', ssid: '15', smid: String(smid), ssidhidden: '15', intmid: '-1', sText: 'Filings', ssText: 'Public Issues',
      smText, doDirect: String(n - 1),
    }).toString();
    return this.getText(AJAX_URL, { method: 'POST', body, referer: LIST_URL(smid) });
  }

  /* ── lists ───────────────────────────────────────────────────────────── */

  /** Read the DRHP and RHP lists: page 1, or back `days` days for the history load. Then fill missing PDF links. */
  private async runLists(days: number) {
    const runKind = days ? 'backfill' : null;
    const backfillRun = runKind ? await this.startRun('backfill') : null;
    let failed: string | null = null;
    try {
      for (const kind of ['drhp', 'rhp'] as const) {
        const run = backfillRun ?? await this.startRun(`${kind}-list`);
        const counts = { rows: 0, added: 0, changed: 0 };
        try {
          const cutoff = days ? new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10) : null;
          const keys = await this.allKeys();
          for (let page = 1; page <= 200; page++) {
            const html = await this.listPage(kind, page);
            const rows = parseSebiList(html, kind);
            if (page === 1 && !rows.length) throw new Error(`The ${kind.toUpperCase()} list page had no rows — SEBI may have changed the page.`);
            // Oldest first, so a refiling after a withdrawal is applied in order.
            for (const f of [...rows].reverse()) {
              if (cutoff && f.filedOn < cutoff) continue;
              const r = await this.saveFiling(f, kind, keys);
              counts.rows++;
              if (r === 'added') counts.added++;
              if (r === 'changed') counts.changed++;
            }
            if (!cutoff || !rows.length || rows[rows.length - 1].filedOn < cutoff) break;
            const total = page === 1 ? sebiListTotal(html) : null;
            if (total != null && page * 25 >= total) break;
          }
          if (!backfillRun) await this.finishRun(run.id, { ok: true, ...counts });
          else Object.assign(run, { _rows: (run._rows ?? 0) + counts.rows, _added: (run._added ?? 0) + counts.added, _changed: (run._changed ?? 0) + counts.changed });
        } catch (e: any) {
          failed = e.message;
          if (!backfillRun) await this.finishRun(run.id, { ok: false, ...counts, error: e.message });
          if (e instanceof SebiBlocked) break;
        }
      }
      if (!failed) await this.fillDetails();
      await this.linkCatalogue();
    } catch (e: any) {
      failed = failed ?? e.message;
    }
    if (backfillRun) {
      await this.finishRun(backfillRun.id, { ok: !failed, rows: backfillRun._rows ?? 0, added: backfillRun._added ?? 0, changed: backfillRun._changed ?? 0, error: failed });
    }
    await this.report(failed);
  }

  /** The keys already held on one board — the "close to an existing name?" check never crosses boards. */
  private async allKeys(board: Board = 'mainboard'): Promise<Set<string>> {
    const rows = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({ where: { board }, select: { companyKey: true } }));
    return new Set(rows.map((r: any) => r.companyKey));
  }

  /** One filing → the record (created or updated), its document and any status event. */
  private async saveFiling(f: SebiFiling, listKind: 'drhp' | 'rhp', keys: Set<string>): Promise<'added' | 'changed' | 'same'> {
    const key = companyKey(f.company);
    if (!key) return 'same';
    return tenantContext.runUnscoped(async () => {
      const db = this.db();
      const existing = await db.ipoPipeline.findUnique({ where: byKey('mainboard', key) });
      const known = await db.ipoPipelineDocument.findUnique({ where: { pageUrl: f.pageUrl }, select: { id: true } });
      if (existing && known) return 'same';
      const { next, event } = applyFiling(existing, f, listKind);
      const result = await this.saveRecord(existing, key, next, event, keys);
      if (!known) {
        await db.ipoPipelineDocument.create({
          data: { pipelineId: result.id, kind: f.kind, title: f.title, filedOn: f.filedOn, pageUrl: f.pageUrl, abridgedUrl: f.abridgedUrl },
        }).catch(() => { /* a filing saved by a concurrent run */ });
      }
      return existing ? (result.changed || !known ? 'changed' : 'same') : 'added';
    });
  }

  /** Write a record and its event. A new name close to an existing one goes to the review queue. */
  private async saveRecord(existing: any, key: string, next: PipelineFields, event: PipelineEventInput | null, keys: Set<string>, board: Board = 'mainboard', extra: Record<string, unknown> = {}) {
    const db = this.db();
    const data: any = {};
    for (const f of FIELDS) if (!existing || existing[f] !== next[f]) data[f] = next[f];
    for (const [k, v] of Object.entries(extra)) if (!existing || existing[k] !== v) data[k] = v;
    let id: string;
    if (!existing) {
      const near = nearKeys(key, keys);
      const created = await db.ipoPipeline.create({
        data: { ...data, companyKey: key, board, reviewReason: near.length ? `Name is close to an existing company (${near.join(', ')}) — same company?` : null },
      });
      keys.add(key);
      id = created.id;
    } else {
      id = existing.id;
      if (Object.keys(data).length) await db.ipoPipeline.update({ where: { id }, data });
    }
    if (event) {
      await db.ipoPipelineEvent.create({
        data: { pipelineId: id, status: event.status, on: event.on, source: event.source, reportAsOn: event.reportAsOn ?? null, detail: (event.detail ?? null) as any },
      });
    }
    return { id, changed: Object.keys(data).length > 0 };
  }

  /** Filings still missing their PDF link: open their SEBI page and read it. A few per run, politely. */
  private async fillDetails() {
    const docs = await tenantContext.runUnscoped(() => this.db().ipoPipelineDocument.findMany({
      where: { pdfUrl: null, kind: { in: ['drhp', 'udrhp', 'rhp'] } },
      orderBy: { filedOn: 'desc' },
      take: DETAILS_PER_RUN,
      select: { id: true, pageUrl: true, abridgedUrl: true },
    }));
    for (const d of docs) {
      const html = await this.getText(d.pageUrl);
      const { pdfUrl, abridgedUrl } = parseSebiDetail(html);
      // '' marks "looked, none found", so a page without a PDF is not re-read every run.
      await tenantContext.runUnscoped(() => this.db().ipoPipelineDocument.update({
        where: { id: d.id },
        data: { pdfUrl: pdfUrl ?? '', abridgedUrl: d.abridgedUrl ?? abridgedUrl },
      }));
    }
  }

  /* ── DRHP cover pages (2026-12-09) ───────────────────────────────────── */

  /**
   * Read the newest offer document of a few recent companies not yet in the
   * catalogue (size, BRLMs, website → logo). Skipped silently while Claude AI
   * is not set up; a run that found nothing to read leaves no log row.
   */
  private async runDetails() {
    if (!(await this.details.ai())) return;
    const ids = await this.details.candidates(DRHP_READS_PER_RUN);
    if (!ids.length) return;
    const run = await this.startRun('details');
    let ok = 0;
    const problems: string[] = [];
    let error: string | null = null;
    for (const id of ids) {
      try { await this.details.readOne(id, (url, referer) => this.get(url, { referer })); ok++; }
      catch (e: any) {
        if (e instanceof StopBatch) { error = e.message; break; }
        problems.push(String(e?.message ?? e).slice(0, 200));
      }
    }
    await this.finishRun(run.id, { ok: !error, rows: ids.length, added: ok, problems: problems.length ? problems : undefined, error });
  }

  /** POST /admin/ipo-pipeline/read — read this company's newest offer document now. */
  async readDetailsNow(actorId: string, id: string) {
    try {
      await this.details.readOne(String(id ?? ''), (url, referer) => this.get(url, { referer }));
    } catch (e: any) {
      throw new BadRequestException(`Could not read the document: ${String(e?.message ?? e)}`);
    }
    await this.prisma.auditLog.create({ data: { action: 'ipo-pipeline.read', actorId, targetType: 'ipo-pipeline', targetId: String(id) } }).catch(() => { /* best-effort */ });
    return this.adminDetail(String(id));
  }

  /**
   * POST /admin/ipo-pipeline/logo — upload (a file already stored by /admin/upload),
   * remove (and stop the automatic search), or search the website again.
   */
  async setLogo(actorId: string, dto: { id: string; action: 'upload' | 'remove' | 'auto'; logoUrl?: string }) {
    const r: any = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findUnique({ where: { id: String(dto.id ?? '') } }));
    if (!r) throw new NotFoundException('No such pipeline record.');
    if (dto.action === 'upload') {
      const url = String(dto.logoUrl ?? '');
      if (!/^https?:\/\/[^/]+\/api\/uploads\/[a-f0-9-]{8,}\.(png|jpe?g|webp|svg|ico)$/i.test(url)) throw new BadRequestException('Upload the image first; the logo must be one of our uploaded files.');
      await tenantContext.runUnscoped(() => this.db().ipoPipeline.update({ where: { id: r.id }, data: { logoUrl: url, logoSource: 'upload' } }));
    } else if (dto.action === 'remove') {
      await tenantContext.runUnscoped(() => this.db().ipoPipeline.update({ where: { id: r.id }, data: { logoUrl: null, logoSource: 'removed' } }));
    } else if (dto.action === 'auto') {
      const website = (r.details as any)?.website;
      if (!website) throw new BadRequestException('No website is known for this company — read its DRHP first, or upload a logo.');
      const url = await this.details.autoLogo(r.id, website).catch(() => null);
      if (!url) throw new BadRequestException(`No usable logo was found on ${website} (it needs a square image of at least 96 px). Upload one instead.`);
    } else {
      throw new BadRequestException('action must be upload, remove or auto.');
    }
    await this.prisma.auditLog.create({
      data: { action: 'ipo-pipeline.logo', actorId, targetType: 'ipo-pipeline', targetId: r.id, targetLabel: r.company, detail: { action: dto.action } as any },
    }).catch(() => { /* best-effort */ });
    return this.adminDetail(r.id);
  }

  /* ── the weekly status report ───────────────────────────────────────── */

  private async runStatus() {
    const run = await this.startRun('status');
    let failed: string | null = null;
    try {
      const listing = await this.getText(STATUS_LIST_URL);
      const m = /href=['"]([^'"]*processing-status-issues[^'"]*)['"]/i.exec(listing);
      if (!m) throw new Error('The "Processing Status : Issues" link was not found on SEBI’s page.');
      const detailUrl = m[1].startsWith('http') ? m[1] : `${SEBI}${m[1]}`;
      const detail = await this.getText(detailUrl);
      const pdfUrl = parseSebiDetail(detail).pdfUrl;
      if (!pdfUrl) throw new Error('The status report page had no PDF.');
      const seen = await tenantContext.runUnscoped(() => this.db().ipoPipelineRun.findFirst({ where: { kind: 'status', ok: true, sourceUrl: pdfUrl } }));
      if (seen) {
        await this.finishRun(run.id, { ok: true, sourceUrl: pdfUrl, asOn: seen.asOn, error: null, note: 'unchanged' });
        await this.report(null);
        return;
      }
      const res = await this.get(pdfUrl);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_PDF_BYTES) throw new Error(`The status report is ${buf.length} bytes — larger than expected.`);
      const report = parseSebiStatus(await pdfItems(buf));
      // A report with problems is NOT applied: a misread row would move a
      // company to the wrong status in front of the public.
      if (report.problems.length) {
        await this.finishRun(run.id, { ok: false, sourceUrl: pdfUrl, asOn: report.asOn, problems: report.problems, error: `The report could not be read cleanly (${report.problems.length} problem(s)).` });
        await this.report(`SEBI's status report as on ${report.asOn ?? '?'} could not be read cleanly: ${report.problems.slice(0, 3).join(' ')}`);
        return;
      }
      const keys = await this.allKeys();
      let added = 0, changed = 0;
      const approved: string[] = [];
      for (const row of report.rows) {
        const key = companyKey(row.company);
        await tenantContext.runUnscoped(async () => {
          const existing = await this.db().ipoPipeline.findUnique({ where: byKey('mainboard', key) });
          const { next, event } = applyStatusRow(existing, row, report.asOn);
          const r = await this.saveRecord(existing, key, next, event, keys);
          if (event?.status === 'approved') approved.push(r.id);
          if (!existing) added++; else if (r.changed) changed++;
        });
      }
      await this.finishRun(run.id, { ok: true, rows: report.rows.length, added, changed, sourceUrl: pdfUrl, asOn: report.asOn });
      await this.linkCatalogue();
      await this.announceApprovals(approved);
    } catch (e: any) {
      failed = e.message;
      await this.finishRun(run.id, { ok: false, error: e.message });
    }
    await this.report(failed);
  }

  /* ── SEBI's yearly outcome files ─────────────────────────────────────── */

  /**
   * Read SEBI's yearly outcome files (Processing Status → Archives) that have
   * not been read yet — each one is a run row with its `sourceUrl`, so a file
   * is read once. Only the last two financial years: the pipeline holds two
   * years of filings. HISTORY: it fills gaps (approval dates, lead managers)
   * through `applyYearlyRow`, creates no companies and sends no email.
   */
  private async runYearly() {
    const run = await this.startRun('yearly');
    let failed: string | null = null;
    let rowsRead = 0, changed = 0, unmatched = 0;
    const read: string[] = [];
    try {
      const listing = await this.getText(STATUS_LIST_URL);
      const am = /href=['"]([^'"]*processing-status\/[^'"]*archives_[^'"]*)['"]/i.exec(listing);
      if (!am) throw new Error('The processing-status archive link was not found on SEBI’s page.');
      const archiveUrl = am[1].startsWith('http') ? am[1] : `${SEBI}${am[1]}`;
      const archive = await this.getText(archiveUrl, { referer: STATUS_LIST_URL });
      // Two financial years back: the pipeline holds two years of filings, and
      // SEBI's FY 2023-24 file uses an older layout this parser does not read.
      const minYear = Number(istToday().slice(0, 4)) - 2;
      const files = [...archive.matchAll(/href=['"]([^'"]+\.pdf)['"]/gi)]
        .map((m) => m[1].replace(/ /g, '%20'))
        .map((u) => ({ url: u.startsWith('http') ? u : `${SEBI}${u}`, fy: /April(?:%20|\s)*(\d{4})(?:%20|\s)*-(?:%20|\s)*March(?:%20|\s)*(\d{4})/i.exec(decodeURIComponent(u).replace(/\s+/g, ' ')) }))
        .filter((f) => f.fy && Number(f.fy[1]) >= minYear);
      if (!files.length) throw new Error('No yearly outcome file was found on SEBI’s archive page.');
      const keys = await this.allKeys();
      for (const f of files) {
        const seen = await tenantContext.runUnscoped(() => this.db().ipoPipelineRun.findFirst({ where: { kind: 'yearly-file', ok: true, sourceUrl: f.url } }));
        if (seen) continue;
        const fileRun = await this.startRun('yearly-file');
        const res = await this.get(f.url, { referer: archiveUrl });
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > MAX_PDF_BYTES) throw new Error(`A yearly file is ${buf.length} bytes — larger than expected.`);
        const parsed = parseSebiYearly(await pdfItems(buf));
        if (parsed.problems.length) {
          // Not applied: a misread row would put a wrong approval date in public.
          await this.finishRun(fileRun.id, { ok: false, sourceUrl: f.url, problems: parsed.problems, error: `Could not be read cleanly (${parsed.problems.length} problem(s)).` });
          throw new Error(`SEBI's yearly file April ${f.fy![1]} – March ${f.fy![2]} could not be read cleanly: ${parsed.problems.slice(0, 3).join(' ')}`);
        }
        let fileChanged = 0, fileUnmatched = 0;
        for (const row of parsed.rows) {
          const key = companyKey(row.company);
          await tenantContext.runUnscoped(async () => {
            const existing = await this.db().ipoPipeline.findUnique({ where: byKey('mainboard', key) });
            // Companies outside our window are not created: this file is history.
            if (!existing) { fileUnmatched++; return; }
            const { next, event } = applyYearlyRow(existing, row);
            const r = await this.saveRecord(existing, key, next, event, keys);
            if (r.changed) fileChanged++;
          });
        }
        rowsRead += parsed.rows.length; changed += fileChanged; unmatched += fileUnmatched;
        await this.finishRun(fileRun.id, { ok: true, rows: parsed.rows.length, changed: fileChanged, sourceUrl: f.url, asOn: `${f.fy![1]}-${f.fy![2]}`, note: `${fileUnmatched} companies not in the pipeline` });
        read.push(`${f.fy![1]}-${f.fy![2]}`);
      }
      await this.finishRun(run.id, { ok: true, rows: rowsRead, changed, note: read.length ? `read ${read.join(', ')}; ${unmatched} outside the pipeline` : 'no new yearly file' });
    } catch (e: any) {
      failed = e.message;
      await this.finishRun(run.id, { ok: false, rows: rowsRead, changed, error: e.message });
    }
    await this.report(failed);
  }

  /* ── NSE Emerge: SME drafts ──────────────────────────────────────────── */

  /** Open NSE's page for its cookies, then read the SME offer-documents JSON. */
  private async nseSmeRows(): Promise<NseOfferDocRow[]> {
    const page = await this.get(NSE_PAGE, { referer: `${NSE}/` });
    const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    await page.arrayBuffer();
    if (!cookie) throw new Error('NSE’s page set no session cookie — the SME list could not be requested.');
    const to = new Date();
    const from = new Date(Date.now() - SME_DAYS * 86400_000);
    const res = await this.get(NSE_SME_URL(nseRangeDate(from), nseRangeDate(to)), { referer: NSE_PAGE, cookie, json: true });
    const text = await res.text();
    let rows: unknown;
    try { rows = JSON.parse(text); } catch { throw new Error(`NSE did not answer with JSON (${text.slice(0, 80).replace(/\s+/g, ' ')}…).`); }
    if (!Array.isArray(rows)) throw new Error('NSE’s SME list was not a list.');
    // An empty answer for two years of SME filings is a broken feed, not a quiet market.
    if (rows.length < 20) throw new Error(`NSE’s SME list had only ${rows.length} rows for two years — not applied.`);
    return rows as NseOfferDocRow[];
  }

  private async runSme() {
    const run = await this.startRun('sme-list');
    let failed: string | null = null;
    try {
      const rows = await this.nseSmeRows();
      const { companies, problems } = groupNseSme(rows);
      // An unknown status word leaves that company's status alone (null) — the
      // rest are applied, and the run reports the problem.
      const firstLoad = !(await tenantContext.runUnscoped(() => this.db().ipoPipelineRun.findFirst({ where: { kind: 'sme-list', ok: true } })));
      const today = istToday();
      const keys = await this.allKeys('sme');
      let added = 0, changed = 0;
      const approved: string[] = [];
      for (const c of companies) {
        await tenantContext.runUnscoped(async () => {
          const db = this.db();
          const existing = await db.ipoPipeline.findUnique({ where: byKey('sme', c.key) });
          const { next, issueOpenDate, event } = applyNseSme(existing, c, today, firstLoad);
          const r = await this.saveRecord(existing, c.key, next, event, keys, 'sme', { issueOpenDate });
          // The first load is history, not news: no email for approvals already in place.
          if (event?.status === 'approved' && !firstLoad) approved.push(r.id);
          let newDoc = false;
          for (const d of c.docs) {
            const known = await db.ipoPipelineDocument.findUnique({ where: { pageUrl: d.url }, select: { id: true } });
            if (known) continue;
            await db.ipoPipelineDocument.create({
              data: { pipelineId: r.id, kind: d.kind, title: d.title, filedOn: d.filedOn, pageUrl: d.url, pdfUrl: d.url },
            }).catch(() => { /* saved by a concurrent run */ });
            newDoc = true;
          }
          if (!existing) added++; else if (r.changed || newDoc) changed++;
        });
      }
      await this.finishRun(run.id, { ok: true, rows: rows.length, added, changed, problems: problems.length ? problems : undefined });
      await this.linkCatalogue();
      await this.announceApprovals(approved);
    } catch (e: any) {
      failed = e.message;
      await this.finishRun(run.id, { ok: false, error: e.message });
    }
    await this.report(failed, 'nse');
  }

  /**
   * Link pipeline companies to their catalogue IPO when the name matches
   * EXACTLY ONE IPO (on companyKey). Measured 2026-12-07: 183 of 222 'RHP filed'
   * companies were already in the catalogue — without this they read as
   * upcoming on the public page. Two names matched two IPOs each and are left
   * for the operator: a guess here would point a company at the wrong issue.
   * Never overwrites a link the operator set.
   */
  async linkCatalogue(): Promise<number> {
    const [ipos, recs] = await Promise.all([
      tenantContext.runUnscoped(() => this.prisma.ipo.findMany({ where: { hidden: false }, select: { id: true, name: true, type: true } })),
      tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({ where: { ipoId: null }, select: { id: true, companyKey: true, board: true } })),
    ]);
    // Matched within the board: an SME draft never links to a mainboard IPO of the same name.
    const index = new Map<string, string[]>();
    for (const i of ipos) { const k = `${i.type}|${companyKey(i.name)}`; index.set(k, [...(index.get(k) ?? []), i.id]); }
    let n = 0;
    for (const r of recs as any[]) {
      const m = index.get(`${r.board}|${r.companyKey}`);
      if (m?.length !== 1) continue;
      await tenantContext.runUnscoped(() => this.db().ipoPipeline.update({ where: { id: r.id }, data: { ipoId: m[0] } }));
      n++;
    }
    return n;
  }

  /**
   * POST /admin/ipo-pipeline/attach-all — the single attach, for every linked
   * company at once (operator's click, 2026-12-08). Same rule as one at a time:
   * only what `attachPlan` calls `new` is written, so nothing an IPO already
   * holds is replaced. `dryRun` returns the counts without writing — the screen
   * shows them before the operator confirms.
   */
  async attachAll(actorId: string, dryRun: boolean) {
    const recs: any[] = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({
      where: { ipoId: { not: null }, hidden: false },
      include: { documents: true },
    }));
    const docs = await tenantContext.runUnscoped(() => this.prisma.ipoDocument.findMany({
      where: { ipoId: { in: recs.map((r) => r.ipoId) } }, select: { ipoId: true, type: true, url: true },
    }));
    const held = new Map<string, { type: string; url: string }[]>();
    for (const d of docs) held.set(d.ipoId, [...(held.get(d.ipoId) ?? []), d]);
    // Two pipeline records can point at one IPO (a mainboard and an SME filing,
    // or a manual link): plan each IPO once, from the records in order, adding
    // what the first one attaches to what the next one sees.
    const rows: { ipoId: string; type: string; url: string }[] = [];
    const byType: Record<string, number> = {};
    const ipos = new Set<string>();
    for (const r of recs) {
      const have = held.get(r.ipoId) ?? [];
      const plan = attachPlan(r.documents, have).filter((p) => p.state === 'new');
      for (const p of plan) {
        rows.push({ ipoId: r.ipoId, type: p.type, url: p.url });
        have.push({ type: p.type, url: p.url });
        byType[p.type] = (byType[p.type] ?? 0) + 1;
        ipos.add(r.ipoId);
      }
      held.set(r.ipoId, have);
    }
    const summary = { ipos: ipos.size, documents: rows.length, byType };
    if (dryRun || !rows.length) return { ...summary, dryRun: true };
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      await tenantContext.runUnscoped(() => this.prisma.ipoDocument.createMany({ data: chunk }));
    }
    await this.prisma.auditLog.create({
      data: { action: 'ipo-pipeline.attach-all', actorId, targetType: 'ipo-pipeline', targetId: 'all', targetLabel: `${summary.ipos} IPOs`, detail: summary as any },
    }).catch(() => { /* best-effort */ });
    return { ...summary, dryRun: false };
  }

  /**
   * One email per fetch that recorded new approvals (2026-12-08), to the
   * operator-alert recipients. Sent AFTER catalogue linking, so the email can
   * say whether the IPO is already entered. A mail failure never fails the run.
   */
  private async announceApprovals(ids: string[]) {
    if (!ids.length) return;
    try {
      const recs: any[] = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({
        where: { id: { in: ids }, hidden: false },
        include: { documents: { where: { kind: { in: ['drhp', 'udrhp'] } }, orderBy: { filedOn: 'desc' }, take: 1 } },
      }));
      const symbols = await this.ipoSymbols(recs.map((r) => r.ipoId).filter(Boolean));
      const mail = approvalEmail(recs.map((r) => ({
        company: r.company, board: r.board, approvedOn: r.approvedOn,
        ipoSymbol: r.ipoId ? symbols.get(r.ipoId) ?? null : null,
        docUrl: r.documents[0] ? (r.documents[0].pdfUrl || r.documents[0].pageUrl) : null,
      })));
      if (mail) await this.alerts.notify('pipeline-approval', mail.subject, mail.text, mail.html);
    } catch (e: any) {
      this.log.warn(`approval email: ${e.message}`);
    }
  }

  /* ── runs and alerts ─────────────────────────────────────────────────── */

  private async startRun(kind: string): Promise<any> {
    return tenantContext.runUnscoped(() => this.db().ipoPipelineRun.create({ data: { kind } }));
  }

  private async finishRun(id: string, r: { ok: boolean; rows?: number; added?: number; changed?: number; sourceUrl?: string; asOn?: string | null; problems?: string[]; error?: string | null; note?: string }) {
    await tenantContext.runUnscoped(() => this.db().ipoPipelineRun.update({
      where: { id },
      data: {
        ok: r.ok, finishedAt: new Date(), rows: r.rows ?? 0, added: r.added ?? 0, changed: r.changed ?? 0,
        sourceUrl: r.sourceUrl ?? null, asOn: r.asOn ?? null, problems: (r.problems ?? (r.note ? [r.note] : null)) as any,
        error: r.error ? String(r.error).slice(0, 500) : null,
      },
    }));
  }

  /** A failed run opens one operator alert per source; the next good run of that source resolves it. */
  private async report(failed: string | null, source: 'sebi' | 'nse' = 'sebi') {
    const key = source === 'nse' ? SME_ALERT_KEY : ALERT_KEY;
    const who = source === 'nse' ? 'NSE SME' : 'SEBI';
    try {
      if (failed) {
        await this.alerts.open({ key, kind: 'pipeline-fetch', severity: 'warning', title: `${who} IPO pipeline fetch failed`, detail: failed.slice(0, 500) });
      } else {
        await this.alerts.resolve(key, `The next ${who} fetch succeeded.`);
      }
    } catch (e: any) {
      this.log.warn(`alert: ${e.message}`);
    }
  }

  /* ── reads ───────────────────────────────────────────────────────────── */

  /** The latest status report date we have read. */
  private async latestAsOn(): Promise<string | null> {
    const r = await this.lastOk('status');
    return r?.asOn ?? null;
  }

  private async lastOk(kind: string) {
    return tenantContext.runUnscoped(() => this.db().ipoPipelineRun.findFirst({ where: { kind, ok: true }, orderBy: { startedAt: 'desc' } }));
  }

  /**
   * Offer documents (DRHP / updated DRHP / RHP) filed since DRHP_EMAIL_FROM that
   * have not been emailed yet, with the company record and the document itself.
   * A company counts once, by its newest document.
   */
  private async drhpsToEmail(): Promise<{ rec: any; doc: any }[]> {
    const rows: any[] = await this.prisma.$queryRaw`
      SELECT p.id, d.id AS "docId" FROM "IpoPipeline" p
      JOIN LATERAL (
        SELECT d.* FROM "IpoPipelineDocument" d
        WHERE d."pipelineId" = p.id AND d.kind IN ('drhp','udrhp','rhp')
        ORDER BY d."filedOn" DESC, (d.kind = 'rhp') DESC LIMIT 1
      ) d ON true
      WHERE p.hidden = false AND p.status NOT IN ('withdrawn','returned')
        AND d."filedOn" >= ${DRHP_EMAIL_FROM}
        AND p."drhpEmailedUrl" IS DISTINCT FROM d."pageUrl"
      LIMIT 50`;
    if (!rows.length) return [];
    const [recs, docs]: any[] = await tenantContext.runUnscoped(() => Promise.all([
      this.db().ipoPipeline.findMany({ where: { id: { in: rows.map((r) => r.id) } } }),
      this.db().ipoPipelineDocument.findMany({ where: { id: { in: rows.map((r) => r.docId) } } }),
    ]));
    return rows.map((r) => ({ rec: recs.find((x: any) => x.id === r.id), doc: docs.find((x: any) => x.id === r.docId) })).filter((x) => x.rec && x.doc);
  }

  private async drhpItems(list: { rec: any; doc: any }[]): Promise<DrhpItem[]> {
    const symbols = await this.ipoSymbols(list.map((x) => x.rec.ipoId).filter(Boolean));
    return list.map(({ rec, doc }) => {
      const d = rec.details as any;
      // details read from this draft or a newer document (e.g. its RHP) describe it
      const fresh = d && rec.detailsReadAt && String(d.doc?.filedOn ?? '') >= String(doc.filedOn);
      return {
        company: rec.company, board: rec.board, filedOn: doc.filedOn, kind: doc.kind,
        docUrl: doc.pdfUrl || doc.pageUrl,
        ipoSymbol: rec.ipoId ? symbols.get(rec.ipoId) ?? null : null,
        logoUrl: rec.logoSource === 'removed' ? null : rec.logoUrl ?? null,
        details: fresh ? d : null,
        readError: fresh ? null : rec.detailsError ?? null,
      };
    });
  }

  /**
   * The "New DRHPs filed" email (operator, 2026-12-11): after each details run,
   * one email for every new draft whose cover pages have been read — or that has
   * waited 24 hours unread, or belongs to a company already in the catalogue
   * (the reader skips those). Each draft is emailed once. When this alert's
   * email is switched off the drafts are marked as handled anyway, so turning it
   * on later does not send a backlog.
   */
  private async announceDrhps() {
    const pending = await this.drhpsToEmail();
    if (!pending.length) return;
    const now = Date.now();
    const ready = pending.filter(({ rec, doc }) => {
      const read = rec.details && rec.detailsReadAt && String((rec.details as any).doc?.filedOn ?? '') >= String(doc.filedOn);
      // a draft of a catalogue company is not read, so it goes at once; an RHP is read for every company, so it waits for that
      return read || (rec.ipoId && doc.kind !== 'rhp') || now - new Date(doc.createdAt).getTime() >= DRHP_EMAIL_WAIT_MS;
    });
    if (!ready.length) return;
    let handled = !(await this.alerts.emailOn('pipeline-drhp'));
    if (!handled) {
      const mail = drhpEmail(await this.drhpItems(ready));
      handled = !mail || await this.alerts.notify('pipeline-drhp', mail.subject, mail.text, mail.html);
    }
    if (!handled) return; // the email did not go: try again on the next pass
    for (const { rec, doc } of ready) {
      await tenantContext.runUnscoped(() => this.db().ipoPipeline.update({ where: { id: rec.id }, data: { drhpEmailedUrl: doc.pageUrl, drhpEmailedAt: new Date() } }));
    }
  }

  /** The "Send test" sample: the most recently read draft, as the real email would show it. Marks nothing. */
  private async drhpSample() {
    const rec: any = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findFirst({
      where: { hidden: false, detailsReadAt: { not: null }, documents: { some: { kind: { in: ['drhp', 'udrhp', 'rhp'] } } } },
      orderBy: { detailsReadAt: 'desc' },
      include: { documents: { where: { kind: { in: ['drhp', 'udrhp', 'rhp'] } }, orderBy: { filedOn: 'desc' }, take: 1 } },
    }));
    if (!rec?.documents?.[0]) return null;
    const items = await this.drhpItems([{ rec, doc: rec.documents[0] }]);
    return drhpEmail(items.map((i) => ({ ...i, details: i.details ?? (rec.details as any) ?? null })));
  }

  private async ipoSymbols(ids: string[]): Promise<Map<string, string>> {
    return new Map([...(await this.ipoInfo(ids))].map(([id, i]) => [id, i.symbol]));
  }

  private async ipoInfo(ids: string[]): Promise<Map<string, { symbol: string; openDate: string | null; logoUrl: string | null }>> {
    if (!ids.length) return new Map();
    const ipos = await tenantContext.runUnscoped(() => this.prisma.ipo.findMany({ where: { id: { in: ids } }, select: { id: true, symbol: true, openDate: true, logoUrl: true } }));
    return new Map(ipos.map((i) => [i.id, { symbol: i.symbol, openDate: i.openDate ? i.openDate.toISOString().slice(0, 10) : null, logoUrl: i.logoUrl ?? null }]));
  }

  /** GET /ipo-pipeline — the public list: not hidden, with SEBI's links. */
  async publicList() {
    const rows: any[] = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({
      where: { hidden: false },
      orderBy: [{ updatedAt: 'desc' }],
      include: { documents: { where: { kind: { in: PUBLIC_DOC_KINDS } }, orderBy: { filedOn: 'desc' } } },
    }));
    const info = await this.ipoInfo(rows.map((r) => r.ipoId).filter(Boolean));
    const asOn = await this.latestAsOn();
    const counts: Record<string, number> = {};
    for (const s of PIPELINE_STATUSES) counts[s] = 0;
    for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return {
      asOn,
      counts,
      rows: rows.map((r) => ({
        id: r.id, company: r.company, board: r.board, status: r.status, statusOn: r.statusOn,
        leadManager: r.leadManager, issueType: r.issueType, preFiling: r.preFiling,
        drhpFiledOn: r.drhpFiledOn, approvedOn: r.approvedOn, rhpFiledOn: r.rhpFiledOn,
        withdrawnOn: r.withdrawnOn, returnedOn: r.returnedOn,
        inLatestReport: !!asOn && r.statusAsOn === asOn,
        ipoSymbol: r.ipoId ? info.get(r.ipoId)?.symbol ?? null : null,
        // the catalogue IPO's open date, else the exchange's (NSE SME): the page
        // moves an issue that has opened to its own group
        ipoOpenDate: (r.ipoId ? info.get(r.ipoId)?.openDate : null) ?? r.issueOpenDate ?? null,
        documents: r.documents.map((d: any) => ({ kind: d.kind, filedOn: d.filedOn, title: d.title, url: d.pdfUrl || d.pageUrl, pageUrl: d.pageUrl, abridgedUrl: d.abridgedUrl })),
        // 2026-12-09: the company's own logo (uploaded or found), else its catalogue IPO's;
        // size and BRLMs as its DRHP states them. Only what is set is sent, to keep the list small.
        ...publicExtras(r, r.ipoId ? info.get(r.ipoId)?.logoUrl ?? null : null),
      })),
    };
  }

  /**
   * GET /ipo-pipeline/summary — the home card: counts and the latest approvals,
   * without the whole list (which runs to well over a thousand companies).
   */
  async publicSummary() {
    const [recs, recent, asOn] = await Promise.all([
      tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({ where: { hidden: false }, select: { status: true, ipoId: true, issueOpenDate: true } })),
      // Undated approvals (NSE gives no date; an SME approval held before our
      // first load) cannot be "latest" — DESC would sort their nulls first.
      tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({
        where: { hidden: false, status: 'approved', approvedOn: { not: null } }, orderBy: { approvedOn: 'desc' }, take: 3,
        select: { company: true, approvedOn: true, board: true },
      })),
      this.latestAsOn(),
    ]);
    // An issue that has already OPENED is counted as 'opened', never as still
    // DRHP- or RHP-filed — the same rule the public page groups by.
    const info = await this.ipoInfo((recs as any[]).map((r) => r.ipoId).filter(Boolean));
    const today = istToday();
    const counts: Record<string, number> = { opened: 0 };
    for (const s of PIPELINE_STATUSES) counts[s] = 0;
    for (const r of recs as any[]) {
      const open = (r.ipoId ? info.get(r.ipoId)?.openDate : null) ?? r.issueOpenDate;
      if (open && open <= today) counts.opened++;
      else counts[r.status] = (counts[r.status] ?? 0) + 1;
    }
    return { asOn, counts, recentApprovals: recent };
  }

  /** GET /admin/ipo-pipeline — everything, with the review queue and fetch health. */
  /**
   * GET /admin/ipo-pipeline — one PAGE of companies (operator ask, 2026-12-08:
   * year-wise, current year by default, paged), the year list, status counts
   * for the chosen year and board, the review count and the fetch log.
   *
   * The year is a company's LATEST ACTIVITY (DRHP, approval, RHP, an outcome,
   * a status update), so a company that filed last year and filed its RHP this
   * month is under this year. Filtered after one light read: the table holds
   * well under a few thousand rows, and the page's documents are loaded only
   * for the rows on it.
   */
  /**
   * The fetch log, paged (2026-12-11). `day` is an India date (YYYY-MM-DD), 'today'
   * (the default), 'yesterday', '7d' or '30d'; `kind` one of RUN_GROUPS; `failed=1`
   * finished runs that failed. The summary counts the window and type, not the
   * failed filter, so it still says how many ran in all.
   */
  async runLog(q: { day?: string; kind?: string; failed?: string; page?: string; per?: string }) {
    const today = istToday();
    const day = String(q.day || 'today');
    let fromDay: string, toDay: string;
    if (day === 'yesterday') { fromDay = addDay(today, -1); toDay = today; }
    else if (day === '7d') { fromDay = addDay(today, -6); toDay = addDay(today, 1); }
    else if (day === '30d') { fromDay = addDay(today, -29); toDay = addDay(today, 1); }
    else if (/^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`))) { fromDay = day; toDay = addDay(day, 1); }
    else { fromDay = today; toDay = addDay(today, 1); }
    const base: Prisma.IpoPipelineRunWhereInput = { startedAt: { gte: istMidnight(fromDay), lt: istMidnight(toDay) } };
    const group = q.kind ? RUN_GROUPS[String(q.kind)] : undefined;
    if (group) base.kind = { in: group };
    const where: Prisma.IpoPipelineRunWhereInput = q.failed === '1' ? { ...base, ok: false, finishedAt: { not: null } } : base;
    const per = [10, 25, 50, 100].includes(Number(q.per)) ? Number(q.per) : 25;
    const db = this.db();
    const [total, agg, failed, running] = await tenantContext.runUnscoped(() => Promise.all([
      db.ipoPipelineRun.count({ where }),
      db.ipoPipelineRun.aggregate({ where: base, _count: { _all: true }, _sum: { added: true, changed: true } }),
      db.ipoPipelineRun.count({ where: { ...base, ok: false, finishedAt: { not: null } } }),
      db.ipoPipelineRun.count({ where: { ...base, finishedAt: null } }),
    ]));
    const pages = Math.max(1, Math.ceil(total / per));
    const page = Math.min(Math.max(1, Number(q.page) || 1), pages);
    const rows = await tenantContext.runUnscoped(() => db.ipoPipelineRun.findMany({ where, orderBy: { startedAt: 'desc' }, skip: (page - 1) * per, take: per }));
    return {
      from: fromDay, to: addDay(toDay, -1), today,
      summary: { runs: agg._count._all, failed, running, added: agg._sum.added ?? 0, changed: agg._sum.changed ?? 0 },
      total, page, pages, per, rows,
    };
  }

  async adminList(q: { status?: string; q?: string; review?: string; hidden?: string; board?: string; year?: string; page?: string; per?: string }) {
    const PER = [10, 25, 50, 100].includes(Number(q.per)) ? Number(q.per) : 50;
    const where: any = {};
    if (q.board === 'mainboard' || q.board === 'sme') where.board = q.board;
    if (q.review === '1') where.reviewReason = { not: null };
    if (q.hidden === '1') where.hidden = true;
    if (q.q) where.company = { contains: String(q.q).trim(), mode: 'insensitive' };
    const light: any[] = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({
      where, orderBy: [{ updatedAt: 'desc' }],
      select: { id: true, company: true, status: true, drhpFiledOn: true, approvedOn: true, rhpFiledOn: true, withdrawnOn: true, returnedOn: true, statusOn: true, lastCommunicationOn: true, receivedOn: true, ipoId: true, issueOpenDate: true },
    }));
    /* An issue that has OPENED (2026-12-09: Gujarat Victory Forgings read "RHP
       filed" here two days after it opened) is shown, counted and filtered as
       'opened' — the public page has always done this; the admin list did not.
       The stored SEBI status is left as it is. */
    const today = istToday();
    const linkedInfo = await this.ipoInfo([...new Set(light.map((r) => r.ipoId).filter(Boolean))] as string[]);
    for (const r of light) {
      r.ipoOpenDate = (r.ipoId ? linkedInfo.get(r.ipoId)?.openDate : null) ?? r.issueOpenDate ?? null;
      r.opened = !!(r.ipoOpenDate && r.ipoOpenDate <= today);
    }
    const lastActivity = (r: any): string => [r.drhpFiledOn, r.approvedOn, r.rhpFiledOn, r.withdrawnOn, r.returnedOn, r.statusOn, r.lastCommunicationOn, r.receivedOn]
      .filter(Boolean).sort().pop() ?? '';
    const yearOf = (r: any) => lastActivity(r).slice(0, 4) || 'none';
    /* Newest activity first, by the regulator's dates — NOT `updatedAt`, which a
       bulk run (the yearly import touched 266 records at once) reshuffles into
       an order that says nothing about the companies. */
    light.sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)) || String(a.company).localeCompare(String(b.company)));
    const years: Record<string, number> = {};
    for (const r of light) years[yearOf(r)] = (years[yearOf(r)] ?? 0) + 1;
    const year = q.year === 'all' ? 'all' : /^\d{4}$|^none$/.test(String(q.year ?? '')) ? String(q.year) : istToday().slice(0, 4);
    const inYear = year === 'all' ? light : light.filter((r) => yearOf(r) === year);
    const counts: Record<string, number> = {};
    for (const r of inYear) { const k = r.opened ? 'opened' : r.status; counts[k] = (counts[k] ?? 0) + 1; }
    const matching = !q.status ? inYear
      : q.status === 'opened' ? inYear.filter((r) => r.opened)
      : inYear.filter((r) => !r.opened && r.status === String(q.status));
    const total = matching.length;
    const pages = Math.max(1, Math.ceil(total / PER));
    const page = Math.min(Math.max(1, Number(q.page) || 1), pages);
    const ids = matching.slice((page - 1) * PER, page * PER).map((r) => r.id);
    const rows: any[] = ids.length ? await tenantContext.runUnscoped(() => this.db().ipoPipeline.findMany({
      where: { id: { in: ids } },
      include: { documents: { orderBy: { filedOn: 'desc' } }, _count: { select: { events: true } } },
    })) : [];
    rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const symbols = await this.ipoSymbols(rows.map((r) => r.ipoId).filter(Boolean));
    const [runs, asOn, review] = await Promise.all([
      // The latest run of each kind, for the "fetch health" chip. A plain "latest 40" let a
      // weekly kind (the yearly files) drop out behind the half-hourly document reading.
      Promise.all(RUN_KINDS.map((kind) => tenantContext.runUnscoped(() => this.db().ipoPipelineRun.findFirst({ where: { kind }, orderBy: { startedAt: 'desc' } }))))
        .then((rs) => rs.filter(Boolean).sort((a: any, b: any) => +b.startedAt - +a.startedAt)),
      this.latestAsOn(),
      tenantContext.runUnscoped(() => this.db().ipoPipeline.count({ where: { reviewReason: { not: null } } })),
    ]);
    return {
      asOn,
      busy: this.busy,
      year,
      years: Object.entries(years).sort((a, b) => b[0].localeCompare(a[0])).map(([y, n]) => ({ year: y, count: n })),
      counts,
      review,
      runs,
      total, page, pages, per: PER,
      rows: rows.map((r) => {
        const l = light.find((x) => x.id === r.id);
        return { ...r, ipoSymbol: r.ipoId ? symbols.get(r.ipoId) ?? null : null, inLatestReport: !!asOn && r.statusAsOn === asOn, ipoOpenDate: l?.ipoOpenDate ?? null, opened: !!l?.opened };
      }),
    };
  }

  /** GET /admin/ipo-pipeline/detail?id= — one record with its documents and history. */
  async adminDetail(id: string) {
    const r: any = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findUnique({
      where: { id: String(id ?? '') },
      include: { documents: { orderBy: { filedOn: 'desc' } }, events: { orderBy: { createdAt: 'asc' } } },
    }));
    if (!r) throw new NotFoundException('No such pipeline record.');
    const symbols = await this.ipoSymbols(r.ipoId ? [r.ipoId] : []);
    const plan = r.ipoId ? attachPlan(r.documents, await this.ipoDocs(r.ipoId)) : [];
    const linkedLogo = r.ipoId ? (await this.ipoInfo([r.ipoId])).get(r.ipoId)?.logoUrl ?? null : null;
    return {
      ...r,
      ipoSymbol: r.ipoId ? symbols.get(r.ipoId) ?? null : null,
      attachPlan: plan,
      linkedLogoUrl: linkedLogo,
      sizeText: pipelineSizeText(r.details as PipelineDetails | null),
      aiReady: !!(await this.details.ai()),
      catalogueDraft: r.ipoId ? null : await this.catalogueDraft(r),
      fillPlan: await this.fillInfo(r),
    };
  }

  /**
   * What "Add to IPO catalogue" would create (2026-12-09): a suggested symbol,
   * the BRLMs and registrar matched to the masters, the size as the DRHP states
   * it, and the documents that would be attached.
   */
  private async catalogueDraft(r: any) {
    const d = (r.details ?? null) as PipelineDetails | null;
    const [leadRows, regRows, symRows] = await tenantContext.runUnscoped(() => Promise.all([
      this.prisma.leadManager.findMany({ select: { name: true } }),
      this.prisma.registrar.findMany({ select: { name: true } }),
      this.prisma.ipo.findMany({ select: { symbol: true } }),
    ]));
    const brlms = d?.brlms?.length ? d.brlms : r.leadManager ? [String(r.leadManager)] : [];
    return {
      symbol: suggestSymbol(r.company, new Set(symRows.map((x: any) => x.symbol))),
      name: r.company,
      board: r.board,
      sizeText: pipelineSizeText(d),
      issueSizeCr: issueSizeCrOf(d),
      exchanges: draftExchanges(d, r.board),
      leads: matchMaster(brlms, leadRows.map((x: any) => x.name)),
      registrar: d?.registrar ? matchMaster([d.registrar], regRows.map((x: any) => x.name))[0] : null,
      documents: attachPlan(r.documents, []).map((p) => ({ type: p.type, url: p.url, filedOn: p.filedOn })),
      logoUrl: r.logoUrl ?? null,
      fromDrhp: !!d,
      // from an RHP, when its cover pages state them (2026-12-11)
      fromKind: d?.doc?.kind ?? null,
      openDate: d?.openDate ?? null,
      closeDate: d?.closeDate ?? null,
      anchorDate: d?.anchorDate ?? null,
      priceBand: d?.priceBand ?? null,
      lotSize: d?.lotSize ?? null,
    };
  }

  /** The linked IPO's current values, in the shape `fillPlan` compares against. */
  private async fillTarget(ipoId: string): Promise<IpoFillTarget | null> {
    const ipo: any = await tenantContext.runUnscoped(() => this.prisma.ipo.findUnique({
      where: { id: ipoId },
      select: { openDate: true, closeDate: true, priceBandMin: true, priceBandMax: true, lotSize: true, registrar: true, extra: true },
    }));
    if (!ipo) return null;
    const x = (ipo.extra ?? {}) as any;
    const n = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
    const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    return {
      openDate: ipo.openDate ? ipo.openDate.toISOString().slice(0, 10) : null,
      closeDate: ipo.closeDate ? ipo.closeDate.toISOString().slice(0, 10) : null,
      anchorDate: s(x.anchorDate),
      priceBandMin: n(ipo.priceBandMin), priceBandMax: n(ipo.priceBandMax),
      lotSize: ipo.lotSize ?? null,
      registrar: s(ipo.registrar),
      leads: Array.isArray(x.leads) ? x.leads.map(String).filter(Boolean) : [],
      faceValue: n(x.faceValue),
      mechanism: s(x.mechanism),
      employeeDiscount: n(x.employeeDiscount),
      website: s(x.companyWebsite),
      promoters: s(x.companyPromoter),
    };
  }

  /** What "Fill IPO from RHP" would do for a linked company with a read document. */
  private async fillInfo(r: any) {
    const d = (r.details ?? null) as PipelineDetails | null;
    if (!r.ipoId || !d) return null;
    const target = await this.fillTarget(r.ipoId);
    if (!target) return null;
    return { docKind: d.doc?.kind ?? null, docFiledOn: d.doc?.filedOn ?? null, rows: fillPlan(target, d) };
  }

  /**
   * POST /admin/ipo-pipeline/fill-ipo — copy what the read document states into
   * the linked IPO, ONLY into fields it has empty. Columns are set directly;
   * `extra` keys are merged in Postgres (never a read-modify-write: the
   * subscription poller writes the same column). Lead managers not yet in the
   * master are added to it, as "Add to IPO catalogue" does.
   */
  async fillIpo(actorId: string, id: string) {
    const r: any = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findUnique({ where: { id: String(id ?? '') } }));
    if (!r) throw new NotFoundException('No such pipeline record.');
    if (!r.ipoId) throw new BadRequestException('This company is not linked to a catalogue IPO yet.');
    const info = await this.fillInfo(r);
    const d = (r.details ?? null) as PipelineDetails | null;
    const todo = new Set((info?.rows ?? []).filter((x) => x.state === 'fill').map((x) => x.key));
    if (!d || !todo.size) throw new BadRequestException('Nothing to fill: every field the document states is already filled on the IPO.');
    const cols: Record<string, unknown> = {};
    const extra: Record<string, unknown> = {};
    if (todo.has('openDate')) { cols.openDate = dateColumn(d.openDate); extra.openDate = `${d.openDate}T10:00`; }
    if (todo.has('closeDate')) { cols.closeDate = dateColumn(d.closeDate); extra.closeDate = `${d.closeDate}T17:00`; }
    if (todo.has('anchorDate')) extra.anchorDate = `${d.anchorDate}T10:00`;
    if (todo.has('priceBand') && d.priceBand) { cols.priceBandMin = d.priceBand.min; cols.priceBandMax = d.priceBand.max; }
    if (todo.has('lotSize')) cols.lotSize = d.lotSize;
    if (todo.has('employeeDiscount')) extra.employeeDiscount = String(d.employeeDiscount);
    if (todo.has('faceValue')) extra.faceValue = String(d.faceValue);
    if (todo.has('mechanism')) extra.mechanism = d.mechanism === 'fixed price' ? 'fixed_price' : 'book_built';
    if (todo.has('website')) extra.companyWebsite = d.website;
    if (todo.has('promoters')) extra.companyPromoter = d.promoters.join(', ');
    const [leadRows, regRows] = await tenantContext.runUnscoped(() => Promise.all([
      this.prisma.leadManager.findMany({ select: { name: true } }),
      this.prisma.registrar.findMany({ select: { name: true } }),
    ]));
    if (todo.has('registrar') && d.registrar) {
      const m = matchMaster([d.registrar], regRows.map((x: any) => x.name))[0];
      cols.registrar = m.master ?? m.name;
    }
    await tenantContext.runUnscoped(() => this.prisma.$transaction(async (tx) => {
      if (todo.has('leads')) {
        const leads: string[] = [];
        for (const l of matchMaster(d.brlms, leadRows.map((x: any) => x.name))) {
          if (!l.master) await tx.leadManager.create({ data: { name: l.name } });
          leads.push(l.master ?? l.name);
        }
        extra.leads = leads;
      }
      if (Object.keys(cols).length) await tx.ipo.update({ where: { id: r.ipoId }, data: cols as any });
      if (Object.keys(extra).length) {
        await tx.$executeRaw`UPDATE "Ipo" SET extra = COALESCE(extra, '{}'::jsonb) || ${JSON.stringify(extra)}::jsonb, "updatedAt" = now() WHERE id = ${r.ipoId}`;
      }
    }));
    await this.prisma.auditLog.create({
      data: { action: 'ipo-pipeline.fill-ipo', actorId, targetType: 'ipo', targetId: r.ipoId, targetLabel: r.company, detail: { pipelineId: r.id, fields: [...todo], doc: d.doc?.kind ?? null } as any },
    }).catch(() => { /* best-effort */ });
    return { filled: [...todo], detail: await this.adminDetail(r.id) };
  }

  /**
   * POST /admin/ipo-pipeline/add-to-catalogue — create the IPO HIDDEN, prefilled
   * from the DRHP, and link it. Lead managers not yet in the master are added to
   * it, so the IPO form's lead-manager picker shows them.
   */
  async addToCatalogue(actorId: string, dto: { id: string; symbol: string; name?: string }) {
    const r: any = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findUnique({ where: { id: String(dto.id ?? '') }, include: { documents: true } }));
    if (!r) throw new NotFoundException('No such pipeline record.');
    if (r.ipoId) throw new BadRequestException('This company is already linked to a catalogue IPO.');
    const symbol = String(dto.symbol ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,12}$/.test(symbol)) throw new BadRequestException('The symbol must be 2–12 capital letters or digits.');
    // \s, not s: until 2026-12-11 this read /s+/ and replaced every letter "s" in the name with a space
    const name = String(dto.name ?? r.company).replace(/\s+/g, ' ').trim();
    if (!name) throw new BadRequestException('Give the IPO a name.');
    const draft = await this.catalogueDraft(r);
    const d = (r.details ?? null) as PipelineDetails | null;
    const created: any = await tenantContext.runUnscoped(async () => {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const leads: string[] = [];
          for (const l of draft.leads) {
            if (l.master) { leads.push(l.master); continue; }
            await tx.leadManager.create({ data: { name: l.name } });
            leads.push(l.name);
          }
          const ipo = await tx.ipo.create({
            data: {
              symbol,
              name,
              type: r.board === 'sme' ? 'sme' : 'mainboard',
              status: 'upcoming',
              exchanges: draft.exchanges,
              logoUrl: r.logoUrl ?? null,
              registrar: draft.registrar ? (draft.registrar.master ?? draft.registrar.name) : null,
              issueSize: draft.issueSizeCr ? new Prisma.Decimal(draft.issueSizeCr).mul(1e7) : null,
              // from an RHP, when its cover pages state them (2026-12-11)
              priceBandMin: d?.priceBand ? d.priceBand.min : null,
              priceBandMax: d?.priceBand ? d.priceBand.max : null,
              lotSize: d?.lotSize ?? null,
              openDate: dateColumn(d?.openDate),
              closeDate: dateColumn(d?.closeDate),
              hidden: true, // out of every public read until the operator completes and publishes it
              extra: draftExtra(d, leads, r.id) as any,
              documents: draft.documents.length ? { create: draft.documents.map((x) => ({ type: x.type, url: x.url })) } : undefined,
            } as any,
          });
          return ipo;
        });
      } catch (e: any) {
        if (e?.code === 'P2002') throw new ConflictException(`An IPO with symbol ${symbol} already exists — choose another.`);
        throw e;
      }
    });
    await tenantContext.runUnscoped(() => this.db().ipoPipeline.update({ where: { id: r.id }, data: { ipoId: created.id } }));
    await this.prisma.auditLog.create({
      data: { action: 'ipo-pipeline.add-to-catalogue', actorId, targetType: 'ipo', targetId: created.id, targetLabel: `${symbol} — ${name}`, detail: { pipelineId: r.id } as any },
    }).catch(() => { /* best-effort */ });
    return { symbol, ipoId: created.id, detail: await this.adminDetail(r.id) };
  }

  private async ipoDocs(ipoId: string): Promise<{ type: string; url: string }[]> {
    return tenantContext.runUnscoped(() => this.prisma.ipoDocument.findMany({ where: { ipoId }, select: { type: true, url: true } }));
  }

  /**
   * POST /admin/ipo-pipeline/attach — copy the pipeline's newest DRHP / RHP /
   * prospectus links onto the linked catalogue IPO. Only what `attachPlan`
   * calls `new` is written: nothing the IPO already holds is replaced.
   * `types` narrows it to the ones the operator ticked.
   */
  async attachDocuments(actorId: string, dto: { id: string; types?: string[] }) {
    const r: any = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findUnique({
      where: { id: String(dto.id ?? '') },
      include: { documents: true },
    }));
    if (!r) throw new NotFoundException('No such pipeline record.');
    if (!r.ipoId) throw new BadRequestException('Link this company to a catalogue IPO first.');
    const wanted = dto.types?.length ? new Set(dto.types.map((t) => String(t).toLowerCase())) : null;
    const plan = attachPlan(r.documents, await this.ipoDocs(r.ipoId)).filter((p) => p.state === 'new' && (!wanted || wanted.has(p.type.toLowerCase())));
    if (!plan.length) throw new BadRequestException('Nothing new to attach — the IPO already has these documents.');
    await tenantContext.runUnscoped(() => this.prisma.ipoDocument.createMany({
      data: plan.map((p) => ({ ipoId: r.ipoId, type: p.type, url: p.url })),
    }));
    await this.prisma.auditLog.create({
      data: {
        action: 'ipo-pipeline.attach', actorId, targetType: 'ipo', targetId: r.ipoId, targetLabel: r.company,
        detail: { pipelineId: r.id, attached: plan.map((p) => ({ type: p.type, url: p.url, filedOn: p.filedOn })) } as any,
      },
    }).catch(() => { /* best-effort */ });
    return { attached: plan.map((p) => p.type), detail: await this.adminDetail(r.id) };
  }

  /** PATCH /admin/ipo-pipeline/update — link to a catalogue IPO, hide, correct the board, note, clear the review flag. */
  async adminUpdate(actorId: string, dto: { id: string; ipoSymbol?: string | null; hidden?: boolean; board?: string; note?: string | null; clearReview?: boolean }) {
    const r: any = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findUnique({ where: { id: String(dto.id ?? '') } }));
    if (!r) throw new NotFoundException('No such pipeline record.');
    const data: any = {};
    if (dto.ipoSymbol !== undefined) {
      if (dto.ipoSymbol === null || dto.ipoSymbol === '') data.ipoId = null;
      else {
        const ipo = await tenantContext.runUnscoped(() => this.prisma.ipo.findFirst({ where: { symbol: { equals: String(dto.ipoSymbol).trim(), mode: 'insensitive' } }, select: { id: true } }));
        if (!ipo) throw new BadRequestException(`No IPO with symbol ${dto.ipoSymbol} in the catalogue.`);
        data.ipoId = ipo.id;
      }
    }
    if (dto.hidden !== undefined) data.hidden = !!dto.hidden;
    if (dto.board !== undefined) {
      if (!['mainboard', 'sme'].includes(String(dto.board))) throw new BadRequestException('board must be mainboard or sme.');
      data.board = dto.board;
    }
    if (dto.note !== undefined) data.note = dto.note ? String(dto.note).slice(0, 1000) : null;
    if (dto.clearReview) data.reviewReason = null;
    if (!Object.keys(data).length) throw new BadRequestException('Nothing to change.');
    try {
      await tenantContext.runUnscoped(() => this.db().ipoPipeline.update({ where: { id: r.id }, data }));
    } catch (e: any) {
      // Moving a company to the other board when that board already holds it.
      if (e?.code === 'P2002') throw new BadRequestException('That board already has a record for this company.');
      throw e;
    }
    await this.prisma.auditLog.create({
      data: { action: 'ipo-pipeline.update', actorId, targetType: 'ipo-pipeline', targetId: r.id, targetLabel: r.company, detail: data as any },
    }).catch(() => { /* best-effort */ });
    return this.adminDetail(r.id);
  }
}

/** The optional public fields: the logo, and the DRHP's size and BRLMs — omitted when unknown. */
function publicExtras(r: any, linkedLogo: string | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const logo = r.logoUrl ?? (r.logoSource === 'removed' ? null : linkedLogo);
  if (logo) out.logoUrl = logo;
  const d = r.details as any;
  if (d) {
    const size: Record<string, unknown> = {};
    for (const k of ['fresh', 'ofs', 'total']) if (d[k]) size[k] = d[k];
    if (Object.keys(size).length) out.size = size;
    if (Array.isArray(d.brlms) && d.brlms.length) out.brlms = d.brlms;
  }
  return out;
}
