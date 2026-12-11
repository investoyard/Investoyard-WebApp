import { campaignTemplateChecks, fillCampaignSample, gujaratiChanged } from './campaignTemplate';

const shared = {
  risk_en: 'Investments are subject to market risks.', risk_gu: 'Market risk.', risk_x: 'Market risks apply.',
  brand_disclaimer: 'Distributor; not advice.', brand_disclaimer_gu: 'Distributor.', brand_cta: 'Apply: {brand_link}',
  brand_cta_gu: 'Apply: {brand_link}', ghost_cta: 'RHP on SEBI.', ghost_cta_gu: 'RHP.', footer_brand: 'f', footer_ghost: 'f',
  hashtags_brand: '#IPO', hashtags_ghost: '#IPO', banned_en: ['multibagger', 'gmp'], banned_gu: ['ગેરંટી'],
};
const good = {
  brand: {
    en_long: '{company} opens today.\n{brand_cta}\n{risk_en}\n{brand_disclaimer}',
    gu_short: '{company} આજે.\n{risk_gu}\n{brand_disclaimer_gu}',
    x_en: '{company} opens today. {brand_link}\n{risk_x}',
  },
  ghost: { en_long: '{company} bidding opens.\n{ghost_cta}\n{risk_en}', x_en: '{company} opens.\n{risk_x}' },
};

describe('campaignTemplateChecks', () => {
  it('passes a well-formed template', () => {
    expect(campaignTemplateChecks('opens_today', good, shared).errors).toEqual([]);
  });

  it('catches a missing risk line, a missing disclaimer and a Ghost leak together', () => {
    const bad = JSON.parse(JSON.stringify(good));
    bad.brand.en_long = '{company} opens today. {brand_cta}';
    bad.ghost.en_long = 'Apply through InvestoYard {brand_link}\n{risk_en}';
    const e = campaignTemplateChecks('opens_today', bad, shared).errors;
    expect(e).toContain('Brand en_long has no risk line ({risk_en}).');
    expect(e).toContain('Brand en_long has no disclaimer.');
    expect(e).toContain('Ghost en_long names Investoyard or uses a Brand line.');
  });

  it('refuses banned words after filling, and unknown placeholders', () => {
    const bad = JSON.parse(JSON.stringify(good));
    bad.brand.en_long = 'A multibagger {mystery}\n{risk_en}\n{brand_disclaimer}';
    const e = campaignTemplateChecks('opens_today', bad, shared).errors;
    expect(e.some((x) => x.includes('banned words: multibagger'))).toBe(true);
    expect(e.some((x) => x.includes('unknown placeholders: mystery'))).toBe(true);
  });

  it('measures X length with the sample figures filled in', () => {
    const bad = JSON.parse(JSON.stringify(good));
    bad.brand.x_en = '{about} {about} {about}\n{risk_x}';
    expect(campaignTemplateChecks('opens_today', bad, shared).errors.some((x) => x.includes('limit 280'))).toBe(true);
  });

  it('checks the shared lines: every line present, Ghost lines clean', () => {
    expect(campaignTemplateChecks('_shared', shared, shared).errors).toEqual([]);
    const bad = { ...shared, risk_en: '', ghost_cta: 'See InvestoYard' };
    const e = campaignTemplateChecks('_shared', bad, bad).errors;
    expect(e).toContain('Shared line "risk_en" is empty.');
    expect(e).toContain('A Ghost line names Investoyard or Safal Capital.');
  });
});

describe('fillCampaignSample', () => {
  it('fills shared lines first, including a link inside them', () => {
    expect(fillCampaignSample('{brand_cta}', shared)).toBe('Apply: https://investoyard.com/ipos/FIBE/');
  });
});

describe('gujaratiChanged', () => {
  it('notices a Gujarati edit and ignores an English one', () => {
    const b = JSON.parse(JSON.stringify(good));
    b.brand.en_long += ' more';
    expect(gujaratiChanged(good, b)).toBe(false);
    b.brand.gu_short += ' વધુ';
    expect(gujaratiChanged(good, b)).toBe(true);
  });
});
