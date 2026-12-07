import { allotmentResult, last4, maskUpi } from './partner-read.util';

describe('allotmentResult — one rule for the allotment API and the application lookup', () => {
  const at = new Date('2026-11-24T12:00:00Z');

  it('is pending until a result is recorded, whatever the status says', () => {
    const r = allotmentResult({ status: 'upi_blocked' }, 12, false);
    expect(r).toMatchObject({ result: 'pending', allottedLots: null, allottedShares: null, recordedAt: null, registrarFileReceived: false });
  });

  it('allotted: lots become shares at the IPO lot size', () => {
    const r = allotmentResult({ status: 'allotted', allottedAt: at, allottedLots: 2, allottedAmount: '26856', refundAmount: 0 }, 12, true);
    expect(r).toMatchObject({ result: 'allotted', allottedLots: 2, allottedShares: 24, allottedAmount: 26856, refundAmount: 0, registrarFileReceived: true });
  });

  it('a registrar reason makes it rejected, no reason makes it not allotted', () => {
    expect(allotmentResult({ status: 'not_allotted', allottedAt: at, allottedLots: 0, allotmentReason: 'PAN MISMATCH' }, 12, true).result).toBe('rejected');
    expect(allotmentResult({ status: 'not_allotted', allottedAt: at, allottedLots: 0 }, 12, true).result).toBe('not_allotted');
  });
});

describe('masking in partner reads', () => {
  it('maskUpi keeps two letters and the handle', () => {
    expect(maskUpi('ravikumar@okhdfcbank')).toBe('ra****@okhdfcbank');
    expect(maskUpi('r@ybl')).toBe('r****@ybl');
    expect(maskUpi('no-handle')).toBe('****');
    expect(maskUpi('@ybl')).toBe('****');
  });

  it('last4 shows only the last four', () => {
    expect(last4('1203450012345678')).toBe('•••• 5678');
    expect(last4('')).toBe('');
  });
});
