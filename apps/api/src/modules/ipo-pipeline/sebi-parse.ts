/**
 * Readers for SEBI's public-issue pages (2026-12-07). Pure functions over the
 * text SEBI serves — no network, no database — so they are tested against real
 * pages kept in `__fixtures__`, the lesson of the anchor-letter parser: a
 * parser that only accepts a live request is a parser nobody writes a test for.
 *
 * Three sources:
 * - the DRHP and RHP LISTS (`HomeAction.do?…smid=10|11`, and the ajax page
 *   `getnewslistinfo.jsp` the site uses for page 2 onwards) — one row per filing;
 * - a filing's DETAIL page — the PDF link;
 * - the weekly PROCESSING STATUS PDF — where every draft stands with SEBI.
 *   It is read as positioned text items (`PdfItem`), never as lines, because a
 *   lead manager's name wraps ABOVE and BELOW its row.
 */

/* ── Filing lists ──────────────────────────────────────────────────────── */

export type FilingKind = 'drhp' | 'udrhp' | 'addendum' | 'corrigendum' | 'rhp' | 'prospectus' | 'notice' | 'other';

export interface SebiFiling {
  /** ISO day SEBI lists against the filing */
  filedOn: string;
  /** company name as SEBI titled it, tidied */
  company: string;
  kind: FilingKind;
  /** the title as SEBI wrote it (text only) */
  title: string;
  /** SEBI's page for the filing — unique per filing, the dedupe key */
  pageUrl: string;
  /** the abridged prospectus PDF, when the title links one */
  abridgedUrl: string | null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** "Dec 03, 2026" → "2026-12-03"; "09 April 2026" → "2026-04-09"; anything else → null. */
export function sebiDate(v: string | null | undefined): string | null {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  let m = /^([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})$/.exec(s);
  if (m) return iso(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]));
  m = /^(\d{1,2}) ([A-Za-z]+),? (\d{4})$/.exec(s);
  if (m) return iso(Number(m[3]), MONTHS[m[2].slice(0, 3).toLowerCase()], Number(m[1]));
  return null;
}

