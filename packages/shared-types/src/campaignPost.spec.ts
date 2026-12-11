import { campaignPostChecks, campaignPostStatus, campaignTextHash, type PostStatusInput } from './campaignPost';

const shared = {
  risk_en: 'Investments are subject to market risks.', risk_gu: 'Market risk ને આધીન.', risk_x: 'Market risks apply.',
  brand_disclaimer: 'Distributor; not advice.', brand_disclaimer_gu: 'Distributor.', banned_en: ['gmp', 'multibagger'], banned_gu: ['ગેરંટી'],
};
const brandEn = 'Atomberg IPO opens today. https://investoyard.com/ipos/ATOMBERG/\nInvestments are subject to market risks.\nDistributor; not advice.';

describe('campaignPostChecks', () => {
  it('passes a correct Brand post', () => {
    expect(campaignPostChecks({ text: brandEn, platform: 'instagram', lang: 'en', mode: 'brand', shared }).errors).toEqual([]);
  });

  it('catches an edit that removed the risk line and added a banned word', () => {
    const e = campaignPostChecks({ text: 'Atomberg is a multibagger! Distributor; not advice.', platform: 'instagram', lang: 'en', mode: 'brand', shared }).errors;
    expect(e).toContain('Contains banned words: multibagger.');
    expect(e).toContain('The risk line is missing.');
  });

  it('Gujarati text is checked against both banned lists', () => {
    const e = campaignPostChecks({ text: 'ગેરંટી GMP Market risk ને આધીન. Distributor.', platform: 'whatsapp', lang: 'gu', mode: 'brand', shared }).errors;
    expect(e[0]).toContain('ગેરંટી');
    expect(e[0]).toContain('gmp');
  });

  it('Ghost: no Investoyard, no link, no phone', () => {
    const e = campaignPostChecks({ text: 'Call 9876543210 or see www.example.com — InvestoYard\nInvestments are subject to market risks.', platform: 'instagram', lang: 'en', mode: 'ghost', shared }).errors;
    expect(e).toEqual(expect.arrayContaining(['A Ghost post names Investoyard or Safal Capital.', 'A Ghost post carries a link.', 'A Ghost post carries a phone number.']));
  });

  it('platform limits and a hidden IPO', () => {
    const long = 'x'.repeat(290) + '\nMarket risks apply.';
    expect(campaignPostChecks({ text: long, platform: 'x', lang: 'en', mode: 'brand', shared }).errors[0]).toContain('X allows 280');
    const tags = brandEn + ' ' + Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ');
    expect(campaignPostChecks({ text: tags, platform: 'instagram', lang: 'en', mode: 'brand', shared }).errors).toContain('31 hashtags; Instagram allows 30.');
    expect(campaignPostChecks({ text: brandEn, platform: 'facebook', lang: 'en', mode: 'brand', shared, ipoHidden: true }).errors[0]).toContain('hidden');
  });
});

describe('campaignPostStatus', () => {
  const base: PostStatusInput = {
    hasTemplate: true, templateApproved: true, dataMissing: [], liveMissing: [], checks: { errors: [], warnings: [] },
    edited: false, imageUploaded: false, imageUrl: 'https://x/i.jpg', imageRequired: true, text: 'hello', approval: null, rejection: null,
  };
  it('goes through the stages in order', () => {
    expect(campaignPostStatus({ ...base, hasTemplate: false })).toBe('needs_template');
    expect(campaignPostStatus({ ...base, dataMissing: ['upi_cutoff'] })).toBe('needs_data');
    expect(campaignPostStatus({ ...base, templateApproved: false })).toBe('waiting_template');
    expect(campaignPostStatus({ ...base, liveMissing: ['total_x'] })).toBe('awaiting_figures');
    expect(campaignPostStatus({ ...base, held: true, checks: { errors: ['x'], warnings: [] } })).toBe('held');
    expect(campaignPostStatus({ ...base, checks: { errors: ['x'], warnings: [] } })).toBe('blocked');
    expect(campaignPostStatus({ ...base, imageUrl: null })).toBe('needs_image');
    expect(campaignPostStatus(base)).toBe('ready');
  });
  it('an approval holds only for the text and image it was given for', () => {
    const edited = { ...base, edited: true };
    expect(campaignPostStatus(edited)).toBe('needs_approval');
    const approval = { textHash: campaignTextHash('hello'), imageUrl: 'https://x/i.jpg' };
    expect(campaignPostStatus({ ...edited, approval })).toBe('approved');
    expect(campaignPostStatus({ ...edited, approval, text: 'hello!' })).toBe('needs_approval');
    expect(campaignPostStatus({ ...edited, approval, imageUrl: 'https://x/other.jpg' })).toBe('needs_approval');
    expect(campaignPostStatus({ ...edited, rejection: approval })).toBe('rejected');
  });
});
