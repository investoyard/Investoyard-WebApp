/**
 * The "new approvals" email (2026-12-08): one notice per fetch that recorded
 * at least one new approval, listing each company once. Pure, so the wording
 * is tested apart from the mailer.
 *
 * It goes to the operator-alert recipients — this is news for the team that
 * enters IPOs, not a message to investors. Approval is not an endorsement, and
 * the email says what the next step is: add the IPO to the catalogue when it is
 * not there yet.
 */

export interface ApprovalItem {
  company: string;
  board: string;
  /** the approval day when the regulator gave one; NSE never does */
  approvedOn: string | null;
  /** the catalogue IPO, when the company is already linked to one */
  ipoSymbol: string | null;
  /** the newest draft offer document */
  docUrl: string | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string | null) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const [y, m, dd] = d.split('-').map(Number);
  return `${dd} ${MONTHS[m - 1]} ${y}`;
};

export function approvalEmail(items: ApprovalItem[], adminUrl: string): { subject: string; body: string } | null {
  const seen = new Set<string>();
  const list = items.filter((i) => { const k = `${i.board}|${i.company}`; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!list.length) return null;
  const n = list.length;
  const subject = `IPO pipeline: ${n} new approval${n === 1 ? '' : 's'} — ${list.slice(0, 2).map((i) => i.company).join(', ')}${n > 2 ? ` and ${n - 2} more` : ''}`;
  const lines = list.map((i) => {
    const reg = i.board === 'sme' ? 'NSE Emerge' : 'SEBI';
    const when = day(i.approvedOn) ?? 'date not published';
    const where = i.ipoSymbol ? `in the catalogue as ${i.ipoSymbol}` : 'not in the catalogue yet — add it when its RHP arrives';
    return `• ${i.company} (${i.board === 'sme' ? 'SME' : 'Mainboard'}) — approved by ${reg}, ${when}; ${where}.${i.docUrl ? `\n  Draft: ${i.docUrl}` : ''}`;
  });
  const body = `${n === 1 ? 'A company' : `${n} companies`} in the IPO pipeline ${n === 1 ? 'has' : 'have'} been approved:\n\n${lines.join('\n')}\n\n`
    + `“Approved” means SEBI has issued its observations (Mainboard) or NSE has given its in-principle approval (SME). It is not an endorsement of the issue.\n\n`
    + `See them in admin: ${adminUrl}`;
  return { subject, body };
}