function iso(y: number, mo: number | undefined, d: number): string | null {
  if (!mo || !(d >= 1 && d <= 31) || !(y > 1990)) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const decode = (s: string) => s
  .replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const stripTags = (s: string) => decode(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Words that mark where the company name ends and the filing type begins. */
const KIND_START = /(addendum|corrigendum|u\s*-?\s*drhp|drhp|rhp|draft red herring|red herring|draft abridged|abridged|draft prospectus|prospectus|notice to investors|notice)/i;

/**
 * Split a SEBI title into company and filing type.
 *
 * SEBI's titles are typed by hand and every separator occurs: " – ", "- ",
 * " -", "_", " : ", and none at all ("Crystal Crop Protection Limited– RHP").
 * The type is found by its WORDS, not its separator, and the company is what
 * comes before them. A title with no type words ("S G Encon Limited") takes the
 * list's own type — `fallback` — because a filing on the DRHP list is a DRHP.
 */
export function splitTitle(title: string, fallback: FilingKind): { company: string; kind: FilingKind } {
  const t = title.replace(/\s+/g, ' ').trim();
  const m = KIND_START.exec(t);
  const head = m ? t.slice(0, m.index) : t;
  const tail = m ? t.slice(m.index) : '';
  const company = head.replace(/[\s–—:_-]+$/, '').trim() || t;
  return { company, kind: tail ? kindOf(tail, fallback) : fallback };
}

function kindOf(tail: string, fallback: FilingKind): FilingKind {
  const s = tail.toLowerCase();
  if (s.startsWith('addendum')) return 'addendum';
  if (s.startsWith('corrigendum')) return 'corrigendum';
  if (s.startsWith('notice')) return 'notice';
  if (/^u\s*-?\s*drhp/.test(s)) return 'udrhp';
  if (/^(drhp|draft red herring)/.test(s)) return 'drhp';
  if (/^(rhp|red herring)/.test(s)) return 'rhp';
  if (/^(draft abridged|abridged|draft prospectus)/.test(s)) return fallback;
  if (s.startsWith('prospectus')) return 'prospectus';
  return 'other';
}

/**
 * Rows of a SEBI filing list — the full page or the ajax page, which differ in
 * how the title is written (the full page has `<br><a …>abridged</a>` inside
 * the title; the ajax page runs the abridged prospectus's name straight on).
 */
export function parseSebiList(html: string, listKind: 'drhp' | 'rhp'): SebiFiling[] {
  const out: SebiFiling[] = [];
  // The full page never closes the title cell — it ends "</a></a></tr>" — so a
  // cell ends at </td> OR </tr>, or every match would swallow the next row.
  const row = /<tr[^>]*>\s*<td>\s*([A-Za-z]{3} \d{1,2}, \d{4})\s*<\/td>\s*<td>([\s\S]*?)(?:<\/td>|<\/tr>)/g;
  for (const m of html.matchAll(row)) {
    const filedOn = sebiDate(m[1]);
    const cell = m[2];
    const link = /<a[^>]*?href=\s*['"]([^'"]+)['"]/i.exec(cell);
    if (!filedOn || !link) continue;
    let pageUrl = decode(link[1]).trim();
    if (!/^https?:/i.test(pageUrl)) pageUrl = `https://www.sebi.gov.in${pageUrl.startsWith('/') ? '' : '/'}${pageUrl}`;
    /* The title is read from the VISIBLE link text, never the title attribute:
       on the full page that attribute holds a nested <a …> with its own quotes
       and '>', and on the ajax page it runs the abridged prospectus's name
       straight on. Both formats close the opening tag with class="points"> and
       end the title at the <br> before the abridged prospectus link. */
    const visible = /class=\s*['"]points['"]\s*>([\s\S]*?)(?:<br\s*\/?>|<\/a>)/i.exec(cell);
    const text = stripTags(visible ? visible[1] : cell).replace(/\s*[–—-]+\s*Draft Abridged Prospectus\s*$/i, '').trim();
    const abridged = /href=\s*['"]([^'"]+\.pdf)['"]/i.exec(cell);
    if (!text) continue;
    const { company, kind } = splitTitle(text, listKind);
    out.push({ filedOn, company, kind, title: text, pageUrl, abridgedUrl: abridged ? abridged[1] : null });
  }
  return out;
}

/** "of 2297" on a list page — how many filings SEBI holds in that list. */
export function sebiListTotal(html: string): number | null {
  const m = /of\s+([\d,]+)\s/.exec(html);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

/** True when SEBI's firewall answered instead of the page. Stop and alert; never retry in a loop. */
export function isSebiBlockPage(html: string): boolean {
  return /Unauthorized Request Blocked/i.test(html);
}

/**
 * A filing's detail page → its PDF. SEBI embeds it in a viewer iframe
 * (`../../../web/?file=https://…/attachdocs/….pdf`).
 */
export function parseSebiDetail(html: string): { pdfUrl: string | null; abridgedUrl: string | null } {
  const frame = /<iframe[^>]*src=['"][^'"]*?file=([^'"&]+\.pdf)/i.exec(html);
  const abridged = /<h1[^>]*>[\s\S]*?href=\s*['"]([^'"]+\.pdf)['"]/i.exec(html);
  return { pdfUrl: frame ? decode(frame[1]) : null, abridgedUrl: abridged ? decode(abridged[1]) : null };
}

/* ── The weekly processing-status PDF ─────────────────────────────────── */

export interface PdfItem { p: number; x: number; y: number; s: string }

/**
 * Where a draft stands with SEBI. Sections I–V of the PDF are stages; Section
 * VI holds the week's outcomes, each with its own date.
 */
export type SebiReviewStatus =
  | 'under_review'              // I
  | 'query_raised'              // II — clarifications sought, lead manager's reply awaited
  | 'exchange_approval_awaited' // III — in-principle approval from the exchanges awaited
  | 'other_regulator_awaited'   // IV
  | 'on_hold'                   // V — observations kept in abeyance
  | 'approved'                  // VI — observations issued
  | 'withdrawn'                 // VI
  | 'returned';                 // VI

const SECTION_STATUS: Record<string, SebiReviewStatus | null> = {
  I: 'under_review', II: 'query_raised', III: 'exchange_approval_awaited', IV: 'other_regulator_awaited', V: 'on_hold', VI: null,
};

export interface SebiStatusRow {
  section: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI';
  /** position in its section, as SEBI numbered it */
  serial: number;
  status: SebiReviewStatus;
  company: string;
  leadManager: string;
  issueType: string;
  /** filed through SEBI's confidential pre-filing route */
  preFiling: boolean;
  receivedOn: string | null;
  /** sections I–V: SEBI's last communication on the draft */
  lastCommunicationOn: string | null;
  /** section VI: the date observations were issued, or the draft withdrawn / returned */
  outcomeOn: string | null;
}

export interface SebiStatusReport {
  asOn: string | null;
  rows: SebiStatusRow[];
  /** anything that looked wrong — a non-empty list means the PDF should not be trusted blindly */
  problems: string[];
}

const join = (items: PdfItem[]) => items
  .sort((a, b) => b.y - a.y || a.x - b.x)
  .map((i) => i.s.trim())
  .filter(Boolean)
  .join(' ')
  .replace(/\s+/g, ' ')
  .replace(/\s*-\s*(?=filing|principle)/gi, '-')
  .trim();

/**
 * Read the weekly status PDF from its positioned text items.
 *
 * Each table's columns are taken from ITS OWN header row: Section VI is laid
 * out differently from I–V, so fixed x positions would put its dates in the
 * wrong column. A row is everything between the midpoints to its neighbours'
 * serial numbers, which is what catches a lead manager wrapping above and below.
 */
export function parseSebiStatus(items: PdfItem[]): SebiStatusReport {
  const problems: string[] = [];
  const rows: SebiStatusRow[] = [];
  const asOnItem = items.find((i) => /As on\s+\d{1,2}\s+[A-Za-z]+\s+\d{4}/i.test(i.s));
  const asOn = asOnItem ? sebiDate(/As on\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i.exec(asOnItem.s)![1]) : null;
  if (!asOn) problems.push('The report date ("As on …") was not found.');

  let section: SebiStatusRow['section'] | null = null;
  const pages = [...new Set(items.map((i) => i.p))].sort((a, b) => a - b);
  for (const p of pages) {
    const pageItems = items.filter((i) => i.p === p);
    type Marker = { y: number; kind: 'section'; section: SebiStatusRow['section'] } | { y: number; kind: 'table'; header: PdfItem[] };
    const markers: Marker[] = [];
    for (const it of pageItems) {
      const sm = /^\s*Section\s+(VI|IV|V|I{1,3})\s*:/.exec(it.s);
      if (sm) markers.push({ y: it.y, kind: 'section', section: sm[1] as SebiStatusRow['section'] });
      if (it.s.trim() === 'S.No') {
        markers.push({ y: it.y, kind: 'table', header: pageItems.filter((h) => Math.abs(h.y - it.y) <= 9) });
      }
    }
    markers.sort((a, b) => b.y - a.y);

    for (let mi = 0; mi < markers.length; mi++) {
      const mk = markers[mi];
      if (mk.kind === 'section') { section = mk.section; continue; }
      if (!section) { problems.push(`Page ${p}: a table appears before any section heading.`); continue; }
      const cols = columnsOf(mk.header);
      if (!cols) { problems.push(`Page ${p}: a table header could not be read.`); continue; }
      const top = Math.min(...mk.header.map((h) => h.y)) - 0.5;
      const next = markers[mi + 1];
      const bottom = next ? next.y + 0.5 : -Infinity;
      const region = pageItems.filter((i) => i.y < top && i.y > bottom);
      const anchors = region.filter((i) => i.x < cols.bounds[0] && /^\d+$/.test(i.s.trim())).sort((a, b) => b.y - a.y);
      for (let ai = 0; ai < anchors.length; ai++) {
        const a = anchors[ai];
        const bandTop = ai === 0 ? top : (anchors[ai - 1].y + a.y) / 2;
        const bandBottom = ai === anchors.length - 1 ? bottom : (a.y + anchors[ai + 1].y) / 2;
        const cells: PdfItem[][] = [[], [], [], [], []];
        for (const it of region) {
          if (it === a || it.y >= bandTop || it.y <= bandBottom || it.x < cols.bounds[0]) continue;
          const c = cols.bounds.findIndex((b, bi) => it.x >= b && (bi === cols.bounds.length - 1 || it.x < cols.bounds[bi + 1]));
          if (c >= 0) cells[c].push(it);
        }
        const [company, leadManager, issueType, received, last] = cells.map(join);
        const sec = section;
        let status = SECTION_STATUS[sec];
        let outcomeOn: string | null = null;
        if (sec === 'VI') {
          const om = /(observations? issued|withdrawn|returned)\D*?(\d{1,2}\s+[A-Za-z]+,?\s+\d{4})/i.exec(last);
          if (!om) { problems.push(`Section VI row ${a.s.trim()} (${company}): the outcome could not be read ("${last}").`); continue; }
          status = /withdrawn/i.test(om[1]) ? 'withdrawn' : /returned/i.test(om[1]) ? 'returned' : 'approved';
          outcomeOn = sebiDate(om[2]);
        }
        if (!company) { problems.push(`Section ${sec} row ${a.s.trim()}: no company name.`); continue; }
        rows.push({
          section: sec,
          serial: Number(a.s.trim()),
          status: status!,
          company,
          leadManager,
          issueType: issueType.replace(/^pre-filing$/i, 'Pre-filing'),
          preFiling: /pre-?\s*filing/i.test(issueType),
          receivedOn: sebiDate(received),
          lastCommunicationOn: sec === 'VI' ? null : sebiDate(last),
          outcomeOn,
        });
      }
    }
  }

  // Serial numbers must run 1..n in every section, across pages. A gap means a
  // row was missed — which, unchecked, would read as that company leaving SEBI.
  for (const sec of ['I', 'II', 'III', 'IV', 'V', 'VI'] as const) {
    const serials = rows.filter((r) => r.section === sec).map((r) => r.serial);
    serials.forEach((n, i) => { if (n !== i + 1) problems.push(`Section ${sec}: expected row ${i + 1}, found ${n}.`); });
  }
  if (!rows.length) problems.push('No rows were read from the report.');
  return { asOn, rows, problems };
}

/**
 * Column start boundaries from a header row: [company, leadManager, type,
 * received, last]. Each boundary is the midpoint between neighbouring header
 * starts, because the date columns are centred under their headings and start
 * a little LEFT of them.
 */
function columnsOf(header: PdfItem[]): { bounds: number[] } | null {
  const x = (re: RegExp) => header.find((h) => re.test(h.s.trim()))?.x;
  const sno = x(/^S\.No$/);
  const name = x(/^Name of the Issuer/);
  const lm = x(/^Coordinating LM/);
  const type = x(/^Type of Issue/);
  const recv = x(/^Date of Receipt/);
  if ([sno, name, lm, type, recv].some((v) => v == null)) return null;
  const lastStarts = header.filter((h) => h.x > recv! + 1).map((h) => h.x);
  if (!lastStarts.length) return null;
  const last = Math.min(...lastStarts);
  const mid = (a: number, b: number) => (a + b) / 2;
  return { bounds: [mid(sno!, name!), mid(name!, lm!), mid(lm!, type!), mid(type!, recv!), mid(recv!, last)] };
}

/* ── SEBI's yearly outcome file ─────────────────────────────────────────── */

/**
 * SEBI's archive (Filings → Processing Status → Archives) publishes, once a
 * financial year has ended, ONE file listing every draft offer document SEBI
 * finished with that year: issuer, coordinating lead manager, issue type, the
 * day SEBI received the draft, the outcome (Observation Issued / Issue
 * Returned / Issue Withdrawn) and the outcome's DATE. The weekly report only
 * carries that week's outcomes, so this is the only source for approval dates
 * before we started reading the weekly reports (2026-12-07). The current
 * financial year is not in it until SEBI publishes it, around July.
 *
 * Read the same way as the weekly report: rows anchored by serial numbers,
 * columns from each page's own header, a name wrapping above and below its row.
 */
export interface SebiYearlyRow {
  serial: number;
  company: string;
  leadManager: string;
  issueType: string;
  receivedOn: string | null;
  status: 'approved' | 'withdrawn' | 'returned';
  outcomeOn: string | null;
}

/** "16-12-2024" → "2024-12-16". */
function dmyDate(v: string): string | null {
  const m = /(\d{1,2})-(\d{1,2})-(\d{4})/.exec(v);
  return m ? iso(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

export function parseSebiYearly(items: PdfItem[]): { rows: SebiYearlyRow[]; problems: string[] } {
  const problems: string[] = [];
  const rows: SebiYearlyRow[] = [];
  const pages = [...new Set(items.map((i) => i.p))].sort((a, b) => a - b);
  for (const p of pages) {
    const pageItems = items.filter((i) => i.p === p);
    const sno = pageItems.find((i) => i.s.trim() === 'S.No');
    if (!sno) { problems.push(`Page ${p}: no table header.`); continue; }
    const header = pageItems.filter((h) => Math.abs(h.y - sno.y) <= 14);
    const x = (re: RegExp) => header.find((h) => re.test(h.s.trim()))?.x;
    const starts = [sno.x, x(/^Issuer Company/), x(/^Coordinating LM/), x(/^Type of Issue/), x(/^(Draft OD|Receipt Date)/), x(/^Status/), x(/^(Observation|Return|Withdrawal)/)];
    if (starts.some((v) => v == null)) { problems.push(`Page ${p}: the table header could not be read.`); continue; }
    // The HEADINGS are centred but the TEXT is left-aligned well to their left
    // (the issuer name starts at x 84 under a heading starting at 118), so a
    // midpoint between heading starts falls inside a column. A column starts 30%
    // of the way from the previous heading — measured to fit every column of
    // both yearly files; the row-numbering and unreadable-row checks below
    // catch a layout change.
    const bounds = starts.slice(1).map((s, i) => (starts[i] as number) + 0.3 * ((s as number) - (starts[i] as number)));
    const top = Math.min(...header.map((h) => h.y)) - 0.5;
    const region = pageItems.filter((i) => i.y < top);
    const anchors = region.filter((i) => i.x < bounds[0] && /^\d+$/.test(i.s.trim())).sort((a, b) => b.y - a.y);
    for (let ai = 0; ai < anchors.length; ai++) {
      const a = anchors[ai];
      const bandTop = ai === 0 ? top : (anchors[ai - 1].y + a.y) / 2;
      const bandBottom = ai === anchors.length - 1 ? -Infinity : (a.y + anchors[ai + 1].y) / 2;
      const cells: PdfItem[][] = [[], [], [], [], [], []];
      for (const it of region) {
        if (it === a || it.y >= bandTop || it.y <= bandBottom || it.x < bounds[0]) continue;
        const c = bounds.findIndex((b, bi) => it.x >= b && (bi === bounds.length - 1 || it.x < bounds[bi + 1]));
        if (c >= 0) cells[c].push(it);
      }
      const [company, leadManager, issueType, received, status, outcome] = cells.map(join);
      const st = /withdrawn/i.test(status) ? 'withdrawn' : /returned/i.test(status) ? 'returned' : /observation/i.test(status) ? 'approved' : null;
      if (!company || !st) { problems.push(`Page ${p} row ${a.s.trim()}: could not be read ("${company}", "${status}").`); continue; }
      rows.push({ serial: Number(a.s.trim()), company, leadManager, issueType, receivedOn: dmyDate(received), status: st, outcomeOn: dmyDate(outcome) });
    }
  }
  rows.forEach((r, i) => { if (r.serial !== i + 1) problems.push(`Expected row ${i + 1}, found ${r.serial}.`); });
  if (!rows.length) problems.push('No rows were read.');
  return { rows, problems };
}

/* ── Matching names across sources ────────────────────────────────────── */

/**
 * A company's matching key. SEBI's lists and its status PDF spell one company
 * differently — case, punctuation, "Ltd." for "Limited", and typing errors
 * ("Limitd") — so names are compared on this key. Exact key matches link
 * automatically; anything else goes to the admin review queue, never guessed.
 */
export function companyKey(name: string): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[.,'"()_:–—-]/g, ' ')
    .replace(/\b(limited|limitd|ltd|private|pvt|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
