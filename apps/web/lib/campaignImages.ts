/**
 * Campaign post images that need drawing (IPO Campaign Module, steps 4 and 6),
 * shared by an IPO's campaign page and the Posts due list.
 *
 * Posts sharing a slot, mode, language and image size share one image. A group
 * needs drawing when a post has no image, or its image was drawn from different
 * text; an uploaded image is never redrawn. Posts whose image text still has a
 * gap (live figures not in yet, missing IPO data) are left out.
 */
import type { CampaignPostRow } from '@/lib/tenants-admin';
import { creativeKey, creativeSize, drawCreative, type CreativeSpec } from '@/lib/campaignCreative';
import * as api from '@/lib/tenants-admin';

const IMAGE_SKIP = new Set(['cancelled', 'past', 'posted', 'exported', 'needs_data', 'needs_template', 'awaiting_figures']);

export interface ImageGroup { key: string; campaignId: string; spec: CreativeSpec; specKey: string; posts: CampaignPostRow[]; need: boolean; uploaded: boolean; url: string | null }

export function imageGroups(posts: (CampaignPostRow & { campaignId?: string; logoUrl?: string | null })[], campaignId: string | null, logoUrl: string | null): ImageGroup[] {
  const m = new Map<string, ImageGroup>();
  for (const p of posts) {
    const size = creativeSize(p.platform);
    const c = p.data?.creative;
    if (!size || !c || c.missing?.length || IMAGE_SKIP.has(p.status)) continue;
    const cid = p.campaignId ?? campaignId ?? '';
    const logo = p.logoUrl !== undefined ? p.logoUrl : logoUrl;
    const spec: CreativeSpec = { mode: p.mode, size, lang: p.lang, headline: c.headline, subline: c.subline, points: c.points, dateText: c.dateText, footer: c.footer, logoUrl: logo };
    const key = `${cid}|${p.slotKey}|${p.mode}|${p.lang}|${size}`;
    const g = m.get(key) ?? { key, campaignId: cid, spec, specKey: creativeKey(spec), posts: [], need: false, uploaded: false, url: null };
    g.posts.push(p);
    if (p.imageSource === 'uploaded') { g.uploaded = true; g.url = p.imageUrl; }
    else {
      if (!g.url) g.url = p.imageUrl;
      if (!p.imageUrl || p.checks?.imageSpec !== g.specKey) g.need = true;
    }
    m.set(key, g);
  }
  return [...m.values()];
}

/** Draw and store the images of these groups, one after another. */
export async function drawImageGroups(groups: ImageGroup[], onProgress: (done: number, total: number) => void): Promise<number> {
  const todo = groups.filter((g) => g.need && !g.uploaded && g.campaignId);
  let done = 0;
  for (const g of todo) {
    onProgress(done, todo.length);
    const blob = await drawCreative(g.spec);
    await api.uploadCampaignImage({ campaignId: g.campaignId, postIds: g.posts.map((p) => p.id), file: blob, filename: 'post.jpg', source: 'generated', spec: g.specKey });
    done++;
  }
  return done;
}
