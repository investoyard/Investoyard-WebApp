import { draftExchanges, draftExtra, formLeg, issueSizeCrOf, matchMaster, normCompany, suggestSymbol } from './catalogue-draft';

describe('catalogue draft from the pipeline', () => {
  it('suggests a symbol and keeps it unique', () => {
    expect(suggestSymbol('Gujarat Victory Forgings Limited', new Set())).toBe('GUJARAT');
    expect(suggestSymbol('Gujarat Victory Forgings Limited', new Set(['GUJARAT']))).toBe('GUJARAT2');
    expect(suggestSymbol('Ph1 Industries Limited', new Set())).toBe('PH1');
    expect(suggestSymbol('Nexa Defence (I) Limited', new Set())).toBe('NEXA');
    expect(suggestSymbol('Mundada Polychem Limited', new Set())).toBe('MUNDADA');
    expect(suggestSymbol('ABC Ltd', new Set())).toBe('ABC');
    expect(suggestSymbol('JK Tyre Limited', new Set())).toBe('JKTYRE');
    expect(suggestSymbol('The India Company Limited', new Set())).toMatch(/^[A-Z0-9]{2,10}$/);
    expect(suggestSymbol('X Limited', new Set())).toBe('XIPO');
  });

  it('matches BRLMs and registrars across spellings, never loosely', () => {
    const m = matchMaster(
      ['Monarch Networth Capital Limited', 'Nirbhay Capital Services Private Limited', 'KFIN TECHNOLOGIES LTD.'],
      ['MONARCH NETWORTH CAPITAL LTD', 'KFin Technologies Limited', 'Nirbhay Capital'],
    );
    expect(m).toEqual([
      { name: 'Monarch Networth Capital Limited', master: 'MONARCH NETWORTH CAPITAL LTD' },
      { name: 'Nirbhay Capital Services Private Limited', master: null },
      { name: 'KFIN TECHNOLOGIES LTD.', master: 'KFin Technologies Limited' },
    ]);
    expect(normCompany('Axis Capital Limited')).toBe(normCompany('AXIS CAPITAL LTD.'));
  });

  it('a leg in rupees goes in as an amount, in shares as shares', () => {
    expect(formLeg({ shares: 6500000, crore: 120 })).toEqual({ basis: 'amount', value: 120 });
    expect(formLeg({ shares: 6500000 })).toEqual({ basis: 'shares', value: 6500000 });
    expect(formLeg({})).toBeUndefined();
  });

  it('builds the form extra from the DRHP and states no total it does not give', () => {
    const d = { fresh: { shares: 6500000 }, ofs: { shares: 13200000 }, brlms: [], promoters: ['A', 'B'], exchanges: [], faceValue: 10, mechanism: 'book built' as const, website: 'https://www.gvfpl.com' };
    expect(draftExtra(d, ['Monarch'], 'p1')).toEqual({
      pipelineId: 'p1', leads: ['Monarch'],
      fresh: { basis: 'shares', value: 6500000 }, ofs: { basis: 'shares', value: 13200000 },
      faceValue: '10', mechanism: 'book_built', companyWebsite: 'https://www.gvfpl.com', companyPromoter: 'A, B',
    });
    expect(issueSizeCrOf({ fresh: { crore: 500 }, ofs: { crore: 750.5 }, brlms: [], promoters: [], exchanges: [] })).toBe(1250.5);
    expect(issueSizeCrOf({ fresh: { crore: 500 }, ofs: { shares: 1 }, brlms: [], promoters: [], exchanges: [] })).toBeNull();
    expect(draftExtra(null, [], 'p2')).toEqual({ pipelineId: 'p2', leads: [] });
  });

  it('exchanges default to the board when the document is silent', () => {
    expect(draftExchanges(null, 'sme')).toEqual(['NSE Emerge']);
    expect(draftExchanges({ exchanges: ['BSE', 'NSE'], brlms: [], promoters: [] }, 'mainboard')).toEqual(['BSE', 'NSE']);
  });
});
