import { alertEmail } from './alert-email';
import { istStamp } from './email-layout';

const OPENED = new Date('2026-12-09T04:30:22Z'); // 10:00 am IST
const CLEARED = new Date('2026-12-09T04:35:21Z');

describe('alertEmail', () => {
  it('a critical alert: badge, the alert type, title, when, and the detail as paragraphs', () => {
    const m = alertEmail({
      tone: 'critical', kind: 'login-rejected', openedAt: OPENED,
      title: 'BSE rejected our login for AIRAN FINSTOCKS',
      detail: 'BSE answered "Change Password".\nEverything using this login is paused.',
    });
    expect(m.html).toContain('>Action needed<');
    expect(m.html).toContain('Exchange rejected our login');
    expect(m.html).toContain('BSE rejected our login for AIRAN FINSTOCKS');
    expect(m.html).toContain('Since 9 Dec 2026, 10:00 am IST');
    expect(m.html).toContain('BSE answered &quot;Change Password&quot;.</div>');
    expect(m.html).toContain('>Everything using this login is paused.</div>');
    expect(m.text.startsWith('Action needed — Exchange rejected our login')).toBe(true);
  });

  it('a warning is badged as a warning', () => {
    const m = alertEmail({ tone: 'warning', kind: 'login-failing', title: 'NSE calls keep failing', detail: 'Timeouts for 10 minutes.' });
    expect(m.html).toContain('>Warning<');
    expect(m.html).not.toContain('Action needed');
  });

  it('a resolved alert leads with why it cleared and keeps the original in a box', () => {
    const m = alertEmail({
      tone: 'resolved', kind: 'feed-stopped', openedAt: OPENED, resolvedAt: CLEARED,
      title: 'BSE subscription figures for MEHTAHITEC stopped updating',
      detail: 'BSE has not changed for 20 minutes.', note: 'The feed is updating again.',
    });
    expect(m.html).toContain('>Resolved<');
    expect(m.html).toContain('Alert resolved');
    expect(m.html.indexOf('The feed is updating again.')).toBeLessThan(m.html.indexOf('Original alert'));
    expect(m.html.indexOf('Original alert')).toBeLessThan(m.html.indexOf('BSE has not changed'));
    expect(m.html).toContain('Opened 9 Dec 2026, 10:00 am IST · Resolved 9 Dec 2026, 10:05 am IST');
    expect(m.text).toContain('The feed is updating again.\n\nOriginal alert:\nBSE has not changed for 20 minutes.');
  });

  it('a test says it is a test', () => {
    const m = alertEmail({ tone: 'test', kind: 'pipeline-fetch', title: 'IPO pipeline fetch failed', detail: 'This is a test of this alert email. Nothing is wrong.' });
    expect(m.html).toContain('>Test<');
    expect(m.html).toContain('Test alert');
  });

  it('a plain notice has no alert type line', () => {
    const m = alertEmail({ tone: 'info', title: 'Something to know', detail: 'Details.' });
    expect(m.html).toContain('>Notice<');
    expect(m.text.split('\n')[0]).toBe('Notice');
  });

  it('escapes everything and carries no admin link or footer line', () => {
    const m = alertEmail({ tone: 'critical', kind: 'no-reservation', title: 'A & B <x>', detail: '<script>alert(1)</script>' });
    expect(m.html).toContain('A &amp; B &lt;x&gt;');
    expect(m.html).not.toContain('<script>');
    for (const part of [m.text, m.html]) {
      expect(part).not.toMatch(/Provider Keys|recipients are set|admin dashboard/i);
    }
  });

  it('stamps times in IST whatever the server zone', () => {
    expect(istStamp(new Date('2026-12-09T11:45:00Z'))).toBe('9 Dec 2026, 5:15 pm IST');
  });
});
