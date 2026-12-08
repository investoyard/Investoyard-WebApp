/**
 * Which pipeline documents can be attached to the linked catalogue IPO
 * (2026-12-08). Pure, so the rules are tested apart from the database.
 *
 * The operator attaches them with one click in admin → IPO Pipeline. Nothing
 * is attached automatically, and nothing the IPO already holds is touched:
 *
 * - only the NEWEST DRHP (or UDRHP), RHP and prospectus are offered — a
 *   refiled company carries its withdrawn draft too, and attaching both would
 *   put two "DRHP" rows on the public page;
 * - a link the IPO already holds is skipped (`has-link`);
 * - a TYPE the IPO already holds is left alone (`has-type`) — the operator may
 *   have entered a better copy (the issuer's own site, an uploaded PDF), and
 *   replacing it on a click about something else would lose that silently.
 *   It can still be changed on the IPO form.
 *
 * The stored type is the IPO form's own spelling (`DOC_TYPES`): DRHP · RHP ·
 * Prospectus, so an attached row reads exactly like one typed in by hand.
 */

export interface PipelineDocLike { kind: string; filedOn: string; title: string; pdfUrl: string | null; pageUrl: string }
export interface IpoDocLike { type: string; url: string }

export type AttachState = 'new' | 'has-link' | 'has-type';
export interface AttachItem { type: 'DRHP' | 'RHP' | 'Prospectus'; url: string; filedOn: string; title: string; state: AttachState }

const KINDS: { type: AttachItem['type']; kinds: string[] }[] = [
  { type: 'DRHP', kinds: ['drhp', 'udrhp'] },
  { type: 'RHP', kinds: ['rhp'] },
  { type: 'Prospectus', kinds: ['prospectus'] },
];

const norm = (u: string) => u.trim().replace(/\/+$/, '').toLowerCase();

export function attachPlan(pipelineDocs: PipelineDocLike[], ipoDocs: IpoDocLike[]): AttachItem[] {
  const links = new Set(ipoDocs.map((d) => norm(d.url)));
  const types = new Set(ipoDocs.map((d) => d.type.trim().toLowerCase()));
  const out: AttachItem[] = [];
  for (const { type, kinds } of KINDS) {
    const newest = pipelineDocs
      .filter((d) => kinds.includes(d.kind))
      .sort((a, b) => b.filedOn.localeCompare(a.filedOn))[0];
    if (!newest) continue;
    // SEBI's PDF when the detail page gave us one, else SEBI's filing page
    // ('' marks "looked, no PDF"); NSE's documents are the file itself.
    const url = newest.pdfUrl || newest.pageUrl;
    if (!url) continue;
    const state: AttachState = links.has(norm(url)) ? 'has-link' : types.has(type.toLowerCase()) ? 'has-type' : 'new';
    out.push({ type, url, filedOn: newest.filedOn, title: newest.title, state });
  }
  return out;
}
