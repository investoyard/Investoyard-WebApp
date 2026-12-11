'use client';
/**
 * Admin API client for the live tenant tree + settings cascade (apps/api).
 * This is the first admin surface backed by the real API rather than the mock store.
 */
import type {
  TenantContent, TenantIdentity, TenantContact, TenantSite, SiteTemplate, SiteFont, ContentGap, AppNoMode, OperatorAlertKind,
} from '@investoyard/shared-types';
import {
  APP_NO_BULK_CONTAINS_MAX, APP_NO_BULK_MAX, APP_NO_MODE_LABEL, APP_NO_MODES,
  RANGE_SERIES_MAX_SPAN, appNoBulkMax, rangeProblem, rangeSpan, seriesProblem,
} from '@investoyard/shared-types';
/* Re-exported so the admin pages read one module — they already import
   everything else tenant-shaped through `* as api`. */
export type { TenantContent, TenantIdentity, TenantContact, TenantSite, SiteTemplate, SiteFont, ContentGap, AppNoMode };
/* The application-number rules too, so the list page states the limits the
   API enforces rather than a second copy of them. */
export {
  APP_NO_BULK_CONTAINS_MAX, APP_NO_BULK_MAX, APP_NO_MODE_LABEL, APP_NO_MODES,
  RANGE_SERIES_MAX_SPAN, appNoBulkMax, rangeProblem, rangeSpan, seriesProblem,
};

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';

export interface AdminTenant {
  id: string; slug: string; name: string;
  type: 'platform' | 'direct' | 'partner' | 'branch';
  parentId: string | null;
  customDomain?: string; brandColor?: string; status: string;
  flags: Record<string, any>;
}
export interface Feature {
  key: string; label: string; description?: string;
  valueType: 'boolean' | 'number' | 'string'; defaultValue: any; isPublic: boolean;
}
export interface ResolvedSetting { value: any; locked: boolean; source: string }
export type Resolved = Record<string, ResolvedSetting>;

async function j<T>(res: Response): Promise<T> {
  const body = await res.text();
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    let problems: string[] | undefined;
    try {
      const b = JSON.parse(body);
      if (b?.message) msg = Array.isArray(b.message) ? b.message.join(', ') : b.message;
      // The partner-bid endpoints answer with a list of every problem; keep it,
      // or a refusal reads "not saved" with nothing to say why.
      if (Array.isArray(b?.problems)) problems = b.problems;
    } catch { /* ignore */ }
    const err: Error & { problems?: string[] } = new Error(msg);
    if (problems) err.problems = problems;
    throw err;
  }
  // an empty 200 (Nest returns one for a null handler result, and for 204) is
  // "no content", not a parse error — see the note in consumer-api.ts
  return (body ? JSON.parse(body) : null) as T;
}

/**
 * Admin API session. The settings writes require `tenants.manage`, so we obtain a
 * real operator JWT (username+password login — see lib/operator.ts).
 */
import { getOperatorToken, clearOperator } from './operator';

async function adminToken(): Promise<string> {
  const t = getOperatorToken();
  if (!t) throw new Error('Not signed in');
  return t;
}

async function authed<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await adminToken()}` } });
  if (res.status === 401) {
    // Token expired/invalid — drop it and bounce to the login screen.
    clearOperator();
    if (typeof window !== 'undefined') window.location.href = '/admin/login';
    throw new Error('Session expired');
  }
  return j<T>(res);
}

export const fetchTree = () => fetch(`${API}/tenants/tree`).then(j<AdminTenant[]>);
export const fetchCatalog = () => fetch(`${API}/settings/catalog`).then(j<Feature[]>);
export const fetchResolved = (slug: string) =>
  fetch(`${API}/settings/${slug}`).then(j<{ tenant: { id: string; slug: string; name: string }; settings: Resolved }>);

export const setOverride = (slug: string, key: string, value: any, locked: boolean) =>
  authed<Resolved>(`${API}/settings/${slug}/${key}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value, locked }),
  });

export const clearOverride = (slug: string, key: string) =>
  authed<Resolved>(`${API}/settings/${slug}/${key}`, { method: 'DELETE' });

/* -------------------------------------------------- admin: roles & operators */
/* A role is identified by (tenant, name), never by name alone -- every
   partner's admin role is called 'Admin'. The server scopes this list to the
   caller and labels each row with its owning tenant; `tenantType === 'platform'`
   marks OUR internal templates. */
export interface Role {
  id: string; name: string; scope: string; permissions: string[]; isSystem: boolean;
  tenantSlug?: string; tenantName?: string; tenantType?: string;
}
export interface Member {
  membershipId: string; userId: string; mobile: string; name?: string;
  userStatus: string; status: string; roleName: string; roleScope: string;
  tenantSlug: string; tenantName: string; createdAt: string;
}

export interface Permission { key: string; label: string; group: string }
export const fetchRoles = () => authed<Role[]>(`${API}/admin/roles`, { method: 'GET' });
export const fetchPermissions = () => authed<Permission[]>(`${API}/admin/permissions`, { method: 'GET' });
export const createRole = (body: { name: string; scope: string; permissions: string[] }) =>
  authed<Role>(`${API}/admin/roles`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateRole = (id: string, body: { scope?: string; permissions?: string[] }) =>
  authed<Role>(`${API}/admin/roles/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const deleteRole = (id: string) => authed<any>(`${API}/admin/roles/${id}`, { method: 'DELETE' });

/* -------------------------------------------------- admin: partners / branches */
export interface RegisterTenantBody {
  kind: 'partner' | 'whitelabel' | 'branch'; name: string; slug: string; parentSlug?: string;
  brandColor?: string; goldColor?: string; logoUrl?: string; customDomain?: string;
  adminName: string; adminUsername: string; adminPassword?: string;
  profile?: Record<string, any>; // full empanelment form (JM/Nuvama) + document URLs
  commissionRate?: number; // % commission on this channel's bids
}
export interface RegisterTenantResult {
  tenant: { slug: string; name: string; type: string; code?: string; customDomain?: string; whitelabel?: boolean };
  admin: { username: string; name: string; temporaryPassword?: string };
}
export const registerTenant = (body: RegisterTenantBody) =>
  authed<RegisterTenantResult>(`${API}/admin/tenants`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export interface PartnerRow {
  id: string; slug: string; name: string; type: 'partner' | 'branch'; status: string;
  whitelabel: boolean; parent?: { slug: string; name: string };
  code?: string; commissionRate?: number;
  customDomain?: string; applicantType?: string; city?: string;
  branches: number; operators: number; createdAt: string;
}
export const fetchTenants = () => authed<PartnerRow[]>(`${API}/admin/tenants`, { method: 'GET' });

export interface PartnerDetail {
  id: string; slug: string; name: string; type: string; status: string;
  parent?: { slug: string; name: string }; whitelabel: boolean;
  code?: string; commissionRate?: number;
  brandColor?: string; goldColor?: string; logoUrl?: string; footerLogoUrl?: string; faviconUrl?: string; customDomain?: string;
  profile: Record<string, any>;
  /** Partner API operator controls (Phase D). Default 25 for a new partner,
   *  clamped to 1..500 by the server. */
  partnerMaxApplicantsPerCall?: number;
  /** Scope keys this tenant may call on /partner/v1. Empty = inherit from
   *  parent (branches). Defaults for a new partner: print-forms + ipos:read. */
  partnerApiScopes?: string[];
  /** The partner's API switch (2026-11-23). Off = no API at all, whatever the scopes say. */
  partnerApiEnabled?: boolean;
  counts: { branches: number; users: number; operators: number };
  createdAt: string;
  /** What this channel publishes about itself — see the Content panel. */
  content?: TenantContent;
  /**
   * What is still missing before this partner's domain faces their customers.
   * Computed SERVER-side by the same resolver the site renders with, so the
   * panel cannot drift from what the footer and contact page actually print.
   */
  contentGaps?: ContentGap[];
  /** The rich-text pages, carried on the ADMIN read so the editor has them. */
  pages?: Record<string, { html?: string }>;
}
export const fetchTenant = (slug: string) => authed<PartnerDetail>(`${API}/admin/tenants/${slug}`, { method: 'GET' });

/**
 * Save one content block. ONE ROUTE PER KEY, matching the API: the body is a
 * typed DTO there rather than an index signature, because class-validator's
 * whitelist is what keeps a stray key out of the PUBLIC /tenants response.
 *
 * A PATCH — an omitted field is left alone, an EMPTY STRING deletes it.
 */
export interface ContentSaved { ok: boolean; content: TenantContent; gaps: ContentGap[] }
export const updateTenantIdentity = (slug: string, patch: Partial<TenantIdentity>) =>
  authed<ContentSaved>(`${API}/admin/tenants/${slug}/content/identity`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
  });
export const updateTenantContact = (slug: string, patch: Partial<TenantContact>) =>
  authed<ContentSaved>(`${API}/admin/tenants/${slug}/content/contact`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
  });

/**
 * Which layout this channel's public site renders in, and its hero copy.
 *
 * SAME SHAPE AS THE TWO ABOVE, and one thing that differs underneath: this
 * block carries three BOOLEANS, which is why `mergeContentPatch` on the server
 * had to learn about them. It was string-only, so a posted `true` trimmed to
 * undefined and the writer read that as "cleared" and deleted its own key —
 * a toggle that could never be switched on, with no error anywhere.
 *
 * `false` IS SENT, NOT OMITTED. Omitting a toggle leaves the stored value
 * alone, so a cleared checkbox would never turn anything off.
 */
/** Where a partner's public site stands (2026-11-25): the go-live switch, what blocks it, what the watcher last did. */
export interface PartnerSiteStatus {
  live: boolean;
  /** Labels of what must be filled in before it may go live; empty = allowed. */
  missing: string[];
  domain: string | null;
  /** The design saved in admin. */
  design: string;
  watcher: { updatedAt: string | null; running: boolean };
  site: null | {
    state?: 'off' | 'blocked' | 'own' | 'rebuild' | 'live' | 'failed';
    message?: string; liveDesign?: string | null; liveSince?: string | null;
    building?: boolean; lastBuildAt?: string; lastBuildOk?: boolean; lastBuildNote?: string | null;
  };
}
export const fetchPartnerSiteStatus = (slug: string) =>
  authed<PartnerSiteStatus>(`${API}/admin/tenants/${slug}/site-status`, { method: 'GET' });
export const setPartnerSiteLive = (slug: string, live: boolean) =>
  authed<PartnerSiteStatus>(`${API}/admin/tenants/${slug}/site-live`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ live }),
  });

export const updateTenantSite = (slug: string, patch: Partial<TenantSite>) =>
  authed<ContentSaved>(`${API}/admin/tenants/${slug}/content/site`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
  });

/* ---- partner API keys (white-label Print-PDF API) ---- */
export interface PartnerApiKeyRow {
  id: string; keyId: string; label?: string | null; active: boolean;
  /** The key's own scopes; empty = everything its partner has. */
  scopes?: string[];
  /** live | test — a test key's bids go to the simulator. */
  mode?: 'live' | 'test';
  ipAllowlist?: string[];
  createdAt: string; revokedAt?: string | null; lastUsedAt?: string | null;
}
export const listPartnerKeys = (tenantId: string) =>
  authed<PartnerApiKeyRow[]>(`${API}/admin/partner-keys/${tenantId}`, { method: 'GET' });
/** Returns { keyId, secret, apiKey } — the secret is shown ONCE, never retrievable again. */
export const createPartnerKey = (tenantId: string, label?: string, scopes?: string[], mode: 'live' | 'test' = 'live', ipAllowlist?: string[]) =>
  authed<{ keyId: string; secret: string; apiKey: string; scopes: string[]; mode: string }>(`${API}/admin/partner-keys/${tenantId}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label, scopes, mode, ipAllowlist }),
  });
/** The addresses a key may be used from; required before a live key can bid. */
export const updatePartnerKeyIps = (id: string, ipAllowlist: string[]) =>
  authed<{ keyId: string; ipAllowlist: string[] }>(`${API}/admin/partner-keys/${id}/ip-allowlist`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ipAllowlist }),
  });
/** What a key on this tenant may be given — the tenant's own scopes. */
export const partnerKeyScopeOptions = (tenantId: string) =>
  authed<{ tenantScopes: string[]; enabled?: boolean; reason?: 'off' | 'parent-off' | null }>(`${API}/admin/partner-keys/${tenantId}/scope-options`, { method: 'GET' });

/** One partner on Partner API → Access (platform operators only). */
export interface PartnerAccessRow {
  tenantId: string; slug: string; name: string; type: 'partner' | 'branch'; status: string; parentSlug: string | null;
  /** its own switch */
  enabled: boolean;
  /** its own API groups; [] on a branch = its parent's */
  scopes: string[];
  /** what actually applies, after a branch's parent is taken into account */
  effective: { enabled: boolean; scopes: string[]; reason: 'off' | 'parent-off' | null };
  keys: { live: number; test: number; revoked: number };
  calls30d: number; refused30d: number; lastCallAt: string | null;
}
export const fetchPartnerAccess = () =>
  authed<PartnerAccessRow[]>(`${API}/admin/partner-api-access`, { method: 'GET' });
