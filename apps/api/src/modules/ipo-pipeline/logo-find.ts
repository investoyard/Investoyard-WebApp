/**
 * Finding a pipeline company's logo from its own website (2026-12-09).
 *
 * The website comes from the company's DRHP, so the site is the issuer's own and
 * not a guess. What we take from it is the app icon the site publishes for phones
 * (`apple-touch-icon`) or a large declared icon — square, and big enough to look
 * like a logo rather than a 16px favicon. Operator decision: an auto logo is shown
 * straight away; an uploaded one always wins and an auto one can be removed.
 *
 * SVG is deliberately NOT taken. The file is re-served from the API's own origin,
 * and an SVG opened directly there could run script; the operator can still upload
 * one by hand. Pure helpers here; the fetching lives in the service.
 */

export interface ImageInfo { type: 'png' | 'jpeg' | 'webp' | 'ico'; width: number; height: number }

/** Type and pixel size from the file's own header — never trust a URL's extension. */
export function imageInfo(b: Buffer): ImageInfo | null {
  if (b.length < 24) return null;
  // PNG: 8-byte signature, then IHDR with width/height big-endian.
  if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) {
    return { type: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  // JPEG: walk the markers to the first SOFn.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let p = 2;
    while (p + 9 < b.length) {
      if (b[p] !== 0xff) { p++; continue; }
      const m = b[p + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
      const len = b.readUInt16BE(p + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { type: 'jpeg', height: b.readUInt16BE(p + 5), width: b.readUInt16BE(p + 7) };
      }
      p += 2 + len;
    }
    return null;
  }
  // WEBP: RIFF....WEBP then VP8 / VP8L / VP8X.
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' && b.length >= 30) {
    const chunk = b.toString('latin1', 12, 16);
    if (chunk === 'VP8X') return { type: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (chunk === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { type: 'webp', width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (chunk === 'VP8 ') return { type: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    return null;
  }
  // ICO: reserved 0, type 1, count; the largest entry (a 0 byte means 256).
  if (b.readUInt16LE(0) === 0 && b.readUInt16LE(2) === 1) {
    const n = b.readUInt16LE(4);
    if (!n || b.length < 6 + 16 * n) return null;
    let best = 0;
    for (let i = 0; i < n; i++) {
      const w = b[6 + 16 * i] || 256;
      const h = b[7 + 16 * i] || 256;
      best = Math.max(best, Math.min(w, h));
    }
    return { type: 'ico', width: best, height: best };
  }
  return null;
}

export const LOGO_MIN_PX = 96;
export const LOGO_MAX_BYTES = 1024 * 1024;

/** Good enough to show as a logo: big and roughly square. */
export function goodLogo(i: ImageInfo | null): boolean {
  if (!i || !i.width || !i.height) return false;
  const r = i.width / i.height;
  return Math.min(i.width, i.height) >= LOGO_MIN_PX && r >= 0.6 && r <= 1.67;
}

/**
 * A site's own header logo is usually a WORDMARK — wide, not square (Gujarat
 * Victory's is 594×91). Smaller companies rarely publish a large app icon, so
 * this is the common case; accepted when it is legible: at least 96 px wide,
 * 32 px tall, and no wider than 8:1.
 */
export function goodWordmark(i: ImageInfo | null): boolean {
  if (!i || !i.width || !i.height || i.type === 'ico') return false;
  const r = i.width / i.height;
  return i.width >= LOGO_MIN_PX && i.height >= 32 && r >= 0.6 && r <= 8;
}

export interface LogoCandidate { url: string; kind: 'icon' | 'wordmark' }

const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[2] ?? m[3] ?? m[4] ?? '').trim() : '';
};

/**
 * Icon candidates from a home page's <link> tags, best first: apple-touch-icons,
 * then icons that declare a size of 96px or more, then the conventional
 * /apple-touch-icon.png. Only http(s) URLs on any host (a CDN is normal).
 */
export function iconCandidates(html: string, pageUrl: string): string[] {
  html = unescapeJsonHtml(html);
  const out: { url: string; score: number }[] = [];
  const small: string[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = attr(tag, 'rel').toLowerCase();
    const href = attr(tag, 'href');
    if (!href || !/icon/.test(rel)) continue;
    if (/\.svg(\?|$)/i.test(href) || /svg/i.test(attr(tag, 'type'))) continue;
    let url: string;
    try { url = new URL(href, pageUrl).toString(); } catch { continue; }
    if (!/^https?:\/\//i.test(url)) continue;
    const sizes = attr(tag, 'sizes').match(/(\d+)\s*x\s*(\d+)/i);
    const px = sizes ? Math.min(Number(sizes[1]), Number(sizes[2])) : 0;
    const apple = rel.includes('apple-touch-icon');
    if (!apple && px && px < LOGO_MIN_PX) { small.push(url); continue; }
    out.push({ url, score: (apple ? 1000 : 0) + px });
  }
  // WordPress "site icon": the page lists the 32 px size; the same file exists
  // at 192/270/180 px and at full size beside it.
  for (const u of [...small, ...out.map((c) => c.url)]) {
    const m = u.match(/^(.*?)-(?:16|32)x(?:16|32)((?:-\d+)?\.(?:png|jpe?g|webp))(\?.*)?$/i);
    if (!m) continue;
    for (const px of [192, 270, 180]) out.push({ url: `${m[1]}-${px}x${px}${m[2]}`, score: 500 + px });
    out.push({ url: `${m[1]}${m[2]}`, score: 400 });
  }
  try { out.push({ url: new URL('/apple-touch-icon.png', pageUrl).toString(), score: 1 }); } catch { /* bad page url */ }
  return [...new Map(out.sort((a, b) => b.score - a.score).map((c) => [c.url, c])).keys()].slice(0, 8);
}

/** Pages often carry the same markup JSON-escaped inside a script (\" and \/). */
function unescapeJsonHtml(html: string): string {
  return String(html ?? '').replace(/\\\//g, '/').replace(/\\"/g, '"');
}

/**
 * The page's own logo image: the FIRST <img> (in page order, so the header's,
 * not a client or partner logo further down) whose file name, alt, class or id
 * says "logo". Lazy-loading attributes are read too; SVG and data: URIs are not.
 */
export function logoImageCandidates(html: string, pageUrl: string): string[] {
  const out: string[] = [];
  // Only the page's HEADER: lower down, a "logo" image is usually a client's,
  // a partner's or a subsidiary's (Tata Motors' page lists its subsidiaries'
  // logos below an SVG brand mark we cannot take). With no <header> element,
  // the first third of the page stands in for it.
  const page = unescapeJsonHtml(html);
  const headEnd = page.search(/<\/header>/i);
  const head = headEnd > 0 ? page.slice(0, headEnd) : page.slice(0, Math.ceil(page.length / 3));
  for (const tag of head.match(/<img\b[^>]*>/gi) ?? []) {
    const srcs = [attr(tag, 'data-orig-src'), attr(tag, 'data-src'), attr(tag, 'data-lazy-src'), attr(tag, 'src'), attr(tag, 'srcset').split(/[\s,]/)[0]]
      .filter((u) => u && !/^data:/i.test(u));
    const src = srcs[0];
    if (!src || /\.svg(\?|$)/i.test(src)) continue;
    const hint = `${src.split('?')[0].split('/').pop()} ${attr(tag, 'alt')} ${attr(tag, 'class')} ${attr(tag, 'id')}`;
    if (!/logo/i.test(hint)) continue;
    let url: string;
    try { url = new URL(src, pageUrl).toString(); } catch { continue; }
    if (!/^https?:\/\//i.test(url) || out.includes(url)) continue;
    out.push(url);
    if (out.length >= 2) break;
  }
  return out;
}

/** Everything worth trying, best first: large icons, then the header wordmark, then the conventional path. */
export function logoCandidates(html: string, pageUrl: string): LogoCandidate[] {
  const icons = iconCandidates(html, pageUrl);
  const conventional = icons.filter((u) => /\/apple-touch-icon\.png$/.test(u));
  return [
    ...icons.filter((u) => !conventional.includes(u)).map((url) => ({ url, kind: 'icon' as const })),
    ...logoImageCandidates(html, pageUrl).map((url) => ({ url, kind: 'wordmark' as const })),
    ...conventional.map((url) => ({ url, kind: 'icon' as const })),
  ];
}
