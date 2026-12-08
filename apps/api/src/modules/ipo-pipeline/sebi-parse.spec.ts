import { readFileSync } from 'fs';
import { join } from 'path';
import {
  companyKey, isSebiBlockPage, parseSebiDetail, parseSebiList, parseSebiStatus, sebiDate, sebiListTotal, splitTitle,
  type PdfItem,
} from './sebi-parse';

/* Every fixture is a real SEBI page or PDF, downloaded 2026-12-07. */
const fx = (f: string) => readFileSync(join(__dirname, '__fixtures__', f), 'utf8');

describe('sebiDate', () => {
  it('reads both of SEBI’s date styles', () => {
    expect(sebiDate('Dec 03, 2026')).toBe('2026-12-03');
    expect(sebiDate('09 April 2026')).toBe('2026-04-09');
    expect(sebiDate('17  September\n2026')).toBe('2026-09-17');
    expect(sebiDate('–')).toBeNull();
    expect(sebiDate('')).toBeNull();
  });
});

describe('splitTitle — company and filing type out of a hand-typed title', () => {
  it.each([
    ['Razorpay Software Limited – UDRHP-I', 'Razorpay Software Limited', 'udrhp'],
    ['Maharashtra State Electricity Distribution Company Limited- DRHP', 'Maharashtra State Electricity Distribution Company Limited', 'drhp'],
    ['Sagar Defence Engineering Limited -UDRHP- I', 'Sagar Defence Engineering Limited', 'udrhp'],
    ['Chartered Speed Limited_Addendum to the DRHP', 'Chartered Speed Limited', 'addendum'],
    ['Crystal Crop Protection Limited– RHP', 'Crystal Crop Protection Limited', 'rhp'],
    ['Zetwerk Manufacturing Businesses Limited : Addendum to RHP', 'Zetwerk Manufacturing Businesses Limited', 'addendum'],
    ['Swara Baby Products Limited - Corrigendum to RHP', 'Swara Baby Products Limited', 'corrigendum'],
    ['INTELLIUS RECODE LIMITED - Notice to Investors', 'INTELLIUS RECODE LIMITED', 'notice'],
    ['TMC TRANSFORMERS (INDIA) LIMITED - RHP', 'TMC TRANSFORMERS (INDIA) LIMITED', 'rhp'],
  ])('%s', (title, company, kind) => {
    expect(splitTitle(title, 'drhp')).toEqual({ company, kind });
  });

  it('a title with no type words takes the list’s own type', () => {
    expect(splitTitle('S G Encon Limited', 'drhp')).toEqual({ company: 'S G Encon Limited', kind: 'drhp' });
    expect(splitTitle('S G Encon Limited', 'rhp').kind).toBe('rhp');
  });
});

describe('parseSebiList', () => {
  it('reads all 25 rows of the DRHP list, with the abridged prospectus', () => {
    const rows = parseSebiList(fx('sebi-drhp-list-p1.html'), 'drhp');
    expect(rows).toHaveLength(25);
    expect(rows[1]).toEqual({
      filedOn: '2026-12-02',
      company: 'Maharashtra State Electricity Distribution Company Limited',
      kind: 'drhp',
      title: 'Maharashtra State Electricity Distribution Company Limited- DRHP',
      pageUrl: 'https://www.sebi.gov.in/filings/public-issues/dec-2026/maharashtra-state-electricity-distribution-company-limited-drhp_83102.html',
      abridgedUrl: 'https://www.sebi.gov.in/sebi_data/commondocs/dec-2026/MSEDCL%20DAP_p.pdf',
    });
    expect(rows.map((r) => r.kind)).toContain('addendum');
    expect(new Set(rows.map((r) => r.pageUrl)).size).toBe(25);
  });

  it('reads the RHP list', () => {
    const rows = parseSebiList(fx('sebi-rhp-list-p1.html'), 'rhp');
    expect(rows).toHaveLength(25);
    expect(rows[0]).toMatchObject({ filedOn: '2026-12-07', company: 'Atomberg Technologies Limited', kind: 'rhp' });
    expect(rows.find((r) => r.company === 'Swara Baby Products Limited' && r.kind === 'corrigendum')).toBeTruthy();
  });

  it('reads the ajax page, whose titles run the abridged prospectus name on', () => {
    const rows = parseSebiList(fx('sebi-drhp-list-ajax.html'), 'drhp');
    expect(rows).toHaveLength(25);
    expect(rows[0]).toMatchObject({ filedOn: '2026-10-05', company: 'SHREEJIKRUPA PROJECT LIMITED', kind: 'drhp', title: 'SHREEJIKRUPA PROJECT LIMITED – DRHP' });
    expect(rows[0].abridgedUrl).toMatch(/\.pdf$/);
    const encon = rows.find((r) => r.company.startsWith('S G Encon'));
    expect(encon).toMatchObject({ company: 'S G Encon Limited', kind: 'drhp' });
  });

  it('knows how many filings the list holds, and recognises the firewall page', () => {
    expect(sebiListTotal(fx('sebi-drhp-list-p1.html'))).toBe(2297);
    expect(isSebiBlockPage('<TITLE>Unauthorized Request Blocked</TITLE>')).toBe(true);
    expect(isSebiBlockPage(fx('sebi-drhp-list-p1.html'))).toBe(false);
  });
});