/** Switch a partner's API on or off, and/or set its API groups. Either field may be sent alone. */
export const setPartnerAccess = (tenantId: string, body: { enabled?: boolean; scopes?: string[] }) =>
  authed<{ tenantId: string; enabled: boolean; scopes: string[]; reason: 'off' | 'parent-off' | null }>(`${API}/admin/partner-api-access/${tenantId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
/** Change a key's scopes; [] = everything its partner has. */
export const updatePartnerKeyScopes = (id: string, scopes: string[]) =>
  authed<{ keyId: string; scopes: string[] }>(`${API}/admin/partner-keys/${id}/scopes`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scopes }),
  });
export const revokePartnerKey = (id: string) =>
  authed<{ revoked: boolean }>(`${API}/admin/partner-keys/${id}`, { method: 'DELETE' });

/* ---- news / blog posts ---- */
export interface PostRow {
  id: string; slug: string; title: string; excerpt?: string | null; body: string;
  coverUrl?: string | null; ipoSymbol?: string | null; tags: string[];
  status: 'draft' | 'published'; publishedAt?: string | null; author?: string | null;
  createdAt: string; updatedAt: string;
}
export const fetchPosts = () => authed<PostRow[]>(`${API}/admin/posts`, { method: 'GET' });
export const createPost = (body: Partial<PostRow>) =>
  authed<PostRow>(`${API}/admin/posts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updatePost = (id: string, body: Partial<PostRow>) =>
  authed<PostRow>(`${API}/admin/posts/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const deletePost = (id: string) =>
  authed<{ deleted: boolean }>(`${API}/admin/posts/${id}`, { method: 'DELETE' });

/* ---- homepage banners (admin-managed carousel slides) ---- */
export interface BannerRow {
  id: string; title: string; subtitle?: string | null; imageUrl?: string | null;
  linkUrl?: string | null; ctaLabel?: string | null; active: boolean; sortOrder: number;
  startsAt?: string | null; endsAt?: string | null; createdAt: string;
}
export const fetchBanners = () => authed<BannerRow[]>(`${API}/admin/banners`, { method: 'GET' });
export const createBanner = (body: Partial<BannerRow>) =>
  authed<BannerRow>(`${API}/admin/banners`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateBanner = (id: string, body: Partial<BannerRow>) =>
  authed<BannerRow>(`${API}/admin/banners/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const deleteBanner = (id: string) =>
  authed<{ deleted: boolean }>(`${API}/admin/banners/${id}`, { method: 'DELETE' });

/* ---- partner API reports (platform: all partners · partner login: own data) ---- */
export interface PartnerApiCallRow {
  at: string; partner: string; partnerSlug: string; keyId: string; endpoint: string;
  ipoSymbol?: string | null; applicants?: number | null; status: 'ok' | 'error';
  httpStatus: number; error?: string | null; durationMs?: number | null;
}
export interface PartnerPrintRow {
  at: string; partner: string; partnerSlug: string; ipoSymbol: string; applicant: string;
  pan: string; category: string; lots: number; amount: number;
  formNo?: string | null; batchId?: string | null; applicationRef: string;
}
export interface PartnerReport<T> { total: number; page: number; per: number; scoped: boolean; rows: T[] }
const qstr = (q: Record<string, any>) =>
  Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
export const fetchPartnerApiCalls = (q: { tenantId?: string; days?: number; page?: number }) =>
  authed<PartnerReport<PartnerApiCallRow>>(`${API}/admin/partner-api/calls?${qstr(q)}`, { method: 'GET' });
export const fetchPartnerApiPrints = (q: { tenantId?: string; days?: number; page?: number }) =>
  authed<PartnerReport<PartnerPrintRow>>(`${API}/admin/partner-api/prints?${qstr(q)}`, { method: 'GET' });
/** Download the prints report as CSV (browser save dialog). */
export async function exportPartnerApiPrintsCsv(q: { tenantId?: string; days?: number }) {
  const token = await adminToken();
  const res = await fetch(`${API}/admin/partner-api/prints/export?${qstr(q)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `partner-prints-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/** API-call summary, grouped. `label` is null on an IPO we do not carry. */
export type CallsSummaryBy = 'partner' | 'key' | 'day' | 'month' | 'ipo';
export interface PartnerCallsSummaryRow {
  key: string; label: string | null;
  calls: number; failed: number; applicants: number; avgMs: number; lastAt: string | null;
  /** `by: 'ipo'` only — both null for a symbol we do not carry. */
  board?: 'mainboard' | 'sme' | null;
  openDate?: string | null;
}
export interface PartnerCallsSummary {
  by: CallsSummaryBy; days: number; scoped: boolean; rows: PartnerCallsSummaryRow[];
}
export const fetchPartnerApiCallsSummary = (q: { tenantId?: string; days?: number; by: CallsSummaryBy }) =>
  authed<PartnerCallsSummary>(`${API}/admin/partner-api/calls-summary?${qstr(q)}`, { method: 'GET' });

export async function exportPartnerApiCallsSummaryCsv(q: { tenantId?: string; days?: number; by: CallsSummaryBy }) {
  const token = await adminToken();
  const res = await fetch(`${API}/admin/partner-api/calls-summary/export?${qstr(q)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `partner-calls-${q.by}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/** Dry-run of the Partner API print-forms endpoint — no key needed, no rows persisted. */
export interface PartnerTestPrintResult {
  ipoSymbol: string;
  batchId: string;
  dryRun: true;
  applications: Array<{ applicationRef: string; formNo: string; fullName?: string; category?: string; lots?: number; amount?: number }>;
  filename: string;
  pdfBase64: string;
}
export const testPartnerPrint = (body: unknown) =>
  authed<PartnerTestPrintResult>(`${API}/admin/partner-api/test-print`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

/** Full detail for one API-printed application — powers the View modal on the Print report. */
export interface PartnerPrintDetail {
  applicationRef: string;
  at: string;
  partner: string;
  partnerSlug: string;
  ipoSymbol: string;
  ipoName: string;
  batchId: string | null;
  formNo: string | null;
  /** true when the row carries an immutable snapshot of the received payload
   *  (all API prints from this fix onwards); false for legacy rows where the
   *  modal falls back to the current InvestorProfile. */
  snapshot: boolean;
  fullName: string;
  pan: string;
  mobile: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  depository: string | null;
  dpId: string | null;
  clientId: string | null;
  bankAccount: string | null;
  bankName: string | null;
  branchName: string | null;
  category: string;
  lots: number;
  shareQty: number | null;
  bidPrice: number | null;
  amount: number;
  familyGroup: string | null;
}
export const fetchPartnerPrintDetail = (id: string) =>
  authed<PartnerPrintDetail>(`${API}/admin/partner-api/print-detail?id=${encodeURIComponent(id)}`, { method: 'GET' });
export const updateTenant = (slug: string, body: Partial<{
  name: string; status: string; brandColor: string; goldColor: string; logoUrl: string; footerLogoUrl?: string; faviconUrl?: string;
  customDomain: string; profile: Record<string, any>; commissionRate: number | null;
  partnerMaxApplicantsPerCall: number;
  partnerApiScopes: string[];
}>) =>
  authed<{ ok: boolean }>(`${API}/admin/tenants/${slug}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/**
 * Brand assets for one channel — needs `tenant.site.manage`, which a
 * white-label partner holds for their own tenant. Separate from `updateTenant`
 * because that route is operator-only (name, status, custom domain, commission,
 * partner-API controls) and these five columns are not.
 *
 * `customDomain` is NOT here on purpose: it feeds the API's CORS allow-list and
 * needs DNS plus a TLS binding on the server, so it stays on `updateTenant`.
 */
export const updateTenantBranding = (slug: string, body: Partial<{
  brandColor: string; goldColor: string; logoUrl: string; footerLogoUrl: string; faviconUrl: string;
}>) =>
  authed<{ ok: boolean; changed: string[] }>(`${API}/admin/tenants/${slug}/branding`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

/** Which layer of a partner's custom domain is not done yet. Superadmin only. */
export interface DomainCheck {
  host: string | null;
  state: 'unset' | 'refused' | 'no-dns' | 'no-binding' | 'other-site' | 'no-tls' | 'live';
  detail: string;
  http?: { status?: number; error?: string };
  https?: { status?: number; error?: string };
}
export const checkTenantDomain = (slug: string) =>
  authed<DomainCheck>(`${API}/admin/tenants/${slug}/domain-check`, { method: 'GET' });

/* -------------------------------------------------- admin: WhatsApp chatbot flow (Level 1) */
export type BotAction = 'open' | 'upcoming' | 'listed' | 'gmp' | 'text';
export interface BotMenuItem { key: string; label: string; keywords: string[]; action: BotAction; text?: string }
export interface BotFaq { keywords: string[]; answer: string }
export interface BotFlow { guidedFlows?: boolean; greeting: string; closing: string; fallback: string; menu: BotMenuItem[]; faqs: BotFaq[] }

export const fetchBotFlow = () => authed<BotFlow>(`${API}/admin/chatbot`, { method: 'GET' });
export const saveBotFlow = (flow: BotFlow) =>
  authed<BotFlow>(`${API}/admin/chatbot`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(flow) });
export const testBot = (message: string) =>
  authed<{ reply: string }>(`${API}/admin/chatbot/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }) });

/** Download the partner's pre-filled Business Associate Empanelment Form (PDF). */
export async function downloadEmpanelmentPdf(slug: string): Promise<void> {
  const res = await fetch(`${API}/admin/tenants/${slug}/empanelment.pdf`, { headers: { Authorization: `Bearer ${await adminToken()}` } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `investoyard-empanelment-${slug}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* -------------------------------------------------- admin: clients (investors) */
export interface ClientRow {
  id: string; name?: string;
  /** Full 10-digit mobile — only present for superadmin + admin (clients.manage) callers */
  mobile?: string;
  /** Masked form ("98****1234") — always present when the user has a mobile */
  mobileMasked?: string;
  email?: string; status: string;
  tenant: { slug: string; name: string; type: string };
  profiles: number; applications: number; kyc: { verified: number; total: number }; createdAt: string;
}
export const fetchClients = (opts: { tenant?: string; q?: string } = {}) => {
  const p = new URLSearchParams();
  if (opts.tenant) p.set('tenant', opts.tenant);
  if (opts.q) p.set('q', opts.q);
  const qs = p.toString();
  return authed<ClientRow[]>(`${API}/admin/clients${qs ? `?${qs}` : ''}`, { method: 'GET' });
};
export interface ClientProfile {
  id: string; fullName: string; relationship: string; kycStatus: string;
  depository: string; dpId: string; clientId?: string; panMasked?: string; ifsc?: string; dateOfBirth?: string;
}
export interface ClientDetail {
  id: string; name?: string; email?: string; mobileMasked?: string; status: string;
  tenant: { slug: string; name: string }; marketingConsent: boolean; createdAt: string;
  profiles: ClientProfile[];
  applications: { id: string; ipoSymbol?: string; ipoName?: string; category: string; lots: number; amount: number; status: string; allottedLots?: number; appliedAt: string }[];
}
export const fetchClient = (id: string) => authed<ClientDetail>(`${API}/admin/clients/${id}`, { method: 'GET' });
export const createClient = (body: { mobile: string; name?: string; email?: string; tenantSlug: string }) =>
  authed<{ id: string }>(`${API}/admin/clients`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateClient = (id: string, body: { name?: string; email?: string; status?: 'active' | 'suspended' }) =>
  authed<{ ok: boolean }>(`${API}/admin/clients/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
/** Hard delete — superadmin only. Removes the client and every child that
 *  carries their data (applications, profiles, bid ops, watchlist,
 *  consents, device tokens, memberships, GMP contributor row).
 *  Irreversible. An audit-log row is written before the delete. */
export const hardDeleteClient = (id: string) =>
  authed<{ ok: boolean; deletedId: string; appliedApplications: number }>(
    `${API}/admin/clients/${id}`, { method: 'DELETE' });
export interface AddProfileBody {
  fullName: string; relationship?: string; pan: string; dateOfBirth?: string;
  depository: 'NSDL' | 'CDSL'; dpId: string; clientId: string; bankAccount?: string; ifsc?: string; upi?: string;
}
export const addClientProfile = (id: string, body: AddProfileBody) =>
  authed<{ id: string }>(`${API}/admin/clients/${id}/profiles`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Upload a KYC/empanelment document (PDF or image) — returns { url, name }. */
export async function uploadDoc(file: File): Promise<{ url: string; name: string }> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API}/admin/upload/doc`, { method: 'POST', headers: { Authorization: `Bearer ${getOperatorToken()}` }, body: fd });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || 'Upload failed'); }
  const b = await res.json();
  return { url: b.url as string, name: (b.name as string) ?? file.name };
}

/** Upload a PDF (ASBA blank form) under ipos.manage. */
export async function uploadPdf(file: File): Promise<{ url: string; name: string }> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API}/admin/upload/pdf`, { method: 'POST', headers: { Authorization: `Bearer ${getOperatorToken()}` }, body: fd });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || 'Upload failed'); }
  const b = await res.json();
  return { url: b.url as string, name: (b.name as string) ?? file.name };
}

/* -------------------------------------------------- admin: operator users */
export interface Operator {
  id: string; username: string; name: string; email?: string; mobile?: string; status: 'active' | 'inactive';
  tenant: { slug: string; name: string; type: string };
  roles: { tenantSlug: string; tenantName: string; role: string; scope: string }[];
  createdAt: string;
}
export const fetchOperators = () => authed<Operator[]>(`${API}/admin/operators`, { method: 'GET' });
export const createOperator = (body: { username: string; name: string; password?: string; tenantSlug: string; roleName: string; email?: string; mobile?: string }) =>
  authed<{ id: string; username: string; name: string; temporaryPassword?: string }>(`${API}/admin/operators`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateOperator = (id: string, body: { name?: string; status?: 'active' | 'inactive'; roleName?: string; password?: string; email?: string; mobile?: string }) =>
  authed<{ ok: boolean }>(`${API}/admin/operators/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const fetchMembers = (slug: string) => authed<Member[]>(`${API}/admin/members/${slug}`, { method: 'GET' });
export const addMember = (slug: string, body: { mobile: string; name?: string; roleName: string }) =>
  authed<Member>(`${API}/admin/members/${slug}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateMember = (slug: string, membershipId: string, patch: { roleName?: string; status?: 'active' | 'inactive' }) =>
  authed<Member>(`${API}/admin/members/${slug}/${membershipId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });

/* -------------------------------------------------- admin: IPO catalog (global) */
export interface AdminIpo {
  id: string; symbol: string; name: string; type: 'mainboard' | 'sme';
  status: 'upcoming' | 'open' | 'closed' | 'listed' | 'withdrawn';
  priceBandMin?: number; priceBandMax?: number; lotSize?: number; issueSize?: string;
  openDate?: string; closeDate?: string; allotmentDate?: string; listingDate?: string;
  registrar?: string; gmp?: number; reservations?: string[];
  logoUrl?: string;
  autoPollSubscription?: boolean;
  hidden?: boolean; // bulk-imported, not yet published to the public site
  extra?: Record<string, any>; // operator-extended fields (categoryName, issueType, …)
}
export interface IpoDoc { type: string; url: string; summary?: string }
export interface IpoWrite {
  symbol?: string; name?: string; type?: string; status?: string;
  /** ipo | fpo | reit | invit — the offer kind, not the board */
  instrument?: string;
  priceBandMin?: number; priceBandMax?: number; lotSize?: number; minAmount?: number;
  issueSizeCr?: number; registrar?: string; isin?: string; objectsOfIssue?: string; logoUrl?: string;
  openDate?: string; closeDate?: string; allotmentDate?: string; listingDate?: string;
  reservations?: string[]; documents?: IpoDoc[]; gmp?: number; listingGainPct?: number;
  autoPollSubscription?: boolean;
  /** which exchanges the issue lists on — chosen by staff, not inferred from the board */
  exchanges?: string[];
  extra?: Record<string, any>;
}
/** Full record for the edit form (from GET /ipos/:id). */
export interface AdminIpoDetail {
  id: string; symbol: string; name: string; type: 'mainboard' | 'sme'; status: string;
  priceBandMin?: number; priceBandMax?: number; lotSize?: number; minAmount?: number; issueSizeCr?: number;
  registrar?: string; isin?: string; logoUrl?: string; objectsOfIssue?: string;
  openDate?: string; closeDate?: string; allotmentDate?: string; listingDate?: string;
  reservations?: string[]; documents?: IpoDoc[]; gmp?: number; listingGainPct?: number;
  autoPollSubscription?: boolean; subscriptionAsOf?: string;
  exchanges?: string[];
  extra?: Record<string, any>;
}
export const fetchIpo = (id: string) => fetch(`${API}/ipos/${id}`).then(j<AdminIpoDetail>);
export const deleteIpo = (id: string) => authed<{ deleted: boolean }>(`${API}/ipos/${id}`, { method: 'DELETE' });

/** Upload an image (logo) — returns an absolute URL served by the API. */
/**
 * A white-label's OWN brand asset — logo, footer logo or favicon.
 *
 * A SECOND FUNCTION RATHER THAN A CHANGED ONE. `uploadImage` below posts to
 * /admin/upload, which is gated on `ipos.manage` and is also what the IPO
 * form uses; repointing it would move OUR catalogue uploads onto a route a
 * partner can reach and our own Staff cannot, breaking one to fix the other.
 */
export async function uploadBrandAsset(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API}/admin/upload/brand`, { method: 'POST', headers: { Authorization: `Bearer ${getOperatorToken()}` }, body: fd });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || 'Upload failed'); }
  return (await res.json()).url as string;
}

export async function uploadImage(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API}/admin/upload`, { method: 'POST', headers: { Authorization: `Bearer ${getOperatorToken()}` }, body: fd });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || 'Upload failed'); }
  return (await res.json()).url as string;
}

/* -------------------------------------------------- admin: applications (bids) */
export interface AdminApplication {
  id: string; tenantSlug: string; tenantName?: string; partnerCode?: string;
  ipoSymbol: string; ipoName: string;
  applicantName?: string; mobileMasked?: string; category: string; applicantType: string;
  batchId?: string; // family/bulk batches share one id
  lots: number; amount: number; status: string; allottedLots?: number; refundAmount?: number;
  allotmentReason?: string; // registrar's rejection reason (imported allotment file)
  commissionRate?: number; commissionAmount: number; appliedAt: string;
}
export const fetchApplications = (slug: string) => authed<AdminApplication[]>(`${API}/admin/applications/${slug}`, { method: 'GET' });

/** One row on the consumer-print report. NOT a bid — the operator
 *  generated a PDF form for the applicant to hand in at their bank.
 *  Partner-API prints have their own report under Partner API. */
export interface ConsumerPrintRow {
  id: string;
  tenantSlug?: string; tenantName?: string; partnerCode?: string;
  ipoSymbol: string; ipoName: string;
  applicantName?: string; accountHolder?: string; mobileMasked?: string;
  category: string; applicantType: string;
  familyGroup?: string;
  lots: number; shareQty?: number; amount: number;
  formNo?: string; printedAt: string;
}
export const fetchConsumerPrints = (slug: string) =>
  authed<ConsumerPrintRow[]>(`${API}/admin/prints/${slug}`, { method: 'GET' });

export interface AdminReport {
  scope: { slug: string; name: string };
  totals: { applications: number; amount: number; byStatus: Record<string, number> };
  allotment: { allotted: number; notAllotted: number; pending: number; allotmentRate: number | null; totalRefund: number; totalAllottedAmount: number };
  byIpo: { symbol: string; name: string; applications: number; amount: number; allotted: number }[];
}
export const fetchReports = (slug: string) => authed<AdminReport>(`${API}/admin/reports/${slug}`, { method: 'GET' });

/* ── Admin dashboard (rebuilt 2026-11-23) ──────────────────────────────────
   Forms printed and online bids are separate; every day is an India day. The
   market half (which IPOs are in play and their figures) is worked out in the
   page from the enriched IPO list, like the public pages. */
export type RefusalKind = 'print-off' | 'not-in-catalogue' | 'api-off' | 'scope' | 'limit' | 'other';
export interface DashPartner {
  id: string; slug: string; name: string; code: string | null; type: 'partner' | 'branch'; status: string; parentName: string | null;
  apiOn: boolean; keysLive: number; keysTest: number;
  formsToday: number; formsWindow: number; forms30: number;
  calls: number; refused: number; lastCallAt: string | null; quiet: boolean;
}
export interface DashData {
  generatedAt: string;
  scope: { slug: string; name: string; type: string };
  platformView: boolean;
  window: { days: number; from: string; to: string; today: string };
  forms: { today: number; window: number; allTime: number; byDay: { day: string; forms: number; bids: number }[]; byIpo: { symbol: string; name: string; forms: number }[] };
  bids: { live: { today: number; window: number; byStatus: Record<string, number> }; testWindow: number };
  calls: { today: number; refusedToday: number };
  partners: DashPartner[];
  refusals: {
    calls24h: number; refused24h: number; callsWindow: number; refusedWindow: number;
    groups: { kind: RefusalKind; symbol: string | null; reason: string; count24h: number; countWindow: number; lastAt: string; partners: string[] }[];
  };
  inPlay: Record<string, { formsAll: number; formsToday: number; refusedToday: number; series: { kind: string; left: number; size: number } | null }>;
  status: null | {
    logins: { id: string; exchange: string; member: string; pausedAt: string | null; pausedReason: string | null }[];
    subscription: { openIpos: number; newestAsOf: string | null; withoutFigures: string[]; polling: boolean; windowFromMin: number; windowToMin: number };
    alerts: { open: number; critical: number };
    rebuild: { at: string; status: string; detail: string } | null;
  };
  readers: null | { today: { people: number; views: number }; yesterday: { people: number }; liveNow: number; topIpos: { symbol: string; people: number }[]; botHitsToday: number; botLogReadAt: string | null };
  signups: null | { total: number; today: number; window: number; withApplicant: number; profilesWindow: number };
  messages: null | { window: Record<string, { sent: number; failed: number }>; today: Record<string, { sent: number; failed: number }>; lastFailure: { channel: string; at: string; error: string } | null };
  pipeline: null | { waiting: number; changesRequested: number; approved: number; rejected: number; approvedThisMonth: number; partnersApiOn: number; partnersTotal: number };
}
export const fetchDashboard = (slug: string, days = 7) => authed<DashData>(`${API}/admin/dashboard/${slug}?days=${days}`, { method: 'GET' });

/**
 * Not-yet-closed issues whose subscription the poller CANNOT compute — so their
 * bidding days are being discarded right now, permanently.
 *
 * The API decides membership by calling the poller's own `offeredFromIpo()`, so
 * this list and the poller's behaviour cannot disagree. Never re-derive the
 * condition on this side.
 */
export interface SubscriptionReadiness {
  checkedAt: string;
  atRisk: {
    id: string; symbol: string; name: string;
    board: 'mainboard' | 'sme';
    openDate: string | null; closeDate: string | null;
    state: 'open' | 'upcoming';
    /** TRADING days, off the real NSE calendar — a weekend is not a lost day. */
    lostDays: number; daysLeft: number;
    reason: string;
  }[];
  /**
   * Open issues where ONE exchange has stopped updating while the other keeps
   * moving. A different problem from `atRisk`, which is "the poller cannot
   * compute this issue at all" — here it can, and a feed went quiet.
   */
  staleFeeds: {
    id: string; symbol: string; name: string;
    exchange: 'nse' | 'bse';
    stalledMin: number;
    siblingMin: number;
  }[];
}
export const fetchSubscriptionReadiness = () =>
  authed<SubscriptionReadiness>(`${API}/admin/subscription/readiness`, { method: 'GET' });

/** Fetch the report CSV (authenticated) and trigger a browser download. */
export async function downloadReportCsv(slug: string): Promise<void> {
  const res = await fetch(`${API}/admin/reports/${slug}/export`, { headers: { Authorization: `Bearer ${await adminToken()}` } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `investoyard-${slug}-applications.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export interface AuditEntry {
  id: string; at: string; actorMobile?: string; action: string;
  targetType?: string; targetLabel?: string; tenantSlug?: string;
}
export const fetchAudit = () => authed<AuditEntry[]>(`${API}/admin/audit`, { method: 'GET' });

export interface ProviderConfig {
  provider: string; enabled: boolean; exists?: boolean; settings: Record<string, any>; secretKeys: string[];
}
export const fetchProviders = () => authed<ProviderConfig[]>(`${API}/admin/providers`, { method: 'GET' });
export const saveProvider = (
  provider: string,
  body: { enabled?: boolean; settings?: Record<string, any>; secrets?: Record<string, string> },
) => authed<ProviderConfig>(`${API}/admin/providers/${provider}`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

// ── per-tenant (white-label) providers + message templates ──
export const fetchTenantProviders = (slug: string) =>
  authed<ProviderConfig[]>(`${API}/admin/tenants/${slug}/providers`, { method: 'GET' });
export const saveTenantProvider = (
  slug: string, provider: string,
  body: { enabled?: boolean; settings?: Record<string, any>; secrets?: Record<string, string> },
) => authed<ProviderConfig>(`${API}/admin/tenants/${slug}/providers/${provider}`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
/** Clear a tenant's own provider config → re-inherits the platform default. */
export const resetTenantProvider = (slug: string, provider: string) =>
  authed<{ deleted: boolean }>(`${API}/admin/tenants/${slug}/providers/${provider}`, { method: 'DELETE' });
/** Fire a real test SMS/email through the scope's effective config. */
export const testTenantProvider = (slug: string, provider: string, to: string) =>
  authed<{ sent: boolean; dev?: boolean; error?: string }>(`${API}/admin/tenants/${slug}/providers/${provider}/test`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to }),
  });

export interface MessageKeySpec {
  channel: 'sms' | 'email' | 'whatsapp'; key: string; label: string; vars: string[];
  id?: string; description?: string | null; system?: boolean; // present when served from the DB catalog
}
export interface MessageTemplate {
  id: string; tenantId: string; channel: string; key: string; locale: string; enabled: boolean;
  dltTemplateId?: string | null; senderId?: string | null; body?: string | null; subject?: string | null; bodyHtml?: string | null;
}
export const fetchTemplateCatalog = () => authed<{ keys: MessageKeySpec[] }>(`${API}/admin/templates`, { method: 'GET' });

// ── masters: lead managers + registrars ──
export interface MasterRow {
  id: string; name: string; shortCode: string;
  contactPerson?: string | null; mobile?: string | null; email?: string | null; phone?: string | null;
  gstin?: string | null; address1?: string | null; address2?: string | null;
  city?: string | null; state?: string | null; pincode?: string | null;
  allotmentUrl?: string | null; // registrars only
  /** how many IPOs resolve to this row — registrars and lead managers only */
  ipoCount?: number;
  baseType?: string;            // ipo-categories: 'mainboard' | 'sme'
  categoryId?: string | null;   // issue-types → IpoCategoryMaster
  category?: MasterRow | null;  // issue-types (joined)
  allowMultiple?: boolean;      // relationships: repeatable per account
  type?: string | null;         // anchors: Mutual Fund | FPI | Insurance | AIF | Other
  notes?: string | null;        // orgs + anchors
  industries?: string[];        // sectors
  sector?: string | null;       // industries: rolling-up sector name
  // Reporting extras added 2026-09-11.
  sebiRegNo?: string | null;               // orgs
  foundedYear?: number | null;             // orgs
  website?: string | null;                 // orgs + anchors
  linkedin?: string | null;                // orgs
  aumCr?: number | null;                   // anchors
  country?: string | null;                 // anchors
  sebiCode?: string | null;                // anchors
  firstAnchorYear?: number | null;         // anchors
  description?: string | null;             // sectors + ipo-categories + issue-types + relationships
  rank?: number | null;                    // sectors + ipo-categories
  defaultRegulationBasis?: string | null;  // issue-types
  active: boolean;
}
export type MasterKind = 'lead-managers' | 'registrars' | 'sponsor-banks' | 'ipo-categories' | 'issue-types' | 'relationships' | 'upi-handles' | 'anchors' | 'sectors' | 'industries' | 'printers';
export const fetchMaster = (kind: MasterKind) => authed<MasterRow[]>(`${API}/admin/masters/${kind}`, { method: 'GET' });
export const createMaster = (kind: MasterKind, body: Partial<MasterRow>) =>
  authed<MasterRow>(`${API}/admin/masters/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateMaster = (kind: MasterKind, id: string, body: Partial<MasterRow>) =>
  authed<MasterRow>(`${API}/admin/masters/${kind}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const deleteMaster = (kind: MasterKind, id: string) =>
  authed<{ deleted: boolean; name: string }>(`${API}/admin/masters/${kind}/${id}`, { method: 'DELETE' });

/** Platform oversight: per-white-label-partner integration status. */
/** One row of the integrations overview. `whitelabel` distinguishes a partner
    sending under their OWN brand from one sending under ours — the list has
    carried both since the provider gate was relaxed. */
export interface IntegrationStatus { slug: string; name: string; code?: string; whitelabel?: boolean; providers: string[]; templates: string[] }
export const fetchIntegrationsOverview = () => authed<IntegrationStatus[]>(`${API}/admin/integrations/overview`, { method: 'GET' });
export const fetchTenantTemplates = (slug: string) =>
  authed<MessageTemplate[]>(`${API}/admin/tenants/${slug}/templates`, { method: 'GET' });
export const saveTenantTemplate = (slug: string, body: Partial<MessageTemplate> & { channel: string; key: string }) =>
  authed<MessageTemplate>(`${API}/admin/tenants/${slug}/templates`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
/** Remove a template row: tenant override → re-inherits platform; platform → drops that locale variant. */
/** The platform's content for a template key/locale — powers 'Copy from platform'. */
export const fetchPlatformTemplate = (channel: string, key: string, locale = 'en') =>
  authed<MessageTemplate | null>(`${API}/admin/templates/resolve?channel=${encodeURIComponent(channel)}&key=${encodeURIComponent(key)}&locale=${encodeURIComponent(locale)}`, { method: 'GET' });
export const deleteTenantTemplate = (slug: string, q: { channel: string; key: string; locale?: string }) =>
  authed<{ deleted: boolean }>(
    `${API}/admin/tenants/${slug}/templates?channel=${encodeURIComponent(q.channel)}&key=${encodeURIComponent(q.key)}&locale=${encodeURIComponent(q.locale ?? 'en')}`,
    { method: 'DELETE' },
  );

// ── message-type catalog CRUD (platform admin) ──
export const createMessageType = (body: { channel: string; key: string; label: string; description?: string; vars?: string[] }) =>
  authed<MessageKeySpec>(`${API}/admin/templates/types`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateMessageType = (id: string, body: { label?: string; description?: string; vars?: string[] }) =>
  authed<MessageKeySpec>(`${API}/admin/templates/types/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const deleteMessageType = (id: string) =>
  authed<{ deleted: boolean }>(`${API}/admin/templates/types/${id}`, { method: 'DELETE' });

export interface SystemStatus {
  database: 'up' | 'down'; redis: 'up' | 'down' | 'disabled';
  queue: string; sms: string; vault: string; node: string; uptimeSec: number;
}
export const fetchStatus = () => authed<SystemStatus>(`${API}/admin/status`, { method: 'GET' });

export interface RailCred {
  id: string; exchange: 'NSE_EIPO' | 'BSE_IBBS'; memberName: string; memberType: string;
  loginId: string; memberCode: string; subBrokerCode?: string; baseUrl: string;
  env: 'live' | 'uat'; active: boolean; subscriptionUse?: boolean; passwordSet: boolean; ibbsIdSet: boolean; checksumKeySet?: boolean;
  /** Set by the system when the exchange rejected this login (2026-11-23): nothing uses it until a new password works. */
  pausedAt?: string | null; pausedReason?: string | null;
}
export const fetchRails = () => authed<RailCred[]>(`${API}/admin/rails`, { method: 'GET' });
export const createRail = (body: any) =>
  authed<{ id: string }>(`${API}/admin/rails`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateRail = (id: string, body: any) =>
  authed<{ updated: boolean; resumed?: boolean; note?: string }>(`${API}/admin/rails/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const deleteRail = (id: string) =>
  authed<{ deleted: boolean; memberName: string }>(`${API}/admin/rails/${id}`, { method: 'DELETE' });
export type RailTestOutcome = 'connected' | 'rejected' | 'unreachable' | 'incomplete' | 'invalid_secret';
export interface RailTestResult {
  ok: boolean;
  outcome: RailTestOutcome;
  note: string;
  /** First few chars of the session token when `outcome === 'connected'`. */
  tokenPreview?: string;
  /** Human-readable ms round-trip when the adapter returned a timing. */
  durationMs?: number;
}
export const testRail = (id: string) =>
  authed<RailTestResult>(`${API}/admin/rails/${id}/test`, { method: 'POST' });
/** Resume a paused login — the server tests it first and stays paused if it is still refused. */
export const resumeRail = (id: string) =>
  authed<{ resumed: boolean; note: string }>(`${API}/admin/rails/${id}/resume`, { method: 'POST' });
/** Run a live NSE subscription sweep now (all open IPOs). */
export const pollSubscription = () =>
  authed<{ open: number; updated: number; reason?: string }>(`${API}/admin/rails/subscription/poll`, { method: 'POST' });
/** Refresh one IPO's subscription now. */
export const pollSubscriptionIpo = (ipoId: string) =>
  authed<{ ok: boolean; changed?: boolean; reason?: string }>(`${API}/admin/rails/subscription/poll/${ipoId}`, { method: 'POST' });
export interface AllotmentImportResult { ipo: string; lines: number; updated: number; notFound: string[]; errors: string[] }
export const importAllotments = (symbol: string, csv: string) =>
  authed<AllotmentImportResult>(`${API}/admin/allotments/${symbol}/import`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv }),
  });
export const recordAllotment = (id: string, allottedLots: number) =>
  authed<any>(`${API}/applications/${id}/allotment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ allottedLots }) });

export const fetchIpos = () => fetch(`${API}/ipos`).then(j<AdminIpo[]>);
export const createIpo = (body: IpoWrite) =>
  authed<AdminIpo>(`${API}/ipos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const updateIpo = (id: string, body: IpoWrite) =>
  authed<AdminIpo>(`${API}/ipos/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
/** IPO Operations quick controls — server merges into `extra`, nothing else touched. */
export interface IpoOps { startBid?: boolean; startPrint?: boolean; autoPollSubscription?: boolean; bidMember?: string }
export const updateIpoOps = (id: string, body: IpoOps) =>
  authed<{ id: string; startBid: boolean; startPrint: boolean; autoPollSubscription: boolean; bidMember: string | null }>(
    `${API}/ipos/${id}/ops`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/* -------------------------------------------------- admin: registrar allotment imports */
export interface AllotmentImportRow {
  id: string; ipoId: string; fileName: string; fileSize: number; format: string;
  status: 'processing' | 'done' | 'failed'; stage?: string | null;
  totalRows: number; imported: number; allotted: number; matched: number;
  error?: string | null; createdAt: string; finishedAt?: string | null;
  /** Rows carrying this importId, so the UI can disable per-file delete
   *  instead of letting it 400. 0 on every import from before 2026-10-27. */
  trackedRows?: number;
}
export interface AllotmentRecordRow {
  id: number; applicationNo: string; pan: string; dpClientId?: string | null;
  category?: string | null; name?: string | null; appliedShares: number; amount: number;
  allottedShares: number; allottedAmount: number; refundAmount: number; reason?: string | null;
  /** Trading member / broker as the registrar names it. Null on every row
   *  imported before 2026-10-13 — only a re-import can fill it. */
  tmName?: string | null;
}
/**
 * Download a CSV from a GET route, through the Authorization header.
 *
 * IT HAS TO BE A FETCH RATHER THAN A PLAIN LINK, and that is not a style
 * choice. These routes sit behind `@UseGuards(JwtAuthGuard, PermissionsGuard)`
 * and that guard reads `Authorization: Bearer` and nothing else - no cookie,
 * no query-string token. An <a href> cannot send a header, so it answers 401
 * "Missing token"; this page's Export button did exactly that, measured over
 * loopback, for as long as it has existed. Every other CSV export in the admin
 * already does it this way.
 *
 * The cost is that the body lands in a blob rather than streaming to disk, so a
 * million-row export is held in memory for a moment. That is the trade against
 * delivering nothing at all; a signed one-time download URL is the way to get
 * the streaming back, and it is not built.
 */
async function downloadCsv(url: string, filename: string) {
  const token = await adminToken();
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const e = await res.json().catch(() => ({} as any));
    throw new Error((e as any).message || `${res.status} ${res.statusText}`);
  }
  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(href);
}

/** The list's Export button - the SAME query the table is showing, so the file
 *  is the rows on screen rather than a second reading of the filters. */
export const exportAllotmentRecordsCsv = (q: AllotmentRecordQuery, symbol: string) =>
  downloadCsv(
    `${API}/admin/allotment/records.csv?${qstr(q)}`,
    `${symbol || 'allotment'}-records-${new Date().toISOString().slice(0, 10)}.csv`,
  );

/** The download URL for the Range tab's "Export series" button - ONE LINE PER
 *  APPLICATION NUMBER in the range, matched or not, with the match stats
 *  closing the file. A different question from the Export beside it, which
 *  sends the rows that matched and says nothing about the numbers that did
 *  not; hence a second button rather than a mode of the first. A plain link,
 *  never a fetch, for the same reason - it streams. */
export const exportAllotmentSeriesCsv = (
  q: { ipoId: string; appFrom?: string; appTo?: string; appNoMode?: AppNoMode },
  symbol: string,
) =>
  downloadCsv(
    `${API}/admin/allotment/series.csv?${qstr(q)}`,
    `${symbol || 'allotment'}-series-${(q.appFrom ?? '').replace(/[^A-Za-z0-9]/g, '')}`
    + `-to-${(q.appTo ?? '').replace(/[^A-Za-z0-9]/g, '')}.csv`,
  );

export interface AllotmentArchiveInfo { fileName: string; rows: number; fileSize: number; createdAt: string }
export interface AllotmentSummary {
  total: number; allotted: number; notAllotted: number;
  archive?: AllotmentArchiveInfo | null; lastImport?: AllotmentImportRow | null;
}

/** Upload a registrar allottee file (DBF/XLSB/XLSX/CSV, <=120 MB) with progress. */
export function uploadAllotmentFile(ipoId: string, file: File, onProgress?: (pct: number) => void): Promise<AllotmentImportRow> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API}/admin/allotment/imports`);
    xhr.setRequestHeader('Authorization', `Bearer ${getOperatorToken()}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let body: any = {};
      try { body = JSON.parse(xhr.responseText || '{}'); } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new Error(Array.isArray(body?.message) ? body.message.join(', ') : body?.message || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed - network error.'));
    const fd = new FormData();
    fd.append('ipoId', ipoId);
    fd.append('file', file);
    xhr.send(fd);
  });
}
export const fetchAllotmentImports = (ipoId?: string) =>
  authed<AllotmentImportRow[]>(`${API}/admin/allotment/imports${ipoId ? `?ipoId=${ipoId}` : ''}`, { method: 'GET' });
export const fetchAllotmentImport = (id: string) =>
  authed<AllotmentImportRow>(`${API}/admin/allotment/imports/${id}`, { method: 'GET' });
export const fetchAllotmentSummary = (ipoId: string) =>
  authed<AllotmentSummary>(`${API}/admin/allotment/summary?ipoId=${ipoId}`, { method: 'GET' });
/** The allotment-record search answer. NAMED, because the page holds it in
 *  state and an inline shape in both places means a new field has to be added
 *  twice or the screen simply cannot see it. */
export interface AllotmentRecordPage {
  total: number;
  page: number;
  pageSize: number;
  /** How many application numbers the range COVERS, so the screen can say
   *  "8,240 of 10,000". Null when there is no range, or when the span cannot
   *  be stated - a Groww hex tail has no count. */
  rangeSpan: number | null;
  /** The ends the server actually READ, and whether it had to re-pad them
   *  because the numbers were written without their leading zeros. */
  rangeFrom?: string;
  rangeTo?: string;
  rangeNormalised?: boolean;
  rows: AllotmentRecordRow[];
}
export const searchAllotmentRecords = (q: AllotmentRecordQuery & { page?: number }) =>
  authed<AllotmentRecordPage>(`${API}/admin/allotment/records?${qstr(q)}`, { method: 'GET' });
export const archiveAllotment = (ipoId: string) =>
  authed<AllotmentArchiveInfo | null>(`${API}/admin/allotment/archive/${ipoId}`, { method: 'POST' });
/**
 * Everything the allotment list can be filtered by — ONE shape for the table
 * and for the Export link, so a download is the rows on screen rather than a
 * second reading of the filters.
 *
 * `appFrom`/`appTo` are a RANGE; `appNo` + `appNoMode` a single typed number.
 * They are mutually exclusive and the server lets the range win.
 */
export type AllotmentRecordQuery = {
  ipoId: string;
  pan?: string;
  appNo?: string;
  appNoMode?: AppNoMode;
  appFrom?: string;
  appTo?: string;
  amountOp?: string;
  amount?: number | string;
  amountField?: string;
  status?: string;
}

/** One application number found in bulk, named as the registrar names its
 *  columns. FLAT — unlike the PAN report there is nothing to pivot, because an
 *  application number is unique per IPO. */
export interface AppNoSummaryRow {
  applicationNo: string;
  pan: string;
  name: string | null;
  bidCatg: string | null;
  tmName: string | null;
  sharesApplied: number;
  amountPaid: number;
  sharesAllotted: number;
  amountAllotted: number;
  amountRefunded: number;
  applnStatus: PanStatus;
  reasonForRejection: string | null;
  /** Which pasted term brought this row back. Only interesting for Starts with
   *  and Contains, where a row need not look like what was typed. */
  matchedTerm: string;
}
export interface AppNoSummary {
  symbol: string;
  name: string;
  mode: AppNoMode;
  /** numbers actually looked up, after dedupe */
  requested: number;
  /** pasted, but this registrar file has no row for them */
  notFound: string[];
  /** More rows matched than were returned. Only reachable from Starts with or
   *  Contains, where one term can match many rows — 'GROWW' alone matches 48
   *  lakh. A partial result says so rather than being quietly cut. */
  truncated: boolean;
  rowMax: number;
  rows: AppNoSummaryRow[];
}

/**
 * Bulk lookup by application number, scoped to one IPO.
 *
 * POST for the same two reasons as the PAN list: thousands of values do not
 * belong in a query string, and a pasted column is not something to leave
 * sitting in an access log.
 */
export const appNoSummary = (ipoId: string, appNos: string, mode: AppNoMode) =>
  authed<AppNoSummary>(`${API}/admin/allotment/app-no-summary`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ipoId, appNos, mode }),
  });

/** The same rows as a file. A POST, so it cannot be a plain <a href> like the
 *  record export — the list is the request body. */
export async function exportAppNoSummaryCsv(ipoId: string, appNos: string, mode: AppNoMode, symbol: string) {
  const token = await adminToken();
  const res = await fetch(`${API}/admin/allotment/app-no-summary.csv`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ipoId, appNos, mode }),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({} as any));
    throw new Error((e as any).message || `${res.status} ${res.statusText}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${symbol}-application-nos.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/** The registrar's own three outcomes, in the operator's reading order. */
export type PanStatus = 'ALLOTTED' | 'NOT ALLOTTED' | 'REJECTED';
/** One application under one PAN, named as the registrar names its columns —
 *  every one of these seven was confirmed verbatim against the header row
 *  stored on `AllotmentImport.headers`. */
export interface PanSummaryRecord {
  applicationNo: string;
  bidCatg: string | null;
  sharesApplied: number;
  amountPaid: number;
  sharesAllotted: number;
  applnStatus: PanStatus;
  reasonForRejection: string | null;
}
export interface PanSummary {
  symbol: string;
  name: string;
  /** valid PANs actually looked up, after dedupe */
  requested: number;
  /** pasted but not a PAN — reported rather than dropped, because a typo is the
   *  likeliest reason a PAN "is not in the file" */
  invalid: string[];
  /** valid, but this registrar file has no row for them */
  notFound: string[];
  /** the widest PAN in the result — how many column blocks the table needs */
  maxRecords: number;
  rows: { pan: string; records: PanSummaryRecord[]; counts: { allotted: number; notAllotted: number; rejected: number } }[];
}
/**
 * Bulk PAN lookup, pivoted to one line per PAN, scoped to one IPO.
 *
 * POST rather than GET: 5,000 PANs do not belong in a query string, and a PAN
 * list is not something to leave sitting in an access log.
 */
export const panSummary = (ipoId: string, pans: string) =>
  authed<PanSummary>(`${API}/admin/allotment/pan-summary`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ipoId, pans }),
  });
export const PAN_SUMMARY_MAX = 5000;
/**
 * The same pivot as a file. A POST, so it cannot be a plain <a href> like the
 * record export - the PAN list is the request body. Mirrors
 * exportPartnerApiPrintsCsv, which is the existing admin CSV pattern.
 */
export async function exportPanSummaryCsv(ipoId: string, pans: string, symbol: string) {
  const token = await adminToken();
  const res = await fetch(`${API}/admin/allotment/pan-summary.csv`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ipoId, pans }),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({} as any));
    throw new Error((e as any).message || `${res.status} ${res.statusText}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${symbol}-pan-summary.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
export const restoreAllotment = (ipoId: string) =>
  authed<{ restored: number }>(`${API}/admin/allotment/restore/${ipoId}`, { method: 'POST' });
/**
 * Delete ONE uploaded file and the rows it inserted.
 *
 * Refuses server-side for a file imported before per-file tracking
 * (2026-10-27), whose rows carry no importId and cannot be told from their
 * siblings — the error names `deleteAllotmentRecords` instead. Matched
 * applications and the gz archive are deliberately left alone.
 */
export const deleteAllotmentImport = (id: string) =>
  authed<{ deleted: number; fileName: string; matchedApplicationsLeftAlone: number }>(
    `${API}/admin/allotment/imports/${id}`, { method: 'DELETE' });
/** Delete EVERY allotment record for an IPO plus its import rows — the only
 *  delete that reaches rows imported before per-file tracking. */
export const deleteAllotmentRecords = (ipoId: string) =>
  authed<{ deleted: number; imports: number; symbol: string }>(
    `${API}/admin/allotment/records/${ipoId}`, { method: 'DELETE' });

/* -------------------------------------------------- admin: IPO catalog import (Excel) */
export interface IpoImportPreview {
  id: string; fileName: string; createdAt: string;
  counts: {
    parsed: number; toCreate: number; skippedExisting: number; invalid: number;
    financials: number; anchors: number; peers: number; buybacks: number; ofs: number;
  };
  sample: { row: number; symbol: string; name: string; type: string; openDate?: string; issueSizeCr?: number }[];
  skipped: { row: number; symbol: string; reason: string }[];
  invalid: { row: number; symbol?: string; errors: string[] }[];
  parked: string[];
}

/** Upload the filled data-entry workbook. Validates only - nothing is written yet. */
export function uploadIpoWorkbook(file: File, onProgress?: (pct: number) => void): Promise<IpoImportPreview> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API}/admin/ipo-import`);
    xhr.setRequestHeader('Authorization', `Bearer ${getOperatorToken()}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let body: any = {};
      try { body = JSON.parse(xhr.responseText || '{}'); } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new Error(Array.isArray(body?.message) ? body.message.join(', ') : body?.message || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed - network error.'));
    const fd = new FormData();
    fd.append('file', file);
    xhr.send(fd);
  });
}
export const commitIpoImport = (id: string) =>
  authed<{ created: number; financials: number; anchors: number; peers: number }>(
    `${API}/admin/ipo-import/commit/${id}`, { method: 'POST' });
export const fetchIpoImportPending = () =>
  authed<{ catalogOnly: number }>(`${API}/admin/ipo-import/pending`, { method: 'GET' });
/** Undo an import: removes hidden, never-published rows that carry no activity. */
export const deleteImportedIpos = () =>
  authed<{ deleted: number; kept: number }>(`${API}/admin/ipo-import/delete-imported`, { method: 'POST' });
export const publishImportedIpos = (symbols: string[], published = true) =>
  authed<{ updated: number }>(`${API}/admin/ipo-import/publish`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbols, published }),
  });
/** Admin catalog view includes bulk-imported rows; the public site never does. */
export const fetchAllIpos = () => fetch(`${API}/ipos?all=1&limit=2000`).then(j<AdminIpo[]>);
/* LIGHT LISTS (2026-11-23): the same rows without detail-page prose and the hourly
   log — about 40% of the 2.9 MB full list. For screens that only LIST IPOs; anything
   that saves an IPO loads the full record first. */
export const fetchAllIposLight = () => fetch(`${API}/ipos?all=1&limit=2000&view=light`).then(j<AdminIpo[]>);
export const fetchIposLight = () => fetch(`${API}/ipos?limit=2000&view=light`).then(j<AdminIpo[]>);
/** Live, upcoming and closed in the last `days` days. */
export const fetchRecentIpos = (days = 30) => fetch(`${API}/ipos?view=light&recentDays=${days}`).then(j<AdminIpo[]>);
/** Find IPOs by symbol or name — for the search box on IPO Operations. */
export const searchIpos = (q: string, limit = 20) => fetch(`${API}/ipos?view=light&limit=${limit}&q=${encodeURIComponent(q)}`).then(j<AdminIpo[]>);

/* -------------------------------------------------- admin: GMP log + contributors */
export interface GmpLogRow {
  id: string; symbol?: string; name?: string; value: number;
  source?: string | null; by?: string | null; byId?: string | null; at: string;
}
export interface GmpContributorRow {
  id: string; userId: string; active: boolean; note?: string | null;
  createdAt: string; name?: string | null; mobile?: string | null;
}
export const fetchGmpLog = (limit = 100) =>
  authed<GmpLogRow[]>(`${API}/admin/gmp/log?limit=${limit}`, { method: 'GET' });
export const fetchGmpContributors = () =>
  authed<GmpContributorRow[]>(`${API}/admin/gmp/contributors`, { method: 'GET' });
export const addGmpContributor = (mobile: string, note?: string) =>
  authed<{ added: boolean }>(`${API}/admin/gmp/contributors`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, note }),
  });
export const removeGmpContributor = (id: string) =>
  authed<{ removed: boolean }>(`${API}/admin/gmp/contributors/${id}`, { method: 'DELETE' });

/* -------------------------------------------------- admin: partner applications */
export interface PartnerApplicationRow {
  id: string; status: 'submitted' | 'changes_requested' | 'approved' | 'rejected';
  kind: string; legalName: string; contactName: string; mobile: string; email: string;
  city?: string | null; state?: string | null; entityType?: string | null;
  createdAt: string; reviewedAt?: string | null; tenantId?: string | null;
}
export interface PartnerApplicationDetail extends PartnerApplicationRow {
  pan?: string | null; gstin?: string | null; sebiRegNo?: string | null; arn?: string | null;
  notes?: string | null; documents: { type: string; url: string; name?: string }[];
  reviewNote?: string | null; inviteToken?: string | null; activatedAt?: string | null;
}
export const fetchPartnerApplications = (status = 'submitted') =>
  authed<PartnerApplicationRow[]>(`${API}/admin/partner-applications?status=${status}`, { method: 'GET' });
export const fetchPartnerApplication = (id: string) =>
  authed<PartnerApplicationDetail>(`${API}/admin/partner-applications/${id}`, { method: 'GET' });
export const approvePartnerApplication = (id: string, body: { kind?: string; slug?: string; parentSlug?: string; baseUrl?: string; adminName?: string }) =>
  authed<{ ok: boolean; slug: string; code: string | null; username: string; activationLink: string; emailSent: boolean; emailDev: boolean }>(
    `${API}/admin/partner-applications/${id}/approve`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const requestPartnerChanges = (id: string, note: string) =>
  authed<{ ok: boolean }>(`${API}/admin/partner-applications/${id}/changes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) });
