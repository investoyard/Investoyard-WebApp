import { DEFAULT_CAMPAIGN_PLANS } from './campaign';
import {
  campaignFormat, campaignSlots, campaignTargets, campaignValues, fillCampaignText, htmlListItems, suggestHighlights,
  type CampaignIpoFacts,
} from './campaignCalendar';

const plan = (k: string) => JSON.parse(JSON.stringify(DEFAULT_CAMPAIGN_PLANS.find((p) => p.key === k)!.settings));

// ATOMBERG as stored: opens Thu 11 Dec 2026, closes Mon 15 Dec (12-13 weekend)
const ATOM: CampaignIpoFacts = {
  symbol: 'ATOMBERG', name: 'ATOMBERG TECHNOLOGIES LIMITED', type: 'mainboard', exchanges: ['NSE', 'BSE'],
  openDate: '2026-12-11', closeDate: '2026-12-15', closeTime: '17:00', allotmentDate: '2026-12-16', refundDate: '2026-12-17',
  dematDate: '2026-12-17', listingDate: '2026-12-18', upiCutoff: '2026-12-15T17:00', priceBandMin: 120, priceBandMax: 127,
  lotSize: 118, issueSizeLabel: '₹1,329.60 Cr', registrar: 'MUFG Intime India Pvt.Ltd.', registrarLink: 'https://in.mpms.mufg.com/',
};

describe('campaignSlots', () => {
  it('Gold on ATOMBERG: bid days skip the weekend, snapshots and final follow the plan', () => {
    const cal = campaignSlots(ATOM, {}, plan('gold'));
    expect(cal.bidDays).toEqual(['2026-12-11', '2026-12-14', '2026-12-15']);
    const at = (k: string) => cal.slots.filter((s) => s.postType === k).map((s) => `${s.date} ${s.time}`);
    expect(at('opens_today')).toEqual(['2026-12-11 08:30']);
    expect(at('explainer')).toEqual(['2026-12-14 10:00']);
    expect(at('how_to_apply')).toEqual(['2026-12-12 11:00']);
    expect(at('weekend_reminder')).toEqual([]);
    expect(at('final_sub')).toEqual(['2026-12-15 19:30']);
    const snaps = cal.slots.filter((s) => s.kind === 'live' && s.postType === 'snapshot').map((s) => `${s.date} ${s.time} ${s.stageKey} d${s.dayNo}`);
    expect(snaps).toEqual([
      '2026-12-11 13:00 snapshot d1', '2026-12-11 18:30 sub_update d1',
      '2026-12-14 13:00 snapshot d2', '2026-12-14 18:30 sub_update d2',
      '2026-12-15 13:00 snapshot d3', '2026-12-15 15:30 snapshot_last d3',
    ]);
    expect(at('countdown_t1')).toEqual(['2026-12-10 10:00']);
    expect(cal.skipped.map((s) => s.postType)).toEqual(['price_band']);
  });

  it('a Monday close gets the "closes next working day" post on Sunday', () => {
    const cal = campaignSlots({ ...ATOM, openDate: '2026-12-10', closeDate: '2026-12-14' }, {}, plan('gold'));
    expect(cal.slots.filter((s) => s.postType === 'weekend_reminder').map((s) => s.date)).toEqual(['2026-12-13']);
  });

  it('a 19:00 close moves the final post to 21:30 and keeps the last-day snapshots before the close', () => {
    const s = plan('platinum');
    s.snapshots.lastDay = ['13:00', '15:30', '18:00', '19:00'];
    const cal = campaignSlots({ ...ATOM, closeTime: '19:00' }, {}, s);
    const last = cal.slots.filter((x) => x.date === '2026-12-15' && x.kind === 'live').map((x) => `${x.time} ${x.stageKey}`);
    expect(last).toEqual(['13:00 snapshot', '15:30 snapshot', '18:00 snapshot_last', '21:30 final_sub']);
  });

  it('missing dates skip posts with a reason, never guess', () => {
    const cal = campaignSlots({ ...ATOM, openDate: null, closeDate: null, listingDate: null, allotmentDate: null }, {}, plan('silver'));
    expect(cal.slots).toEqual([]);
    expect(cal.skipped.map((s) => s.reason)).toContain('The IPO has no open and close dates yet.');
    expect(cal.skipped.map((s) => s.postType)).toContain('listing_preopen');
  });

  it('price band and DRHP posts use the dates the campaign holds', () => {
    const cal = campaignSlots(ATOM, { priceBandDate: '2026-12-05', filingDate: '2026-11-20', filingEvent: 'sebi_observations' }, plan('platinum'));
    expect(cal.slots[0]).toMatchObject({ postType: 'drhp_nod', date: '2026-11-20', time: '18:00' });
    expect(cal.slots.some((s) => s.postType === 'price_band' && s.date === '2026-12-05')).toBe(true);
    expect(new Set(cal.slots.map((s) => s.slotKey)).size).toBe(cal.slots.length);
  });
});

