/** Campaign post statuses as the admin screens show them: [chip class, label]. */
export const CAMPAIGN_STATUS: Record<string, [string, string]> = {
  ready: ['ok', 'Ready'],
  approved: ['ok', 'Approved'],
  needs_approval: ['warn', 'Needs approval'],
  rejected: ['bad', 'Rejected'],
  blocked: ['bad', 'Fails a check'],
  needs_image: ['warn', 'Needs image'],
  waiting_template: ['warn', 'Template not approved'],
  needs_data: ['bad', 'Needs data'],
  needs_template: ['bad', 'No template'],
  awaiting_figures: ['brand', 'Waits for live figures'],
  past: ['mut', 'Time passed'],
  cancelled: ['mut', 'Cancelled'],
  posted: ['ok', 'Posted'],
  exported: ['ok', 'Exported'],
};

/** The people who made a post's human change; none of them may approve it. */
export function campaignPreparerIds(p: { edited: boolean; imageSource: string | null; checks: Record<string, any> | null }): string[] {
  const c = p.checks ?? {};
  return [p.edited ? c.editedById : null, p.imageSource === 'uploaded' ? c.imageUploadedById : null].filter(Boolean) as string[];
}