export const rejectPartnerApplication = (id: string, note: string) =>
  authed<{ ok: boolean }>(`${API}/admin/partner-applications/${id}/reject`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) });
/** Re-send the welcome/activation email for an approved application whose
 *  link the applicant lost. Regenerates the token, so any previous link dies. */
export const resendPartnerActivation = (id: string, baseUrl?: string) =>
  authed<{ ok: boolean; activationLink: string; emailSent: boolean; emailDev: boolean }>(
    `${API}/admin/partner-applications/${id}/resend-activation`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl }) });

/* -------------------------------------------------- message delivery log */
export interface MessageLogRow {
  id: string; channel: string; templateKey?: string | null;
  recipient: string; recipientLast4?: string | null;
  subject?: string | null; preview?: string | null;
  status: 'sent' | 'failed' | 'dev'; provider?: string | null;
  error?: string | null; isTest: boolean; createdAt: string;
}
export const fetchMessageLog = (f: { channel?: string; status?: string; q?: string; limit?: number; offset?: number } = {}) => {
  const p = new URLSearchParams();
  if (f.channel && f.channel !== 'all') p.set('channel', f.channel);
  if (f.status && f.status !== 'all') p.set('status', f.status);
  if (f.q) p.set('q', f.q);
  p.set('limit', String(f.limit ?? 150));
  if (f.offset) p.set('offset', String(f.offset));
  return authed<{ total: number; rows: MessageLogRow[] }>(`${API}/admin/message-log?${p}`, { method: 'GET' });
};
/** Send one template to a named recipient; returns the provider's answer AND the rendered body. */
export const sendTemplateTest = (body: { channel: string; key: string; to: string; tenantId?: string }) =>
  authed<{ sent: boolean; dev?: boolean; error?: string; rendered?: string; subject?: string; dltTemplateId?: string | null; senderId?: string | null }>(
    `${API}/admin/templates/test`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  );