describe('targets and formats', () => {
  it('maps platform and language to the template text', () => {
    expect(campaignFormat('instagram', 'en')).toBe('en_long');
    expect(campaignFormat('instagram', 'gu')).toBe('gu_short');
    expect(campaignFormat('whatsapp', 'en')).toBe('en_short');
    expect(campaignFormat('x', 'en')).toBe('x_en');
    expect(campaignFormat('linkedin', 'gu')).toBeNull();
    expect(campaignFormat('youtube', 'en')).toBeNull();
  });
  it('narrows to the platforms a template allows and the texts it has', () => {
    const t = campaignTargets(plan('gold'), { en_short: 'a', gu_short: 'b' }, ['whatsapp']);
    expect(t.map((x) => `${x.platform}:${x.lang}`)).toEqual(['whatsapp:en', 'whatsapp:gu']);
  });
});

describe('campaignValues and filling', () => {
  it('fills ATOMBERG facts and leaves live figures for later', () => {
    const v = campaignValues(ATOM, { highlights: ['A', 'B', 'C'] }, 'https://investoyard.com', { postType: 'countdown_t1' });
    expect(v.company).toBe('Atomberg Technologies');
    expect(v.price_band).toBe('120–127');
    expect(v.min_bid).toBe('118');
    expect(v.min_inv).toBe('14,986');
    expect(v.close_date).toBe('15 Dec (Tue)');
    expect(v.upi_cutoff).toBe('5:00 PM, 15 Dec');
    expect(v.exchanges).toBe('NSE and BSE');
    expect(v.brand_link).toBe('https://investoyard.com/ipos/ATOMBERG/');
    expect(v.days_text).toBe('opens tomorrow');
    const r = fillCampaignText('{company} {brand_cta} {total_x}x', v, { brand_cta: 'Apply: {brand_link}' });
    expect(r.text).toBe('Atomberg Technologies Apply: https://investoyard.com/ipos/ATOMBERG/ {total_x}x');
    expect(r.missing).toEqual(['total_x']);
  });

  it('SME minimum bid is two lots', () => {
    const v = campaignValues({ ...ATOM, type: 'sme', lotSize: 1200, priceBandMin: 101, priceBandMax: 106, exchanges: ['NSE Emerge'] }, {}, 'https://investoyard.com');
    expect(v.min_bid).toBe('2,400');
    expect(v.exchanges).toBe('NSE Emerge');
    expect(v.listing_exchange).toBe('NSE');
  });

  it('suggests highlights from the strengths list', () => {
    const items = htmlListItems('<ul><li><p><span>Strong R&amp;D.</span></p></li><li>Wide reach</li></ul>');
    expect(items).toEqual(['Strong R&D.', 'Wide reach']);
    expect(suggestHighlights({ ...ATOM, strengths: items })).toEqual(['Strong R&D.', 'Wide reach']);
  });
});
