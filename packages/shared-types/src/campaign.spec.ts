import {
  CAMPAIGN_POST_TYPES, DEFAULT_CAMPAIGN_PLANS, campaignSettingsDiff, campaignSettingsProblems,
  mergeCampaignSettings, templatePlaceholders, xLength,
} from './campaign';

const plan = (k: string) => DEFAULT_CAMPAIGN_PLANS.find((p) => p.key === k)!.settings;

describe('default campaign plans', () => {
  it('all three pass their own checks', () => {
    for (const p of DEFAULT_CAMPAIGN_PLANS) expect(campaignSettingsProblems(p.settings)).toEqual([]);
  });

  it('each plan contains the one below it', () => {
    const onKeys = (k: string) => CAMPAIGN_POST_TYPES.filter((t) => plan(k).posts[t.key]).map((t) => t.key);
    for (const k of onKeys('silver')) expect(onKeys('gold')).toContain(k);
    for (const k of onKeys('gold')) expect(onKeys('platinum')).toContain(k);
    expect(onKeys('silver')).toHaveLength(5);
  });

  it('matches the agreed snapshot times', () => {
    expect(plan('silver').snapshots).toEqual({ bidDay: ['18:30'], lastDay: [] });
    expect(plan('gold').snapshots).toEqual({ bidDay: ['13:00', '18:30'], lastDay: ['13:00', '15:30'] });
    expect(plan('platinum').snapshots.bidDay).toEqual(['13:00', '16:00', '18:30']);
  });
});

describe('campaignSettingsProblems', () => {
  it('reports every problem at once', () => {
    const s: any = JSON.parse(JSON.stringify(plan('gold')));
    s.finalTime = '16:00';
    s.snapshots.bidDay = ['25:00', '13:00', '13:00'];
    s.languages.x = ['gu'];
    s.maxLivePerDay = 1;
    const p = campaignSettingsProblems(s);
    expect(p.some((x) => x.includes('after bidding closes'))).toBe(true);
    expect(p.some((x) => x.includes('25:00'))).toBe(true);
    expect(p.some((x) => x.includes('listed twice'))).toBe(true);
    expect(p.some((x) => x.includes('X cannot carry Gujarati'))).toBe(true);
    expect(p.some((x) => x.includes('less than the number of snapshot times'))).toBe(true);
  });

  it('refuses a platform with no language and an unknown post type', () => {
    const s: any = JSON.parse(JSON.stringify(plan('silver')));
    s.languages.facebook = [];
    s.posts.made_up = true;
    const p = campaignSettingsProblems(s);
    expect(p).toContain('Facebook: choose at least one language.');
    expect(p).toContain('Unknown post type "made_up".');
  });
});

describe('mergeCampaignSettings', () => {
  it('lays overrides over the plan, merging posts and languages key by key', () => {
    const s = mergeCampaignSettings(plan('gold'), { posts: { explainer: false } as any, languages: { x: [] } as any, snapshots: { bidDay: ['18:30'], lastDay: [] } });
    expect(s.posts.explainer).toBe(false);
    expect(s.posts.opens_today).toBe(true);
    expect(s.languages.instagram).toEqual(['en', 'gu']);
    expect(s.languages.x).toEqual([]);
    expect(s.snapshots.bidDay).toEqual(['18:30']);
  });

  it('never shares arrays with the plan', () => {
    const p = plan('gold');
    const s = mergeCampaignSettings(p, null);
    s.snapshots.bidDay.push('20:00');
    expect(p.snapshots.bidDay).toEqual(['13:00', '18:30']);
  });

  it('diff names exactly what was changed', () => {
    const s = mergeCampaignSettings(plan('gold'), { maxLivePerDay: 2, posts: { thank_you: false } as any });
    expect(campaignSettingsDiff(plan('gold'), s)).toEqual(['posts.thank_you', 'maxLivePerDay']);
  });
});

describe('template helpers', () => {
  it('counts a link as 23 characters on X', () => {
    expect(xLength('See https://investoyard.com/ipos/INCRDFIN/ now')).toBe(4 + 23 + 4);
  });
  it('lists placeholders once each', () => {
    expect(templatePlaceholders('{company} at {price_band}, {company}')).toEqual(['company', 'price_band']);
  });
});