/* ── GMP feed: link an IPO to its upstream row, then preview / run a sync ──
   `preview` writes NOTHING — it reports what a sync would change and which
   suggestions are still waiting on a human. Suggestions are never applied on
   their own: the wrong company's GMP on an IPO is worse than none. */
export interface GmpFeedChange {
  symbol: string; from: string; filled: string[];
  gmp?: number; skippedManual?: boolean;
}
export interface GmpFeedSuggestion {
  status?: string; gmpPct?: number | null;
  symbol: string; ourName: string; theirName: string;
  sourceId: string; gmp: number | null; datesAgree: boolean;
}
export interface GmpFeedLink {
  /** the feed's own lifecycle stage: Upcoming | Open | Closing today | Closed | Listing pending | Listed */
  status?: string; gmpPct?: number | null;
  symbol: string; ourName: string; theirName: string;
  sourceId: string; gmp: number | null; autoGmp: boolean;
}
export interface GmpFeedReport {
  dryRun: boolean; fetched: number;
  changes: GmpFeedChange[]; linked: GmpFeedLink[];
  suggestions: GmpFeedSuggestion[]; unmatched: string[];
}
export const fetchGmpFeedPreview = () =>
  authed<GmpFeedReport>(`${API}/admin/gmp-feed/preview`, { method: 'GET' });
