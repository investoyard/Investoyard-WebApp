import { campaignAsOfLabel, campaignLiveProblems, campaignLiveReading, campaignMilestoneFold, campaignMilestoneValues, campaignMilestones } from './campaignLive';

const table = { rows: [{ key: 'qib', times: 2.4 }, { key: 'nii', times: 0.95 }, { key: 'hni', times: 1.1 }, { key: 'retail', times: 2.1 }], total: { times: 1.85 } };
const asOf = '2026-12-11T07:30:00.000Z'; // 1:00 PM IST

describe('campaignLiveReading', () => {
  it('reads the website table and formats the figures', () => {
    const r = campaignLiveReading(table, asOf);
    expect(r.values).toEqual({ total_x: '1.85', qib_x: '2.40', nii_x: '0.95', retail_x: '2.10', asof: '1:00 PM, 11 Dec' });
    expect(r.cats).toEqual({ qib: 2.4, nii: 0.95, retail: 2.1 });
  });
  it('NII falls back to the one split row when the combined row is dropped', () => {
    const r = campaignLiveReading({ rows: [{ key: 'hni2', times: 3 }], total: { times: 1 } }, asOf);
    expect(r.values.nii_x).toBe('3.00');
    expect(r.values.qib_x).toBeUndefined();
  });
  it('labels in India time', () => {
    expect(campaignAsOfLabel('2026-12-11T13:00:00Z')).toBe('6:30 PM, 11 Dec');
    expect(campaignAsOfLabel(null)).toBe('');
  });
});

describe('campaignLiveProblems', () => {
  const due = Date.parse('2026-12-11T07:30:00Z');
  const pollEnd = Date.parse('2026-12-11T12:30:00Z'); // 18:00 IST
  it('fresh figures pass', () => {
    expect(campaignLiveProblems({ reading: campaignLiveReading(table, asOf), dueMs: due, pollEndMs: pollEnd })).toEqual([]);
  });
  it('no figures, stale figures, a stopped feed and a drop are each held', () => {
    expect(campaignLiveProblems({ reading: campaignLiveReading(null, null), dueMs: due, pollEndMs: pollEnd })[0]).toContain('No subscription');
    const old = campaignLiveReading(table, '2026-12-11T06:30:00Z');
    expect(campaignLiveProblems({ reading: old, dueMs: due, pollEndMs: pollEnd })[0]).toContain('more than 30 minutes old');
    const r = campaignLiveReading(table, asOf);
    expect(campaignLiveProblems({ reading: r, dueMs: due, pollEndMs: pollEnd, feedStopped: 'bse' })[0]).toContain('BSE feed');
    expect(campaignLiveProblems({ reading: r, dueMs: due, pollEndMs: pollEnd, previousTotal: 2 })[0]).toContain('lower than');
    expect(campaignLiveProblems({ reading: r, dueMs: due, pollEndMs: pollEnd, previousTotal: 1.88 })).toEqual([]);
  });
  it('a day-end post after the poll window judges the figures against the window end', () => {
    const dayEnd = Date.parse('2026-12-11T13:00:00Z'); // 18:30 IST
    const r = campaignLiveReading(table, '2026-12-11T12:29:00Z'); // 17:59
    expect(campaignLiveProblems({ reading: r, dueMs: dayEnd, pollEndMs: pollEnd })).toEqual([]);
  });
});

describe('milestones', () => {
  const plat = { overall: [1, 2, 5, 10], categories: true };
  it('posts only the highest new overall threshold and records the ones jumped past', () => {
    const r = campaignLiveReading({ rows: [{ key: 'retail', times: 2.1 }, { key: 'qib', times: 0.5 }], total: { times: 5.3 } }, asOf);
    const m = campaignMilestones(plat, r, new Set(['overall:1']));
    expect(m.post.map((x) => x.key)).toEqual(['overall:5', 'cat:retail']);
    expect(m.passed.map((x) => x.key)).toEqual(['overall:2']);
    expect(campaignMilestones(plat, r, new Set(['overall:1', 'overall:2', 'overall:5', 'cat:retail'])).post).toEqual([]);
  });
  it('wording', () => {
    const r = campaignLiveReading(table, asOf);
    expect(campaignMilestoneValues({ key: 'overall:1', kind: 'overall', threshold: 1 }, r).values.milestone_title).toBe('Fully Subscribed');
    expect(campaignMilestoneValues({ key: 'overall:10', kind: 'overall', threshold: 10 }, r).values.milestone_text).toBe('subscribed 10x');
    const c = campaignMilestoneValues({ key: 'cat:qib', kind: 'category', threshold: 1, cat: 'qib' }, r);
    expect(c.stageKey).toBe('milestone_category');
    expect(c.values).toEqual({ category: 'QIB', category_x: '2.40' });
  });
  it('folds into a snapshot within 45 minutes or past the daily limit', () => {
    const now = Date.parse('2026-12-11T07:00:00Z');
    expect(campaignMilestoneFold({ nowMs: now, nextSnapshotMs: now + 40 * 60_000, liveToday: 0, maxLivePerDay: 3 }).fold).toBe(true);
    expect(campaignMilestoneFold({ nowMs: now, nextSnapshotMs: now + 60 * 60_000, liveToday: 3, maxLivePerDay: 3 }).fold).toBe(true);
    expect(campaignMilestoneFold({ nowMs: now, nextSnapshotMs: now + 60 * 60_000, liveToday: 1, maxLivePerDay: 3 }).fold).toBe(false);
  });
});
