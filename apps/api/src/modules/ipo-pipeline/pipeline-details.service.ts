import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PipelineDetails } from '@investoyard/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { ProviderConfigService } from '../../common/provider-config.service';
import { tenantContext } from '../../common/tenant-context';
import { UPLOAD_DIR } from '../upload/upload.module';
import { isPrivateAddress } from '../partner/partner-webhooks.service';
import { DRHP_SYSTEM, DRHP_USER, coverText, isPdf, isZip, parseDrhpJson, pickPdfFromZip } from './drhp-read';
import { goodLogo, goodWordmark, imageInfo, logoCandidates, LOGO_MAX_BYTES } from './logo-find';
import { pdfFirstPages } from './pdf-items';
import { isSebiBlockPage } from './sebi-parse';

/** How far back a filing counts as recent (operator, 2026-12-09: 12 months). */
export const DETAILS_RECENT_DAYS = 365;
/**
 * An RHP is read even when the company is already in the catalogue (2026-12-11:
 * its dates feed the RHP email and "Fill IPO from RHP"), but only a recent one,
 * so the catalogue's old listed IPOs are never read.
 */
export const RHP_LINKED_DAYS = 30;
/** Offer documents, newest kind first when two share a date. */
const DOC_RANK: Record<string, number> = { rhp: 4, prospectus: 3, udrhp: 2, drhp: 1 };
const MAX_DOC_BYTES = 60 * 1024 * 1024;

export type PoliteGet = (url: string, referer: string) => Promise<Response>;

/** A failure that must stop the whole batch (SEBI's firewall). */
export class StopBatch extends Error {}

/**
 * DRHP cover reading and logo finding for the IPO pipeline (2026-12-09).
 * The pure halves are `drhp-read.ts` and `logo-find.ts`; this is the I/O.
 * Downloads go through the pipeline service's polite `get` (one request at a
 * time, 4 s apart), which is what keeps SEBI's firewall from blocking us.
 */
@Injectable()
export class PipelineDetailsService {
  private readonly log = new Logger('PipelineDetails');

  constructor(private prisma: PrismaService, private providers: ProviderConfigService) {}

  private db(): any { return this.prisma as any; }

  /** The Claude key and model, or null when Claude AI is not set up. */
  async ai(): Promise<{ apiKey: string; model: string } | null> {
    const cfg: any = await this.providers.effective('ai').catch(() => null);
    const apiKey = cfg?.secrets?.apiKey;
    return apiKey ? { apiKey, model: String(cfg?.settings?.visionModel || 'claude-haiku-4-5') } : null;
  }