export const runGmpFeedSync = () =>
  authed<GmpFeedReport>(`${API}/admin/gmp-feed/sync`, { method: 'POST' });
export const linkGmpFeed = (symbol: string, sourceId: string | null) =>
  authed<{ ok: boolean; symbol?: string; sourceId?: string | null; error?: string }>(
    `${API}/admin/gmp-feed/link?symbol=${encodeURIComponent(symbol)}${sourceId ? `&sourceId=${encodeURIComponent(sourceId)}` : ''}`,
    { method: 'POST' },
  );

/** The GMP feed's source URL — operator-editable so a changed upstream report
 *  is a settings edit rather than a deploy. */
export const fetchGmpFeedConfig = () =>
  authed<{ url: string | null; usingDefault: boolean }>(`${API}/admin/gmp-feed/config`, { method: 'GET' });
export const saveGmpFeedConfig = (url: string) =>
  authed<{ url: string | null }>(`${API}/admin/gmp-feed/config`, {
    // authed() does not set a content type; without this Nest never parses the
    // body and the save would silently clear the URL instead of storing it
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });

/* ── masters: bulk upload ────────────────────────────────────────────────── */

export interface MasterBulkRow { row: number; data: Record<string, any> }
export interface MasterBulkPreview {
  columns: string[];
  counts: { parsed: number; toCreate: number; skipped: number; invalid: number };
  toCreate: MasterBulkRow[];
  skipped: { row: number; key: string; reason: string }[];
  invalid: { row: number; errors: string[] }[];
}

/** Step 1 — upload and validate. Writes nothing. */
export async function parseMasterBulk(kind: MasterKind, file: File): Promise<MasterBulkPreview> {
  const fd = new FormData();
  fd.append('file', file);
  // no Content-Type header: the browser must set the multipart boundary itself
  const res = await fetch(`${API}/admin/masters/${kind}/bulk/parse`, {
    method: 'POST', headers: { Authorization: `Bearer ${await adminToken()}` }, body: fd,
  });
  return j<MasterBulkPreview>(res);
}

/** Step 2 — write the rows the operator just approved. */
export const commitMasterBulk = (kind: MasterKind, rows: MasterBulkRow[]) =>
  authed<{ created: number; skipped: number; failed: { key: string; error: string }[] }>(
    `${API}/admin/masters/${kind}/bulk`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) },
  );

