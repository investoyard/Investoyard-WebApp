/* JEST, not vitest — describe/it/expect come from the globals; import nothing else. */
import {
  ALERT_MAX_RECIPIENTS, OPERATOR_ALERT_KINDS, OPERATOR_ALERT_TYPES,
  alertRecipients, alertRoutingProblems, cleanAlertRouting, isOperatorAlertKind, parseEmailList,
} from './operatorAlerts';

const FALLBACK = ['owner@example.com'];

describe('operator alert types', () => {
  it('lists every kind once, with a distinct label', () => {
    expect(new Set(OPERATOR_ALERT_KINDS).size).toBe(OPERATOR_ALERT_KINDS.length);
    expect(new Set(OPERATOR_ALERT_TYPES.map((t) => t.label)).size).toBe(OPERATOR_ALERT_TYPES.length);
    expect(OPERATOR_ALERT_KINDS).toEqual([
      'login-rejected', 'login-failing', 'feed-stopped', 'no-reservation', 'pipeline-fetch', 'pipeline-approval', 'pipeline-drhp',
      'campaign-live-ready', 'campaign-held',
    ]);
  });

  it('recognises a kind and refuses anything else', () => {
    expect(isOperatorAlertKind('feed-stopped')).toBe(true);
    expect(isOperatorAlertKind('FEED-STOPPED')).toBe(false);
    expect(isOperatorAlertKind(undefined)).toBe(false);
  });
});

describe('parseEmailList', () => {
  it('splits on commas, semicolons and spaces, and drops duplicates whatever their case', () => {
    expect(parseEmailList('a@x.com, b@y.in;c@z.co  A@X.com\n')).toEqual({
      valid: ['a@x.com', 'b@y.in', 'c@z.co'], invalid: [],
    });
  });

  it('reports what is not an address rather than skipping it', () => {
    expect(parseEmailList('a@x.com, bhavik@, ops')).toEqual({ valid: ['a@x.com'], invalid: ['bhavik@', 'ops'] });
  });

  it('treats blank and missing as an empty list', () => {
    expect(parseEmailList('  ')).toEqual({ valid: [], invalid: [] });
    expect(parseEmailList(undefined)).toEqual({ valid: [], invalid: [] });
  });
});

describe('alertRecipients', () => {
  it('sends every alert to the fallback when the card is off or was never saved', () => {
    for (const k of OPERATOR_ALERT_KINDS) expect(alertRecipients(null, k, FALLBACK)).toEqual(FALLBACK);
  });

  it('uses the default list for a row left blank', () => {
    const s = { emails: 'a@x.com, b@x.com', routes: { 'feed-stopped': { on: true, emails: '' } } };
    expect(alertRecipients(s, 'feed-stopped', FALLBACK)).toEqual(['a@x.com', 'b@x.com']);
  });

  it("uses ONLY a row's own list when it has one — it replaces the default, it does not add to it", () => {
    const s = { emails: 'a@x.com', routes: { 'pipeline-approval': { on: true, emails: 'content@x.com' } } };
    expect(alertRecipients(s, 'pipeline-approval', FALLBACK)).toEqual(['content@x.com']);
  });

  it('returns nobody for an alert whose email is switched off, even with addresses typed in', () => {
    const s = { emails: 'a@x.com', routes: { 'feed-stopped': { on: false, emails: 'b@x.com' } } };
    expect(alertRecipients(s, 'feed-stopped', FALLBACK)).toEqual([]);
  });

  it('keeps a kind with no saved row ON, so an alert type added later is never dropped', () => {
    const s = { emails: 'a@x.com', routes: {} };
    expect(alertRecipients(s, 'login-rejected', FALLBACK)).toEqual(['a@x.com']);
  });

  it('falls back to the built-in address when the default box is empty', () => {
    expect(alertRecipients({ emails: '', routes: {} }, 'login-failing', FALLBACK)).toEqual(FALLBACK);
  });

  it('never hands back the caller\'s own fallback array to be mutated', () => {
    const out = alertRecipients(null, 'login-failing', FALLBACK);
    out.push('x@y.com');
    expect(FALLBACK).toEqual(['owner@example.com']);
  });
});

describe('alertRoutingProblems', () => {
  it('passes a clean configuration', () => {
    expect(alertRoutingProblems({
      emails: 'a@x.com',
      routes: { 'feed-stopped': { on: false, emails: '' }, 'pipeline-approval': { on: true, emails: 'c@x.com' } },
    })).toEqual([]);
  });

  it('names each bad address and the row it is on', () => {
    expect(alertRoutingProblems({
      emails: 'bhavik@',
      routes: { 'pipeline-approval': { on: true, emails: 'ok@x.com, nope, also bad' } },
    })).toEqual([
      'Default recipients: "bhavik@" is not an email address.',
      'New SEBI / NSE approvals: "nope", "also", "bad" are not email addresses.',
    ]);
  });

  it(`refuses more than ${ALERT_MAX_RECIPIENTS} addresses in one box`, () => {
    const many = Array.from({ length: ALERT_MAX_RECIPIENTS + 1 }, (_, i) => `u${i}@x.com`).join(', ');
    expect(alertRoutingProblems({ emails: many })).toEqual([`Default recipients: at most ${ALERT_MAX_RECIPIENTS} addresses.`]);
  });
});

describe('cleanAlertRouting', () => {
  it('keeps known kinds only, makes `on` a boolean and tidies the lists', () => {
    const out = cleanAlertRouting({
      emails: ' a@x.com ;b@x.com ',
      routes: {
        'feed-stopped': { on: false },
        'login-rejected': { emails: 'c@x.com  C@x.com' },
        // a kind the server does not know must not be stored
        ...({ 'made-up': { on: true, emails: 'd@x.com' } } as any),
      },
    });
    expect(out).toEqual({
      emails: 'a@x.com, b@x.com',
      routes: {
        'feed-stopped': { on: false, emails: '' },
        'login-rejected': { on: true, emails: 'c@x.com' },
      },
    });
  });
});
