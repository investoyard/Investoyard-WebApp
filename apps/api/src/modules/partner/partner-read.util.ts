/**
 * The allotment outcome of one of our applications, as a partner reads it.
 *
 * One function for the allotment API and the application lookup, so the two
 * cannot disagree about what "rejected" or "pending" means.
 *
 * `result`: allotted · not_allotted (lost the draw) · rejected (the registrar
 * gave a reason) · pending (no result recorded yet). `registrarFileReceived`
 * tells "the registrar has not published" apart from "published, and we could
 * not match this application".
 */
export interface AllotmentResult {
  result: 'allotted' | 'not_allotted' | 'rejected' | 'pending';
  reason: string | null;
  allottedLots: number | null;
  allottedShares: number | null;
  allottedAmount: number | null;
  refundAmount: number | null;
  recordedAt: Date | null;
  registrarFileReceived: boolean;
}

export function allotmentResult(
  r: { status: string; allottedAt?: Date | null; allottedLots?: number | null; allotmentReason?: string | null; allottedAmount?: unknown; refundAmount?: unknown },
  lotSize: number | null | undefined,
  registrarFileReceived: boolean,
): AllotmentResult {
  const recorded = !!r.allottedAt;
  const lots = recorded ? (r.allottedLots ?? 0) : null;
  return {
    result: !recorded ? 'pending' : r.status === 'allotted' ? 'allotted' : r.allotmentReason ? 'rejected' : 'not_allotted',
    reason: r.allotmentReason ?? null,
    allottedLots: lots,
    allottedShares: lots == null ? null : lots * (lotSize ?? 0),
    allottedAmount: recorded && r.allottedAmount != null ? Number(r.allottedAmount) : null,
    refundAmount: recorded && r.refundAmount != null ? Number(r.refundAmount) : null,
    recordedAt: r.allottedAt ?? null,
    registrarFileReceived,
  };
}

/** `•••• 4567` — the last four of a client ID or account number. */
export function last4(v: string): string {
  const s = String(v ?? '').replace(/\s+/g, '');
  return s ? `•••• ${s.slice(-4)}` : '';
}

/** `ab****@okhdfc` — enough to recognise a UPI ID, not enough to use it. */
export function maskUpi(v: string): string {
  const s = String(v ?? '').trim();
  const at = s.lastIndexOf('@');
  if (at <= 0) return '****';
  const name = s.slice(0, at);
  return `${name.slice(0, Math.min(2, name.length))}****${s.slice(at)}`;
}