/** The blank template. Auth-guarded, so it is fetched and saved rather than linked. */
export async function downloadMasterTemplate(kind: MasterKind): Promise<void> {
  const res = await fetch(`${API}/admin/masters/${kind}/bulk/template`, {
    headers: { Authorization: `Bearer ${await adminToken()}` },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = `${kind}-template.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/** Pull live GMP now — appends a timestamped reading per linked IPO. */
export const refreshGmpFeed = () =>
  authed<GmpFeedReport>(`${API}/admin/gmp-feed/refresh-gmp`, { method: 'POST' });

/* ── catalog UPDATE: fill gaps on IPOs that already exist ─────────────────── */

export interface CatalogCellChange { symbol: string; field: string; from: string; to: string }
export interface CatalogUpdatePreview {
  id: string;
  counts: { rows: number; matched: number; unknown: number; fills: number; conflicts: number; ipos: number };
  fillsByField: { field: string; count: number }[];
  fillSample: CatalogCellChange[];
  conflicts: CatalogCellChange[];
  unknown: string[];
}

/** Step 1 — diff the reviewed workbook against the catalog. Writes nothing. */
export async function previewCatalogUpdate(file: File): Promise<CatalogUpdatePreview> {
  const fd = new FormData();
  fd.append('file', file);
  // no Content-Type: the browser must set the multipart boundary itself
  const res = await fetch(`${API}/admin/ipo-import/update/preview`, {
    method: 'POST', headers: { Authorization: `Bearer ${await adminToken()}` }, body: fd,
  });
  return j<CatalogUpdatePreview>(res);
}

/** Step 2 — apply every fill plus the approved conflicts, keyed "SYMBOL|Field". */
export const commitCatalogUpdate = (id: string, approve: string[]) =>
  authed<{ ipos: number; cells: number; skippedConflicts: number; failed: { symbol: string; error: string }[] }>(
    `${API}/admin/ipo-import/update/commit/${id}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve }) },
  );

/* ── Bidding Report ─────────────────────────────────────────────────────── */

export interface BidRow {
  id: string;
  appNo: string | null;
  name: string;
  pan: string;
  demat: string | null;
  depository: string | null;
  qty: number;
  price: number | null;
  atCutoff: boolean;
  rejection: string | null;
  upiStatus: string | null;
  upiStatusAt: string | null;
  bidNumber: string | null;
  status: string;
  category: string;
  rail: string | null;
  ipoSymbol: string | null;
  ipoName: string | null;
  member: string | null;
  memberCode: string | null;
  /** the newest ledger operation — what the action buttons may do next */
  lastOp: { action: string; state: string; reason: string | null; at: string } | null;
  createdAt: string;
}

export interface BidReportFilters {
  ipoId?: string; memberCredentialId?: string; status?: string; category?: string;
  rail?: string; from?: string; to?: string; q?: string;
  sort?: string; dir?: 'asc' | 'desc'; page?: number; per?: number;
}

export const fetchBidReport = (f: BidReportFilters = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') p.set(k, String(v));
  const qs = p.toString();
  return authed<{ total: number; page: number; per: number; pages: number; rows: BidRow[] }>(
    `${API}/admin/bidding/report${qs ? `?${qs}` : ''}`, { method: 'GET' });
};

export const fetchBidFacets = () =>
  authed<{
    ipos: { id: string; symbol: string; name: string }[];
    members: { id: string; label: string; exchange: string }[];
    statuses: { value: string; count: number }[];
    categories: { value: string; count: number }[];
  }>(`${API}/admin/bidding/facets`, { method: 'GET' });

/** Revise a bid's quantity. The server enforces the ICDR direction rule. */
export const editBid = (id: string, qty: number, price?: number) =>
  authed<{ ok: boolean; operationId: string; state: string; qty: number }>(
    `${API}/admin/bidding/${id}/edit`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ qty, price }) },
  );

/**
 * Withdraw a bid. Refused for HNI/QIB once the bid is at the exchange.
 *
 * Sends an explicit `{}` rather than no body at all: IIS answers a POST with no
 * Content-Length with a 411 before the request ever reaches Nest, which would
 * surface as a mystery failure that only happens in production. Verified
 * against the live server — no body 411, `{}` 401.
 */
export const cancelBid = (id: string) =>
  authed<{ ok: boolean; operationId: string; state: string }>(
    `${API}/admin/bidding/${id}/cancel`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  );

/**
 * Pull the exchange's latest status for ONE bid, immediately. Returns the
 * refreshed values so the row can update without reloading the whole
 * page. A refresh with no exchange record yet is not an error — the
 * server returns the current stored values with `refreshedAt` stamped.
 */
export const refreshBid = (id: string) =>
  authed<{
    applicationId: string;
    status: string;
    reason: string | null;
    amountBlocked: number | null;
    upiStatusText: string | null;
    refreshedAt: string;
  }>(`${API}/admin/bidding/${id}/refresh`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });

/**
 * Rebid — cancel this bid and create a replacement, in one transaction.
 * `qty` and `price` are optional; omit either to keep the current value.
 * Refused for HNI/QIB once the bid is at the exchange (same rule as cancel).
 * Returns both new IDs — the cancelled application (old) and the fresh one.
 */
export const rebidBid = (id: string, qty?: number, price?: number) =>
  authed<{ ok: boolean; cancelledId: string; createdId: string; operationIds: string[] }>(
    `${API}/admin/bidding/${id}/rebid`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ qty, price }) },
  );

/* ── Bidding Summary — the operations matrix (IPO × member × exchange). */

export interface BidSummaryCounts {
  bidDone: number; bidPending: number; bidFailed: number;
  modifyDone: number; modifyPending: number; modifyFailed: number;
  cancelDone: number; cancelPending: number; cancelFailed: number;
  total: number;
}
export interface BidSummaryRow {
  ipoId: string; ipoSymbol: string; ipoName: string;
  memberCredentialId: string | null;
  memberCode: string;      // "BYFILE" for unposted (no member resolved yet)
  memberName: string;
  exchange: string | null; // "NSE_EIPO" | "BSE_IBBS" | null
  counts: BidSummaryCounts;
}
export interface BidSummaryFilters {
  ipoId?: string; memberCredentialId?: string; exchange?: string;
  from?: string; to?: string;
}
export const fetchBidSummary = (f: BidSummaryFilters = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') p.set(k, String(v));
  const qs = p.toString();
  return authed<{ rows: BidSummaryRow[]; totals: BidSummaryCounts }>(
    `${API}/admin/bidding/summary${qs ? `?${qs}` : ''}`, { method: 'GET' });
};
export const fetchBidSummaryFacets = () =>
  authed<{
    ipos: { id: string; symbol: string; name: string }[];
    members: { id: string; label: string; exchange: string }[];
    exchanges: { value: string; label: string }[];
  }>(`${API}/admin/bidding/summary/facets`, { method: 'GET' });

/* ── NSE PREANCHOR parser ────────────────────────────────────────────────
   Uploads the exchange's Security Parameters PDF, returns the extracted
   fields for the IPO form to review before writing. The endpoint is read-
   only — nothing is persisted here. Written to the catalog only when the
   operator hits Save on the entry form. */

/** One extracted name that may or may not resolve to a master row. */
export interface ResolvedName {
  name: string;
  master?: { id: string; name: string };
}

export interface ParsedPreanchor {
  symbol?: string;
  name?: string;
  faceValue?: number;
  /** Mainboard / SME — read from the doc title's "(Mainboard)" or "(SME)". */
  type?: 'mainboard' | 'sme';
  /** Dual-listing for Mainboard; NSE-only for NSE-Emerge SME. */
  exNse?: boolean;
  exBse?: boolean;
  issueSizeCr?: number;
  freshIssueCr?: number;
  ofsCr?: number;
  priceBandMin?: number;
  priceBandMax?: number;
  lotSize?: number;
  tickSize?: number;
  /** enriched by the endpoint into a ResolvedName — see match() in the API */
  registrar?: ResolvedName;
  leadManagers?: ResolvedName[];
  sponsorBank?: string;
  openDate?: string;
  closeDate?: string;
  qibCloseDate?: string;
  upiMandateCutoff?: string;
  /** computed T+3 estimates — the IPO Note parser overwrites with exact dates */
  allotmentDate?: string;
  refundDate?: string;
  dematDate?: string;
  listingDate?: string;
  /** reservation share counts at the LOWER band (as PREANCHOR itself notes) */
  reservation?: { qib?: number; hni?: number; hni2?: number; retail?: number; total?: number };
  subCategories?: string;
  upiSubCategories?: string;
  _raw?: { warnings: string[] };
}

export const parsePreanchor = async (file: File): Promise<ParsedPreanchor> => {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API}/admin/ipo-import/parse/preanchor`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await adminToken()}` },
    body: fd,
  });
  const body = await res.text();
  if (!res.ok) {
    let msg = `${res.status}`;
    try { const j = JSON.parse(body); msg = Array.isArray(j.message) ? j.message.join(', ') : j.message ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return body ? JSON.parse(body) : {};
};

export interface ParsedAnchorInvestor {
  name: string; shares: number; pct: number; price: number; amount: number;
  /** Master-matched canonical when the parsed name resolves to a row in
   *  the Anchor Investors master (aliases + normalisation handled by
   *  the shared `resolveMaster`). Undefined for free-text passes-through. */
  master?: { id: string; name: string };
}
export interface ParsedAnchor {
  totalShares?: number;
  allocationPrice?: number;
  /** ISO date the anchor investors bid — usually the trading day BEFORE
   *  the issue opens. Set when the intimation letter's header states it;
   *  the form falls back to openDate − 1 business day otherwise. */
  anchorDate?: string;
  investors: ParsedAnchorInvestor[];
  _raw?: { warnings: string[] };
}

export const parseAnchor = async (file: File): Promise<ParsedAnchor> => {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API}/admin/ipo-import/parse/anchor`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await adminToken()}` },
    body: fd,
  });
  const body = await res.text();
  if (!res.ok) {
    let msg = `${res.status}`;
    try { const j = JSON.parse(body); msg = Array.isArray(j.message) ? j.message.join(', ') : j.message ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return body ? JSON.parse(body) : { investors: [] };
};

/**
 * An IPO SUMMARY CARD image. Mirrors `ParsedCard` in the API — kept in sync by
 * hand, like the other parser types, because both ends are strictly typed.
 *
 * `crossCheck` is deliberately NOT part of the writable fields: the cards'
 * "Application Reserved" row carries the ~4.8× bHNI error this codebase fixed
 * on 2026-09-29, and `req1x` is not a storable field anyway. The modal shows it
 * beside our own derivation so the operator can see the disagreement.
 */
export interface ParsedCard {
  name?: string | null;
  issueSizeCr?: number | null;
  fresh?: { basis: 'amount' | 'shares'; value: number } | null;
  ofs?: { basis: 'amount' | 'shares'; value: number } | null;
  priceBandMin?: number | null;
  priceBandMax?: number | null;
  faceValue?: number | null;
  lotSize?: number | null;
  employeeDiscount?: number | null;
  retailDiscount?: number | null;
  shareholderDiscount?: number | null;
  reservation?: Record<string, number> | null;
  shares?: Record<string, number> | null;
  carveout?: { key: string; shares: number | null; amountCr: number | null } | null;
  anchorDate?: string | null;
  openDate?: string | null;
  closeDate?: string | null;
  allotmentDate?: string | null;
  refundDate?: string | null;
  dematDate?: string | null;
  listingDate?: string | null;
  leadManagers: string[];
  registrar?: string | null;
  exchanges: string[];
  crossCheck: { minBid: Record<string, number> | null; applications: Record<string, number> | null };
  warnings: string[];
}

export const parseCard = async (file: File): Promise<ParsedCard> => {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API}/admin/ipo-import/parse/card`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await adminToken()}` },
    body: fd,
  });
  const body = await res.text();
  if (!res.ok) {
    let msg = `${res.status}`;
    try { const j = JSON.parse(body); msg = Array.isArray(j.message) ? j.message.join(', ') : j.message ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return JSON.parse(body) as ParsedCard;
};

/**
 * Merchant banker's IPO Note (Axis format). See the parser for scope; this
 * type mirrors ParsedIpoNote in the API — kept in sync by hand because both
 * ends are strictly typed. Fields deliberately omitted (name/symbol/price
 * band/lot/leads/registrar) because PREANCHOR is authoritative for those.
 */
export interface ParsedIpoNoteFinancial {
  label: string;
  values: (string | null)[];
}
export interface ParsedIpoNote {
  /** exact dates — OVERWRITE the T+3 estimates PREANCHOR produced */
  allotmentDate?: string;
  refundDate?: string;
  dematDate?: string;
  listingDate?: string;
  /** Anchor investor bidding date when the Note's Indicative Timetable
   *  states it — usually the trading day BEFORE openDate. */
  anchorDate?: string;
  /** Fresh Issue / OFS in ₹ Cr from the Note's OFFER DETAILS block.
   *  A fallback for PREANCHOR — extracted for the 2 of 4 Notes whose
   *  format prints an OFFER DETAILS header (PSL, Deepa); the other two
   *  put the same data in an unlabelled page-1 wrap and are left blank. */
  freshIssueCr?: number;
  ofsCr?: number;
  /** post-issue implied market cap range (Cr) — display-only for now */
  marketCap?: { min?: number; max?: number };
  /** year labels in the order the table lists them ("2026", "2025", "2024") */
  financialPeriods?: string[];
  /** brief financial highlights — one label + up to 3 period values per row */
  financials?: ParsedIpoNoteFinancial[];
  /** pre-rendered HTML table that goes straight into form.companyFinancials */
  financialsHtml?: string;
  /** company prose extracted VERBATIM from the Note — the modal offers a
   *  Rewrite button per row that swaps the verbatim text for a Claude
   *  redraft in Investoyard's voice */
  companyDescriptionHtml?: string;
  companyStrengthHtml?: string;
  objectsOfIssueHtml?: string;
  /** true if admin → Integrations → Claude AI is configured — server has
   *  the API key it needs to serve /rewrite-note-field */
  canRewrite?: boolean;
  _raw?: { warnings: string[] };
}

export const parseIpoNote = async (file: File): Promise<ParsedIpoNote> => {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API}/admin/ipo-import/parse/ipo-note`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await adminToken()}` },
    body: fd,
  });
  const body = await res.text();
  if (!res.ok) {
    let msg = `${res.status}`;
    try { const j = JSON.parse(body); msg = Array.isArray(j.message) ? j.message.join(', ') : j.message ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return body ? JSON.parse(body) : {};
};

/** Rewrites one prose field (description / strength / objects) via Claude,
 *  called by the IPO Note review modal per row. Returns the rewritten
 *  HTML. Requires admin → Integrations → Claude AI to be configured. */
export const rewriteNoteField = async (kind: 'description' | 'strength' | 'objects', text: string): Promise<string> => {
  const res = await fetch(`${API}/admin/ipo-import/rewrite-note-field`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await adminToken()}`,
    },
    body: JSON.stringify({ kind, text }),
  });
  const body = await res.text();
  if (!res.ok) {
    let msg = `${res.status}`;
    try { const j = JSON.parse(body); msg = Array.isArray(j.message) ? j.message.join(', ') : j.message ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  const parsed = body ? JSON.parse(body) : {};
  return String(parsed.html ?? '');
};

/* ---- published pages (About / Terms / Privacy / Disclaimer) ---- */
export type { TenantPage, TenantPageKey } from '@investoyard/shared-types';
/**
 * Save one published page. ONE route with the key in the path, matching the
 * API — every page has the identical one-field body, so four routes would be
 * four copies of the same thing.
 */
export const updateTenantPage = (slug: string, key: string, html: string) =>
  authed<{ ok: boolean; pages: Record<string, { html?: string }>; gaps: ContentGap[] }>(
    `${API}/admin/tenants/${slug}/page/${key}`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ html }) },
  );

/* ------------------------------------------------------------------ metrics */

export type VisitorsBy = 'day' | 'hour' | 'page' | 'symbol';
export interface VisitorRow { bucket: string; label: string; visitors: number; views: number }
export interface VisitorReport {
  by: VisitorsBy; from: string; to: string; path: string | null; includeBots: boolean;
  rows: VisitorRow[];
  /** DISTINCT over the whole range, not the column sum — see the note in the UI. */
  total: { visitors: number; views: number };
}
export interface VisitorQuery { from?: string; to?: string; by?: VisitorsBy; path?: string; bots?: string }

/**
 * One visit, as the Visitors tab lists it.
 *
 * `ip` is null once the retention window has passed and the server has
 * cleared it — the counts above are unaffected, so a row older than that
 * reads as a visit with no address rather than disappearing.
 */
export interface VisitRow {
  at: string; path: string; symbol: string | null; views: number; bot: boolean;
  ip: string | null; name: string | null; mobile4: string | null;
}
export interface VisitList {
  from: string; to: string; path: string | null; includeBots: boolean;
  page: number; pages: number; total: number;
  rows: VisitRow[];
}

export const fetchVisitorPaths = () =>
  authed<{ paths: string[] }>(`${API}/admin/metrics/paths`, { method: 'GET' });
export const fetchVisits = (q: VisitorQuery & { page?: number }) =>
  authed<VisitList>(`${API}/admin/metrics/visits?${qstr(q as any)}`, { method: 'GET' });
export const fetchVisitors = (q: VisitorQuery) =>
  authed<VisitorReport>(`${API}/admin/metrics/visitors?${qstr(q)}`, { method: 'GET' });

/** The rows on screen, as a file — one filter builder, not a second opinion. */
export async function exportVisitorsCsv(q: VisitorQuery) {
  const token = await adminToken();
  const res = await fetch(`${API}/admin/metrics/visitors.csv?${qstr(q)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `visitors-${q.by ?? 'day'}-${q.from ?? ''}-${q.to ?? ''}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/* ---- partner bids + webhooks (Phase 2) ---- */
export interface PartnerBidRow {
  ref: string; orderId: string | null; mode: 'live' | 'test'; ipoSymbol: string | null;
  category: string; lots: number; qty: number; atCutoff: boolean; price: number | null; amount: number;
  applicationNumber: string | null; status: string; upiStatus: string | null; reason: string | null;
  allotment: { lots: number; shares: number; amount: number | null; refund: number | null } | null;
  placedAt: string; partner: string; applicant: string | null;
}
export const fetchPartnerBids = (q: { tenantId?: string; mode?: string; status?: string; days?: number; page?: number }) =>
  authed<PartnerReport<PartnerBidRow>>(`${API}/admin/partner-api/bids?${qstr(q)}`, { method: 'GET' });

export interface PartnerWebhookConfig { url: string; active: boolean; createdAt: string; updatedAt: string }
export const fetchPartnerWebhook = (tenantId: string) =>
  authed<PartnerWebhookConfig | null>(`${API}/admin/partner-webhook/${tenantId}`, { method: 'GET' });
/** Returns the secret ONCE, on the first save. */
export const savePartnerWebhook = (tenantId: string, url: string, active?: boolean) =>
  authed<{ url: string; active: boolean; secret: string | null }>(`${API}/admin/partner-webhook/${tenantId}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, active }),
  });