describe('parseSebiDetail', () => {
  it('finds the PDF in the viewer frame and the abridged prospectus', () => {
    expect(parseSebiDetail(fx('sebi-detail.html'))).toEqual({
      pdfUrl: 'https://www.sebi.gov.in/sebi_data/attachdocs/dec-2026/1796293101877.pdf',
      abridgedUrl: 'https://www.sebi.gov.in/sebi_data/commondocs/dec-2026/MSEDCL%20DAP_p.pdf',
    });
  });
});

describe('parseSebiStatus — the weekly processing-status PDF (as on 04 December 2026)', () => {
  const report = parseSebiStatus(JSON.parse(fx('sebi-status-2026-12-04.items.json')) as PdfItem[]);
  const bySection = (s: string) => report.rows.filter((r) => r.section === s);

  it('reads every section with no problems', () => {
    expect(report.problems).toEqual([]);
    expect(report.asOn).toBe('2026-12-04');
    expect([bySection('I').length, bySection('II').length, bySection('III').length, bySection('IV').length, bySection('V').length, bySection('VI').length])
      .toEqual([47, 44, 4, 0, 1, 2]);
  });

  it('reads an ordinary row', () => {
    expect(bySection('I')[2]).toEqual({
      section: 'I', serial: 3, status: 'under_review', company: 'Sky Alloys and Power Limited',
      leadManager: 'Gretex Corporate Services Limited', issueType: 'IPO (Fresh + OFS)', preFiling: false,
      receivedOn: '2026-06-24', lastCommunicationOn: '2026-09-29', outcomeOn: null,
    });
  });

  it('joins a lead manager that wraps above and below its row', () => {
    expect(bySection('I')[3]).toMatchObject({ company: 'Innoterra Limited', leadManager: 'InCred Capital Wealth Portfolio Managers Private Limited' });
  });

  it('marks the pre-filing route', () => {
    expect(bySection('I')[4]).toMatchObject({ company: 'Course5 Intelligence Limited', issueType: 'Pre-filing', preFiling: true });
    expect(report.rows.filter((r) => r.preFiling)).toHaveLength(14);
  });

  it('a dash for the last communication is no date', () => {
    expect(bySection('I').find((r) => r.company === 'Vishakha Renewables Limited')!.lastCommunicationOn).toBeNull();
  });

  it('reads each stage section as its status', () => {
    expect(bySection('II')[0]).toMatchObject({ status: 'query_raised', company: 'Trenzet Infra Limited', receivedOn: '2026-03-23' });
    expect(bySection('III')[0]).toMatchObject({ status: 'exchange_approval_awaited', company: 'Jainam Broking Limited', preFiling: true });
    expect(bySection('V')[0]).toMatchObject({ status: 'on_hold', company: 'Inox Clean Energy Limited', leadManager: 'Nuvama Wealth Management Limited' });
  });

  it('reads Section VI’s outcomes with their dates, despite its different column layout', () => {
    expect(bySection('VI')).toEqual([
      expect.objectContaining({ status: 'approved', company: 'Gemini Edibles & Fats India Ltd.', leadManager: 'Motilal Oswal Investment Advisors Ltd.', receivedOn: '2026-08-22', outcomeOn: '2026-11-24', lastCommunicationOn: null }),
      expect.objectContaining({ status: 'approved', company: 'Madhur Iron & Steel India Limited', leadManager: 'Share India Capital Services Private Limited', receivedOn: '2026-09-17', outcomeOn: '2026-12-02' }),
    ]);
  });

  it('reports a missing row instead of silently dropping it', () => {
    const items = JSON.parse(fx('sebi-status-2026-12-04.items.json')) as PdfItem[];
    // remove serial "3" of Section I (page 1)
    const cut = items.filter((i) => !(i.p === 1 && i.s.trim() === '3' && i.x < 80));
    expect(parseSebiStatus(cut).problems.some((p) => /Section I: expected row 3/.test(p))).toBe(true);
  });
});

describe('companyKey — one company, many spellings', () => {
  it('matches across case, punctuation, Ltd/Limited and the PDF’s typos', () => {
    expect(companyKey('Gemini Edibles & Fats India Ltd.')).toBe(companyKey('GEMINI EDIBLES AND FATS INDIA LIMITED'));
    expect(companyKey('Wadhwagroup Holding Limitd')).toBe(companyKey('Wadhwagroup Holding Limited'));
    expect(companyKey('T.C. Terrytex Limited')).toBe('t c terrytex');
    expect(companyKey('TMC TRANSFORMERS (INDIA) LIMITED')).toBe('tmc transformers india');
  });
});