  /**
   * Recent, still-active companies (unlinked, or linked with a recent RHP) whose newest offer document has not
   * been read yet (or whose last attempt failed more than a day ago).
   */
  async candidates(limit: number): Promise<string[]> {
    const since = new Date(Date.now() - DETAILS_RECENT_DAYS * 86_400_000).toISOString().slice(0, 10);
    const rhpSince = new Date(Date.now() - RHP_LINKED_DAYS * 86_400_000).toISOString().slice(0, 10);
    const rows: { id: string }[] = await this.prisma.$queryRaw`
      SELECT p.id FROM "IpoPipeline" p
      JOIN LATERAL (
        SELECT d."pdfUrl", d."filedOn", d.kind FROM "IpoPipelineDocument" d
        WHERE d."pipelineId" = p.id AND d.kind IN ('drhp','udrhp','rhp','prospectus') AND coalesce(d."pdfUrl", '') <> ''
        ORDER BY d."filedOn" DESC LIMIT 1
      ) l ON true
      WHERE p.hidden = false AND p.status NOT IN ('withdrawn','returned')
        AND l."filedOn" >= ${since}
        AND (p."ipoId" IS NULL OR (l.kind = 'rhp' AND l."filedOn" >= ${rhpSince}))
        AND p."detailsDocUrl" IS DISTINCT FROM l."pdfUrl"
        AND (p."detailsTriedAt" IS NULL OR p."detailsTriedAt" < now() - interval '1 day')
      ORDER BY l."filedOn" DESC
      LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }

  /** Read one company's newest offer document. Throws on failure (and records it). */
  async readOne(id: string, get: PoliteGet): Promise<PipelineDetails> {
    const ai = await this.ai();
    if (!ai) throw new Error('Reading a DRHP needs Claude AI. Add an API key in admin → System Settings → Provider Keys → Claude AI.');
    const rec: any = await tenantContext.runUnscoped(() => this.db().ipoPipeline.findUnique({ where: { id }, include: { documents: true } }));
    if (!rec) throw new Error('No such pipeline record.');
    const doc = (rec.documents as any[])
      .filter((d) => DOC_RANK[d.kind] && d.pdfUrl)
      .sort((a, b) => b.filedOn.localeCompare(a.filedOn) || DOC_RANK[b.kind] - DOC_RANK[a.kind])[0];
    if (!doc) throw new Error('This company has no offer document with a PDF yet.');
    await this.save(id, { detailsTriedAt: new Date() });
    try {
      const referer = /nseindia/i.test(doc.pdfUrl) ? 'https://www.nseindia.com/' : 'https://www.sebi.gov.in/';
      let buf: Buffer = await this.download(doc.pdfUrl, referer, get);
      if (!isPdf(buf) && !isZip(buf) && isSebiBlockPage(buf.subarray(0, 4000).toString('utf8'))) throw new StopBatch('SEBI’s firewall blocked the download.');
      if (isZip(buf)) buf = pickPdfFromZip(buf).data;
      if (!isPdf(buf)) throw new Error('The file is not a PDF.');
      const text = coverText(await pdfFirstPages(buf, 3));
      if (text.length < 200) throw new Error('The cover pages carry no readable text (a scanned PDF?).');
      const parsed = parseDrhpJson(await this.ask(ai, text));
      const details: PipelineDetails = { ...parsed, doc: { kind: doc.kind, filedOn: doc.filedOn, url: doc.pdfUrl }, readAt: new Date().toISOString() };
      await this.save(id, { details, detailsDocUrl: doc.pdfUrl, detailsReadAt: new Date(), detailsError: null });
      if (details.website && !rec.ipoId && !rec.logoSource) await this.autoLogo(id, details.website).catch((e) => this.log.warn(`logo ${rec.company}: ${e.message}`));
      return details;
    } catch (e: any) {
      await this.save(id, { detailsError: String(e?.message ?? e).slice(0, 300) });
      throw e;
    }
  }

  /**
   * Download the whole file, trying up to three times. SEBI cuts transfers off
   * part-way at random (measured 2026-12-09: the same 10.5 MB PDF arrived whole,
   * then stopped at 3.7 MB on the next request; 3 of the first 12 reads failed
   * "terminated"). A body shorter than its Content-Length is the same fault.
   */
  private async download(url: string, referer: string, get: PoliteGet): Promise<Buffer> {
    let last: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await get(url, referer);
        const len = Number(res.headers.get('content-length') ?? 0);
        if (len > MAX_DOC_BYTES) throw new Error(`The document is ${Math.round(len / 1048576)} MB — too large to read.`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (len && buf.length < len) throw new Error(`the download stopped at ${buf.length} of ${len} bytes`);
        return buf;
      } catch (e: any) {
        if (/too large/.test(String(e?.message))) throw e;
        last = e;
      }
    }
    throw new Error(`Download failed three times: ${String((last as any)?.message ?? last)}`);
  }

  private async ask(ai: { apiKey: string; model: string }, text: string): Promise<string> {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: ai.apiKey });
    const res: any = await client.messages.create({
      model: ai.model,
      max_tokens: 1500,
      system: DRHP_SYSTEM,
      messages: [{ role: 'user', content: DRHP_USER(text) }],
    });
    const out = String((res.content ?? []).find((b: any) => b.type === 'text')?.text ?? '').trim();
    if (!out) throw new Error('Claude returned an empty answer.');
    return out;
  }

  private save(id: string, data: Record<string, unknown>) {
    return tenantContext.runUnscoped(() => this.db().ipoPipeline.update({ where: { id }, data }));
  }

  /* ── logos ──────────────────────────────────────────────────────────── */

  /** Look for a logo on the company's website; record what happened either way. */
  async autoLogo(id: string, website: string): Promise<string | null> {
    const url = await this.findLogo(website);
    await this.save(id, url ? { logoUrl: url, logoSource: 'auto' } : { logoSource: 'notfound' });
    return url;
  }

  private async findLogo(website: string): Promise<string | null> {
    const page = await safeFetch(website, 2 * 1024 * 1024).catch(() => null);
    const html = page ? page.buf.toString('utf8') : '';
    for (const cand of logoCandidates(html, page?.url ?? website)) {
      const img = await safeFetch(cand.url, LOGO_MAX_BYTES).catch(() => null);
      if (!img) continue;
      const info = imageInfo(img.buf);
      if (!(cand.kind === 'icon' ? goodLogo(info) : goodWordmark(info))) continue;
      const ext = info!.type === 'jpeg' ? 'jpg' : info!.type;
      const file = `${randomUUID()}.${ext}`;
      writeFileSync(join(UPLOAD_DIR, file), img.buf);
      const base = process.env.UPLOADS_BASE_URL || 'https://newipoapi.finwave.co';
      return `${base}/api/uploads/${file}`;
    }
    return null;
  }
}

/**
 * GET a public web page or image: http(s) only, every hop's host must resolve
 * to a public address (the website comes from a document, and we fetch from
 * inside our own network — no SSRF), at most 3 redirects, size-capped.
 */
async function safeFetch(raw: string, maxBytes: number): Promise<{ url: string; buf: Buffer }> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error('not a public web address');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
    if (!addrs.length || addrs.some(isPrivateAddress)) throw new Error('not a public address');
    const res = await fetch(url, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = new URL(res.headers.get('location')!, url).toString();
      continue;
    }
    if (!res.ok) throw new Error(`${res.status}`);
    if (Number(res.headers.get('content-length') ?? 0) > maxBytes) throw new Error('too large');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('too large');
    return { url, buf };
  }
  throw new Error('too many redirects');
}