export const rotatePartnerWebhook = (tenantId: string) =>
  authed<{ secret: string }>(`${API}/admin/partner-webhook/${tenantId}/rotate`, { method: 'POST' });
export const pingPartnerWebhook = (tenantId: string) =>
  authed<{ ok: boolean; status?: number; error?: string }>(`${API}/admin/partner-webhook/${tenantId}/ping`, { method: 'POST' });

export interface WebhookDeliveryRow {
  id: string; tenantId: string; event: string; state: 'pending' | 'delivered' | 'failed'; attempts: number;
  lastStatus: number | null; lastError: string | null; createdAt: string; deliveredAt: string | null;
  nextAttemptAt: string | null; ref: string | null; orderId: string | null; mode: string | null;
}
export const fetchWebhookDeliveries = (q: { tenantId?: string; state?: string; days?: number; page?: number }) =>
  authed<{ total: number; page: number; per: number; rows: WebhookDeliveryRow[] }>(`${API}/admin/partner-api/webhook-deliveries?${qstr(q)}`, { method: 'GET' });
export const replayWebhookDelivery = (id: string) =>
  authed<{ queued: boolean }>(`${API}/admin/partner-api/webhook-deliveries/replay`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
  });

/* ---- live partner bidding limits (Phase 3 pilot; platform operators only) ---- */
export interface PartnerBidLimitsView {
  liveOpen: boolean; enabled: boolean; ipoSymbols: string[];
  maxAmountPerBid: number; maxBidsPerDay: number; maxAmountPerDay: number;
  updatedAt: string | null; usedToday: { bids: number; amount: number };
}
export const fetchPartnerBidLimits = (tenantId: string) =>
  authed<PartnerBidLimitsView>(`${API}/admin/partner-bid-limits/${tenantId}`, { method: 'GET' });
