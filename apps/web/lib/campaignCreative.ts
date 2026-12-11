/**
 * Campaign post images (IPO Campaign Module step 4, 2026-12-11).
 *
 * Drawn in the browser on a canvas, from the image text the API filled for
 * each post. The browser's text engine joins Gujarati letters correctly, which
 * simple image libraries do not; Phase 3 (posting directly to the platforms)
 * will need the same drawing on the server.
 *
 * Two designs:
 *   Brand  Investoyard indigo with the gold accent and the Investoyard logo.
 *   Ghost  a neutral white card with a teal accent and nothing that
 *          identifies Investoyard.
 * Two sizes: square 1080 x 1080 (Instagram, Facebook, WhatsApp) and wide
 * 1200 x 675 (X, LinkedIn). The issuer's own logo goes top-right when the IPO
 * has one.
 */

export type CreativeSize = 'square' | 'wide';
export interface CreativeSpec {
  mode: 'brand' | 'ghost';
  size: CreativeSize;
  lang: string;
  headline: string;
  subline: string;
  points: string[];
  dateText: string;
  footer: string;
  logoUrl?: string | null;
}

export const CREATIVE_PX: Record<CreativeSize, [number, number]> = { square: [1080, 1080], wide: [1200, 675] };

/** Which image a platform takes; YouTube Shorts get no still image. */
export function creativeSize(platform: string): CreativeSize | null {
  if (platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp') return 'square';
  if (platform === 'x' || platform === 'linkedin') return 'wide';
  return null;
}

/** A short stable key for a spec: when it changes, the drawn image is out of date. */
export function creativeKey(spec: CreativeSpec): string {
  const s = JSON.stringify([spec.mode, spec.size, spec.lang, spec.headline, spec.subline, spec.points, spec.dateText, spec.footer, spec.logoUrl ?? '', 'v1']);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `c1-${h.toString(16).padStart(8, '0')}-${s.length}`;
}

const GU_FALLBACK = '"Nirmala UI", "Noto Sans Gujarati", "Shruti", "Arial Unicode MS", sans-serif';

function fontStacks(): { sans: string; display: string } {
  if (typeof document === 'undefined') return { sans: `Inter, ${GU_FALLBACK}`, display: `Inter, ${GU_FALLBACK}` };
  const sans = getComputedStyle(document.body).fontFamily || 'Inter, sans-serif';
  const display = getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim() || sans;
  return { sans: `${sans}, ${GU_FALLBACK}`, display: `${display}, ${GU_FALLBACK}` };
}

function loadImage(url: string, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Break text into lines that fit `maxW`, at most `maxLines`, the last ending in … when cut. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  return lines;
}

/** Largest font size between max and min at which the text fits in `maxLines`. */
function fit(ctx: CanvasRenderingContext2D, text: string, family: string, weight: number, max: number, min: number, maxW: number, maxLines: number) {
  for (let size = max; size >= min; size -= 2) {
    ctx.font = `${weight} ${size}px ${family}`;
    const lines = wrap(ctx, text, maxW, 99);
    if (lines.length <= maxLines) return { size, lines };
  }
  ctx.font = `${weight} ${min}px ${family}`;
  return { size: min, lines: wrap(ctx, text, maxW, maxLines) };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawLogoPlate(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number, border: string) {
  ctx.save();
  roundRect(ctx, x, y, size, size, size * 0.18);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.stroke();
  const pad = size * 0.12;
  const box = size - pad * 2;
  const r = Math.min(box / img.naturalWidth, box / img.naturalHeight);
  const w = img.naturalWidth * r; const h = img.naturalHeight * r;
  ctx.drawImage(img, x + (size - w) / 2, y + (size - h) / 2, w, h);
  ctx.restore();
}

/** Draw one image and return it as a JPEG. */
export async function drawCreative(spec: CreativeSpec): Promise<Blob> {
  const [W, H] = CREATIVE_PX[spec.size];
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  if (typeof document !== 'undefined' && document.fonts?.ready) await document.fonts.ready;
  const f = fontStacks();
  const brand = spec.mode === 'brand';
  const wide = spec.size === 'wide';
  const M = wide ? 56 : 72; // outer margin
  const ink = brand ? '#ffffff' : '#111827';
  const accent = brand ? '#ffcb32' : '#0f766e';
  const muted = brand ? 'rgba(255,255,255,.78)' : '#4b5563';

  // background
  if (brand) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#3c2e7e'); g.addColorStop(1, '#251a58');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = 0.12; ctx.fillStyle = '#ffcb32';
    ctx.beginPath(); ctx.arc(W - (wide ? 90 : 120), H - (wide ? 40 : 60), wide ? 260 : 380, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else {
    ctx.fillStyle = '#f7f8fa'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = accent; ctx.fillRect(0, 0, wide ? 16 : 20, H);
  }

  // logos
  const [own, company] = await Promise.all([
    brand ? loadImage('/investoyard-logo-light.svg', false) : Promise.resolve(null),
    spec.logoUrl ? loadImage(spec.logoUrl, true) : Promise.resolve(null),
  ]);
  const plate = wide ? 112 : 150;
  if (own) {
    const lw = wide ? 230 : 300;
    ctx.drawImage(own, M, M - 4, lw, lw * (own.naturalHeight / own.naturalWidth || 39 / 221));
  } else if (!brand) {
    ctx.font = `700 ${wide ? 22 : 26}px ${f.sans}`;
    ctx.fillStyle = accent;
    ctx.fillText('IPO UPDATE', M, M + (wide ? 18 : 22));
  }
  if (company) drawLogoPlate(ctx, company, W - M - plate, M - 16, plate, brand ? 'rgba(255,255,255,.4)' : '#e5e7eb');

  // text block
  const textW = W - M * 2;
  let y = wide ? 190 : 290;
  const head = fit(ctx, spec.headline, f.display, 800, wide ? 64 : 84, wide ? 40 : 52, textW - (wide ? 140 : 0), wide ? 2 : 3);
  ctx.fillStyle = ink;
  ctx.font = `800 ${head.size}px ${f.display}`;
  ctx.textBaseline = 'alphabetic';
  for (const line of head.lines) { ctx.fillText(line, M, y); y += head.size * 1.12; }

  if (spec.subline) {
    y += wide ? 6 : 10;
    const sub = fit(ctx, spec.subline, f.sans, 700, wide ? 36 : 46, wide ? 26 : 32, textW, 2);
    ctx.fillStyle = accent;
    ctx.font = `700 ${sub.size}px ${f.sans}`;
    for (const line of sub.lines) { ctx.fillText(line, M, y + sub.size * 0.4); y += sub.size * 1.2; }
  }

  y += wide ? 24 : 40;
  const pts = spec.points.filter(Boolean).slice(0, 3);
  const pSize = wide ? 30 : 38;
  ctx.font = `500 ${pSize}px ${f.sans}`;
  for (const p of pts) {
    const lines = wrap(ctx, p, textW - (wide ? 48 : 56), wide ? 1 : 2);
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(M + 10, y - pSize * 0.33, wide ? 8 : 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ink;
    for (const line of lines) { ctx.fillText(line, M + (wide ? 36 : 44), y); y += pSize * 1.25; }
    y += wide ? 6 : 12;
  }

  // date pill
  const footSize = wide ? 18 : 23;
  ctx.font = `${footSize}px ${f.sans}`;
  const footLines = wrap(ctx, spec.footer, textW, 2);
  const footTop = H - M + 10 - footLines.length * footSize * 1.35;
  if (spec.dateText) {
    const dSize = wide ? 26 : 32;
    ctx.font = `700 ${dSize}px ${f.sans}`;
    const tw = ctx.measureText(spec.dateText).width;
    const ph = dSize * 1.8; const pw = tw + dSize * 1.6;
    const py = Math.max(y + 4, footTop - ph - (wide ? 18 : 28));
    roundRect(ctx, M, py, pw, ph, ph / 2);
    ctx.fillStyle = brand ? '#ffcb32' : accent;
    ctx.fill();
    ctx.fillStyle = brand ? '#2a1f5e' : '#ffffff';
    ctx.fillText(spec.dateText, M + dSize * 0.8, py + ph / 2 + dSize * 0.36);
  }

  // footer
  ctx.font = `${footSize}px ${f.sans}`;
  ctx.fillStyle = muted;
  let fy = footTop + footSize;
  for (const line of footLines) { ctx.fillText(line, M, fy); fy += footSize * 1.35; }

  // JPEG, not PNG: the gradient makes a PNG about 1 MB, a JPEG at this quality about 150 KB
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the image.'))), 'image/jpeg', 0.92));
}