export const savePartnerBidLimits = (tenantId: string, body: { enabled: boolean; ipoSymbols: string[]; maxAmountPerBid: number; maxBidsPerDay: number; maxAmountPerDay: number }) =>
  authed<PartnerBidLimitsView>(`${API}/admin/partner-bid-limits/${tenantId}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

/* ── API Docs page: whose account it shows, and Try it (2026-11-23) ───────── */
export interface PartnerDocsContext {
  /** true for a platform operator, who picks which partner to view as */
  operator: boolean;
  tenant: { id: string; slug: string; name: string; type: string } | null;
  enabled?: boolean;
  reason?: 'off' | 'parent-off' | null;
  scopes?: string[];
  maxApplicantsPerCall?: number;
  keys?: { live: number; test: number };
  /** real values to prefill Try it with */
  samples?: { applicationRef: string | null; printedIpoSymbol: string | null; printedFormNo?: string | null; openIpoSymbol: string | null };
}
export const fetchPartnerDocsContext = (tenantId?: string) =>
  authed<PartnerDocsContext>(`${API}/admin/partner-api/docs-context${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`, { method: 'GET' });
export interface PartnerTryResult { status: number; ms: number; body: any }
/** Run one Partner API endpoint as the signed-in partner (or the partner an operator picked). */
export const tryPartnerEndpoint = (req: { tenantId?: string; endpoint: string; query?: Record<string, string>; body?: unknown }) =>
  authed<PartnerTryResult>(`${API}/admin/partner-api/try`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req),
  });

/* ── Operator alerts (2026-11-23) ─────────────────────────────────────────── */
export interface OperatorAlert {
  id: string; key: string;
  kind: Exclude<OperatorAlertKind, 'pipeline-approval' | 'pipeline-drhp' | 'campaign-live-ready' | 'campaign-held'>;
  severity: 'critical' | 'warning';
  title: string; detail: string;
  openedAt: string; lastSeenAt: string; resolvedAt: string | null;
  emailedAt: string | null; resolvedEmailedAt: string | null;
}
export interface AlertList {
  /** Who each kind of alert is emailed to; an empty list means its email is switched off. */
  emailTo: Record<OperatorAlertKind, string[]>;
  open: OperatorAlert[]; resolved: OperatorAlert[];
}
/** Platform operators only. */
export const fetchAlerts = () => authed<AlertList>(`${API}/admin/alerts`, { method: 'GET' });
/** One sample email of this alert to its SAVED recipients (Provider Keys → Operator alerts). */
export const testAlertEmail = (kind: OperatorAlertKind) =>
  authed<{ to: string[]; sent: boolean; off: boolean }>(`${API}/admin/alerts/test`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }),
  });

/* ── Bots on the tracked pages, from the server access log (2026-11-23) ───── */
export interface BotReport {
  from: string; to: string; path: string | null; total: number;
  bots: { bot: string; hits: number; pages: Record<string, number>; days: number; lastAt: string; sampleUa: string }[];
  days: { day: string; hits: number }[];
  lastSeenAt: string | null;
}
export const fetchBotReport = (q: { from?: string; to?: string; path?: string }) =>
  authed<BotReport>(`${API}/admin/metrics/bots?${qstr(q as any)}`, { method: 'GET' });

/* ── IPO pipeline (2026-12-07) ─────────────────────────────────────────── */
const JSON_HEADERS = { 'Content-Type': 'application/json' };
export const fetchPipelineAdmin = (q: Record<string, string>) =>
  authed<any>(`${API}/admin/ipo-pipeline?${new URLSearchParams(q).toString()}`, { method: 'GET' });
export interface PipelineRunLog {
  from: string; to: string; today: string;
  summary: { runs: number; failed: number; running: number; added: number; changed: number };
  total: number; page: number; pages: number; per: number;
  rows: { id: string; kind: string; startedAt: string; finishedAt: string | null; ok: boolean; rows: number; added: number; changed: number; asOn: string | null; sourceUrl: string | null; problems: unknown; error: string | null }[];
}
/** The fetch log, paged: day = today | yesterday | 7d | 30d | YYYY-MM-DD; kind = lists | status | sme | yearly | details */
export const fetchPipelineRuns = (q: Record<string, string>) =>
  authed<PipelineRunLog>(`${API}/admin/ipo-pipeline/runs?${new URLSearchParams(q).toString()}`, { method: 'GET' });
export const fetchPipelineDetail = (id: string) =>
  authed<any>(`${API}/admin/ipo-pipeline/detail?id=${encodeURIComponent(id)}`, { method: 'GET' });
export const updatePipeline = (body: { id: string; ipoSymbol?: string | null; hidden?: boolean; board?: string; note?: string | null; clearReview?: boolean }) =>
  authed<any>(`${API}/admin/ipo-pipeline/update`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(body) });
/** Copy the pipeline's newest DRHP / RHP / prospectus onto the linked catalogue IPO. Never replaces what the IPO already has. */
export const attachPipelineDocs = (id: string, types: string[]) =>
  authed<{ attached: string[]; detail: any }>(`${API}/admin/ipo-pipeline/attach`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id, types }) });
/** Bulk attach for every linked IPO. `dryRun: true` only counts; nothing is replaced either way. */
export const attachAllPipelineDocs = (dryRun: boolean) =>
  authed<{ ipos: number; documents: number; byType: Record<string, number>; dryRun: boolean }>(`${API}/admin/ipo-pipeline/attach-all`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ dryRun }) });
/** Read this company's newest DRHP / RHP cover pages now (2026-12-09). Returns the refreshed detail. */
export const readPipelineDetails = (id: string) =>
  authed<any>(`${API}/admin/ipo-pipeline/read`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id }) });
/** Set the company's logo: an uploaded file's URL, remove it, or search its website again. */
export const setPipelineLogo = (id: string, action: 'upload' | 'remove' | 'auto', logoUrl?: string) =>
  authed<any>(`${API}/admin/ipo-pipeline/logo`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id, action, logoUrl }) });
/** Create the IPO hidden, prefilled from the DRHP, and link it. */
/** Copy what the read RHP states into the linked IPO — only into fields it has empty. */
export const fillIpoFromPipeline = (id: string) =>
  authed<{ filled: string[]; detail: any }>(`${API}/admin/ipo-pipeline/fill-ipo`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id }) });
export const addPipelineToCatalogue = (id: string, symbol: string, name: string) =>
  authed<{ symbol: string; ipoId: string; detail: any }>(`${API}/admin/ipo-pipeline/add-to-catalogue`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id, symbol, name }) });
export const runPipeline = (kind: 'lists' | 'status' | 'backfill' | 'sme' | 'yearly' | 'details') =>
  authed<{ started: boolean; reason?: string }>(`${API}/admin/ipo-pipeline/run`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ kind }) });

/* ── Series: application numbers given to brokers (2026-12-10) ─────────── */

export interface SeriesBroker {
  id: string; name: string; contactPerson: string | null; mobile: string | null;
  emails: string; defaultCc: string | null; active: boolean; notes: string | null;
  _count?: { allocations: number };
}
export interface SeriesIpoOption {
  id: string; symbol: string; name: string; type: string; openDate: string | null; closeDate: string | null;
  stockCount: number; allocationCount: number;
}
export interface SeriesAllocationRow {
  /** brokerName is the display name of whoever got it: the broker, or the partner when recipientType is 'partner' */
  id: string; ipoId: string; brokerId: string | null; tenantId: string | null; recipientType: 'broker' | 'partner'; partnerCode: string | null;
  brokerName: string | null; ipoSymbol: string | null; ipoName: string | null;
  /** from the block(s) the numbers came from */
  printerName?: string | null;
  member: string; kind: string; from: number; to: number; width: number; count: number;
  status: 'active' | 'cancelled'; returnedToPool: boolean; cancelledAt: string | null; cancelReason: string | null; cancelledByName: string | null;
  toEmails: string; ccEmails: string | null; replyTo: string | null;
  emailStatus: 'sent' | 'failed' | 'dev' | null; emailError: string | null; sentAt: string | null; sendCount: number;
  note: string | null; createdByName: string | null; createdAt: string;
  /** the lines given in one email share this */
  batchId: string; subject: string | null;
}
export interface SeriesStockRow {
  id: string; member: string; kind: string; from: number; to: number; width: number; note: string | null;
  printerId: string | null; printerName: string | null;
  total: number; ours: number; given: number; free: number; largestFree: number; nextFrom: number | null;
}
export interface SeriesIpoDetail {
  ipo: { id: string; name: string; symbol: string; type: string; exchanges: string[]; openDate: string | null; closeDate: string | null; priceBandMin: number | null; priceBandMax: number | null; lotSize: number | null };
  members: string[];
  ours: { label: string; range: { from: number; to: number } }[];
  stock: SeriesStockRow[];
  series: { member: string; kind: string; free: number; largest: number; next: number | null; width: number }[];
  allocations: SeriesAllocationRow[];
  conflicts: { ours: string; given: string; range: { from: number; to: number } }[];
}
export interface SeriesAllocateLine { member: string; kind: string; count: number }
export interface SeriesAllocateBody {
  /** exactly one of brokerId / tenantId */
  ipoId: string; brokerId?: string; tenantId?: string; lines: SeriesAllocateLine[];
  to?: string; cc?: string; replyTo?: string; note?: string; subject?: string; send?: boolean;
}
export interface SeriesPreview {
  ok: boolean;
  lines: (SeriesAllocateLine & { largest: number; hasStock: boolean; block: { from: number; to: number; width: number; fromText: string; toText: string } | null })[];
  standardSubject: string;
  broker: { name: string; emails: string; defaultCc: string | null; type: 'broker' | 'partner' };
  email?: { subject: string; html: string };
}
export interface SeriesUsageRow {
  id: string; brokerName: string | null; recipientType?: 'broker' | 'partner'; member: string; kind: string; status: string;
  from: number; to: number; width: number; count: number; used: number; unused: number; allotted: number; rejected: number;
}

const postJ = <T,>(path: string, body: unknown) =>
  authed<T>(`${API}${path}`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });

/** A partner or branch that can be given numbers, with suggested email addresses (its record has no email field). */
export interface SeriesPartner {
  id: string; name: string; code: string | null; type: string; parentName: string | null; emails: string; allocationCount: number;
}
export const fetchSeriesPartners = () => authed<SeriesPartner[]>(`${API}/admin/series/partners`, { method: 'GET' });
export const updateSeriesStock = (b: { id: string; printerId?: string; note?: string }) => postJ<SeriesStockRow>('/admin/series/stock/update', b);
export const fetchSeriesBrokers = () => authed<SeriesBroker[]>(`${API}/admin/series/brokers`, { method: 'GET' });
export const createSeriesBroker = (b: Omit<SeriesBroker, 'id' | '_count'>): Promise<SeriesBroker> => postJ<SeriesBroker>('/admin/series/brokers', b);
export const updateSeriesBroker = (b: Partial<SeriesBroker> & { id: string }) => postJ<SeriesBroker>('/admin/series/brokers/update', b);
export const fetchSeriesIpos = (q = '') => authed<SeriesIpoOption[]>(`${API}/admin/series/ipos?q=${encodeURIComponent(q)}`, { method: 'GET' });
export const fetchSeriesIpo = (id: string) => authed<SeriesIpoDetail>(`${API}/admin/series/ipo?id=${encodeURIComponent(id)}`, { method: 'GET' });
export const addSeriesStock = (b: { ipoId: string; member: string; kind: string; from: string; to: string; note?: string; printerId?: string }) => postJ<any>('/admin/series/stock', b);
export const deleteSeriesStock = (id: string) => postJ<{ ok: boolean }>('/admin/series/stock/delete', { id });
export const previewSeriesAllocation = (b: SeriesAllocateBody) => postJ<SeriesPreview>('/admin/series/preview', b);
/** Gives every line and sends ONE email; returns the rows created (one per line). */
export const allocateSeries = (b: SeriesAllocateBody) => postJ<SeriesAllocationRow[]>('/admin/series/allocate', b);
/** Sends the whole email again (all its lines not cancelled); returns those rows. */
export const resendSeriesAllocation = (b: { id: string; to?: string; cc?: string; replyTo?: string }) => postJ<SeriesAllocationRow[]>('/admin/series/resend', b);
export const cancelSeriesAllocation = (b: { id: string; reason?: string; returnToPool?: boolean }) => postJ<SeriesAllocationRow>('/admin/series/cancel', b);
const seriesFilterQs = (f: { ipoId?: string; brokerId?: string; tenantId?: string }) =>
  `ipoId=${encodeURIComponent(f.ipoId ?? '')}&brokerId=${encodeURIComponent(f.brokerId ?? '')}&tenantId=${encodeURIComponent(f.tenantId ?? '')}`;
export const fetchSeriesAllocations = (f: { ipoId?: string; brokerId?: string; tenantId?: string }) =>
  authed<SeriesAllocationRow[]>(`${API}/admin/series/allocations?${seriesFilterQs(f)}`, { method: 'GET' });
export const exportSeriesAllocationsCsv = (f: { ipoId?: string; brokerId?: string; tenantId?: string }, name: string) =>
  downloadCsv(`${API}/admin/series/allocations.csv?${seriesFilterQs(f)}`, `${name || 'series'}-allocations-${new Date().toISOString().slice(0, 10)}.csv`);
export const fetchSeriesUsage = (ipoId: string) =>
  authed<{ ipo: { id: string; symbol: string; name: string }; registrarFileImported: boolean; rows: SeriesUsageRow[] }>(`${API}/admin/series/usage?ipoId=${encodeURIComponent(ipoId)}`, { method: 'GET' });

/* ── IPO Campaign Module (2026-12-11) ─────────────────────────────────────── */

export interface CampaignPlanRow {
  id: string; key: string; name: string; description: string | null; rank: number;
  settings: import('@investoyard/shared-types').CampaignSettings;
  active: boolean; updatedByName: string | null; updatedAt: string;
}
export interface CampaignTemplateRow {
  id: string; stageKey: string; version: number; name: string; status: 'draft' | 'approved' | 'retired';
  needsNativeCheck: boolean; source: string; notes: string | null; timing: Record<string, unknown> | null;
  createdByName: string | null; createdAt: string; approvedByName: string | null; approvedAt: string | null;
}
export interface CampaignTemplateDetail extends CampaignTemplateRow {
  content: Record<string, any>;
  /** who wrote this version (null for the starter set) — they cannot approve it */
  authorId: string | null;
  isLatest: boolean;
  shared: Record<string, unknown>;
  checks: { errors: string[]; warnings: string[] };
  history: { id: string; version: number; status: string; source: string; needsNativeCheck: boolean; createdByName: string | null; createdAt: string; approvedByName: string | null; approvedAt: string | null }[];
  approvals: { id: string; decision: string; approverName: string | null; note: string | null; createdAt: string }[];
}

export const fetchCampaignPlans = () => authed<CampaignPlanRow[]>(`${API}/admin/campaigns/plans`, { method: 'GET' });
export const updateCampaignPlan = (b: { key: string; name?: string; description?: string; settings: unknown }) =>
  postJ<CampaignPlanRow>('/admin/campaigns/plans/update', b);
export const fetchCampaignTemplates = () => authed<{ rows: CampaignTemplateRow[]; starterCount: number }>(`${API}/admin/campaigns/templates`, { method: 'GET' });
export const fetchCampaignTemplate = (id: string) => authed<CampaignTemplateDetail>(`${API}/admin/campaigns/templates/detail?id=${encodeURIComponent(id)}`, { method: 'GET' });
export const importCampaignTemplates = () => postJ<{ imported: number }>('/admin/campaigns/templates/import', {});
export const saveCampaignTemplate = (b: { baseId: string; name?: string; content: unknown; notes?: string }) =>
  postJ<CampaignTemplateRow>('/admin/campaigns/templates/save', b);
export const approveCampaignTemplate = (b: { id: string; checklist: string[]; nativeChecked?: boolean; note?: string }) =>
  postJ<CampaignTemplateRow>('/admin/campaigns/templates/approve', b);
export const rejectCampaignTemplate = (b: { id: string; note: string }) =>
  postJ<CampaignTemplateRow>('/admin/campaigns/templates/reject', b);

export interface CampaignListRow {
  ipoId: string; symbol: string; name: string; type: string; hidden: boolean;
  openDate: string | null; closeDate: string | null; listingDate: string | null;
  campaign: { id: string; enabled: boolean; planKey: string; builtAt: string | null; counts: Record<string, number>; nextDue: string | null } | null;
}
export interface CampaignPostRow {
  id: string; slotKey: string; stageKey: string; dayNo: number | null; dueAt: string; mode: 'brand' | 'ghost';
  platform: string; lang: string; kind: string; templateId: string | null; text: string; status: string; edited: boolean;
  imageUrl: string | null; imageSource: 'generated' | 'uploaded' | null;
  data: { label?: string; postType?: string; missing?: string[]; creative?: { headline: string; subline: string; points: string[]; dateText: string; footer: string; missing: string[] } | null } | null;
  checks: Record<string, any> | null;
  postedAt: string | null; postedByName: string | null;
}
export interface CampaignDetail {
  ipo: { id: string; symbol: string; name: string; type: string; hidden: boolean; logoUrl: string | null };
  facts: import('@investoyard/shared-types').CampaignIpoFacts;
  plans: CampaignPlanRow[];
  campaign: { id: string; enabled: boolean; planKey: string; overrides: Record<string, unknown> | null; content: import('@investoyard/shared-types').CampaignContent | null; builtAt: string | null; updatedByName: string | null; updatedAt: string } | null;
  suggestion: { planKey: string; content: import('@investoyard/shared-types').CampaignContent };
  demand: { total: number | null; asOf: string | null };
  posts: CampaignPostRow[];
  skipped: { postType: string; label: string; reason: string }[];
  bidDays: string[];
  stale?: boolean;
}
export const fetchCampaigns = () => authed<CampaignListRow[]>(`${API}/admin/campaigns`, { method: 'GET' });
export const fetchCampaign = (symbol: string) => authed<CampaignDetail>(`${API}/admin/campaigns/ipo?symbol=${encodeURIComponent(symbol)}`, { method: 'GET' });
export const saveCampaign = (b: { ipoId: string; enabled: boolean; planKey: string; overrides?: unknown; content?: unknown }) =>
  postJ<{ campaign: unknown; counts: { created: number; updated: number; cancelled: number; unchanged: number } }>('/admin/campaigns/save', b);
export const rebuildCampaign = (campaignId: string) =>
  postJ<{ created: number; updated: number; cancelled: number; unchanged: number }>('/admin/campaigns/rebuild', { campaignId });

/** A post image (drawn in the browser, or uploaded by staff) for a group of posts of one campaign. */
export async function uploadCampaignImage(b: { campaignId: string; postIds: string[]; file: Blob; filename: string; source: 'generated' | 'uploaded'; spec?: string }) {
  const fd = new FormData();
  fd.append('file', b.file, b.filename);
  fd.append('campaignId', b.campaignId);
  fd.append('postIds', b.postIds.join(','));
  fd.append('source', b.source);
  if (b.spec) fd.append('spec', b.spec);
  const res = await fetch(`${API}/admin/campaigns/images`, { method: 'POST', headers: { Authorization: `Bearer ${getOperatorToken()}` }, body: fd });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || 'Image upload failed'); }
  return (await res.json()) as { changed: number };
}
export const revertCampaignImage = (campaignId: string, postIds: string[]) =>
  postJ<{ changed: number }>('/admin/campaigns/images/revert', { campaignId, postIds });

/* Campaign posts: edits and approval (step 5) */
export interface CampaignApprovalRow extends CampaignPostRow {
  campaignId: string; symbol: string | null; ipoName: string | null; preparedById: string[]; preparedBy: string[];
}
export const editCampaignPost = (postId: string, text: string) => postJ<{ ok: boolean }>('/admin/campaigns/posts/edit', { postId, text });
export const undoCampaignPostEdit = (postId: string) => postJ<{ ok: boolean }>('/admin/campaigns/posts/undo-edit', { postId });
export const approveCampaignPosts = (postIds: string[], note?: string) => postJ<{ done: number }>('/admin/campaigns/posts/approve', { postIds, note });
export const rejectCampaignPosts = (postIds: string[], note: string) => postJ<{ done: number }>('/admin/campaigns/posts/reject', { postIds, note });
export const fetchCampaignApprovals = () => authed<CampaignApprovalRow[]>(`${API}/admin/campaigns/approvals`, { method: 'GET' });

/* Campaign live posts and Posts due (step 6) */
export interface CampaignDueRow extends CampaignPostRow { campaignId: string; symbol: string | null; ipoName: string | null; logoUrl: string | null }
export interface CampaignSummary { due: number; held: number; needsImage: number; needsApproval: number }
export const fetchCampaignDue = () => authed<CampaignDueRow[]>(`${API}/admin/campaigns/due`, { method: 'GET' });
export const fetchCampaignSummary = () => authed<CampaignSummary>(`${API}/admin/campaigns/summary`, { method: 'GET' });
export const markCampaignPosted = (postIds: string[]) => postJ<{ done: number }>('/admin/campaigns/posts/mark-posted', { postIds });
export const unmarkCampaignPosted = (postIds: string[]) => postJ<{ done: number }>('/admin/campaigns/posts/unmark-posted', { postIds });
export const releaseCampaignPosts = (postIds: string[], note?: string) => postJ<{ done: number }>('/admin/campaigns/posts/release', { postIds, note });
export const refreshCampaignFigures = (postIds: string[]) => postJ<{ done: number }>('/admin/campaigns/posts/refresh-figures', { postIds });
