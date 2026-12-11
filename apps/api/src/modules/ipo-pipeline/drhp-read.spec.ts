import { deflateRawSync } from 'zlib';
import { cleanWebsite, coverText, isPdf, isZip, parseDrhpJson, pickPdfFromZip, zipEntries } from './drhp-read';
import { goodLogo, goodWordmark, iconCandidates, imageInfo, logoCandidates, logoImageCandidates } from './logo-find';

/** A minimal ZIP writer for the tests (stored or deflated entries, central directory, EOCD). */
function makeZip(files: { name: string; data: Buffer; deflate?: boolean }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const body = f.deflate ? deflateRawSync(f.data) : f.data;
    const name = Buffer.from(f.name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(f.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(f.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, body);
    centrals.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

describe('pickPdfFromZip — NSE ships an SME draft as a ZIP', () => {
  const drhp = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(5000, 'a')]);
  const abridged = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(9000, 'b')]);
  it('takes the offer document, not the abridged prospectus, even when the abridged is larger', () => {
    const zip = makeZip([
      { name: 'DOITINDUSTRIES_DraftAbridgedProspectus.pdf', data: abridged, deflate: true },
      { name: 'Registration_DRHPDOIT.pdf', data: drhp, deflate: true },
    ]);
    expect(isZip(zip)).toBe(true);
    expect(zipEntries(zip).map((e) => e.name)).toHaveLength(2);
    const p = pickPdfFromZip(zip);
    expect(p.name).toBe('Registration_DRHPDOIT.pdf');
    expect(isPdf(p.data)).toBe(true);
    expect(p.data.equals(drhp)).toBe(true);
  });
  it('a stored (uncompressed) entry reads too', () => {
    const p = pickPdfFromZip(makeZip([{ name: 'a.pdf', data: drhp }]));
    expect(p.data.equals(drhp)).toBe(true);
  });
  it('refuses a ZIP with no PDF, and a file that is not a ZIP', () => {
    expect(() => pickPdfFromZip(makeZip([{ name: 'a.txt', data: Buffer.from('x') }]))).toThrow('no PDF');
    expect(() => pickPdfFromZip(Buffer.from('%PDF-1.7 not a zip at all, just text padding to be long enough'))).toThrow('Not a ZIP');
  });
});

describe('parseDrhpJson — only what the document states', () => {
  it('reads the Gujarat Victory Forgings cover (share counts only, rupees [●])', () => {
    const d = parseDrhpJson('```json\n' + JSON.stringify({
      company: 'GUJARAT VICTORY FORGINGS LIMITED',
      fresh: { shares: '6,500,000', crore: '[●]' }, ofs: { shares: 13200000 }, total: { shares: '1,97,00,000' },
      brlms: ['Monarch Networth Capital Limited', 'Nirbhay Capital Services Private Limited', 'Monarch Networth Capital Limited'],
      registrar: 'KFin Technologies Limited', website: 'www.gvfpl.com',
      promoters: ['Vijendrakumar Bishamber Gupta', 'Manjuben Vijendrakumar Gupta'], exchanges: ['BSE', 'NSE', 'LSE'],
      faceValue: 10, mechanism: 'Book Built',
    }) + '\n```');
    expect(d.fresh).toEqual({ shares: 6500000 });
    expect(d.ofs).toEqual({ shares: 13200000 });
    expect(d.total).toEqual({ shares: 19700000 });
    expect(d.brlms).toEqual(['Monarch Networth Capital Limited', 'Nirbhay Capital Services Private Limited']);
    expect(d.website).toBe('https://www.gvfpl.com');
    expect(d.exchanges).toEqual(['BSE', 'NSE']);
    expect(d.mechanism).toBe('book built');
    expect(d.faceValue).toBe(10);
  });
  it('drops malformed and unstated fields instead of writing them', () => {
    const d = parseDrhpJson('{"fresh":{"crore":-5},"ofs":"lots","registrar":"[●]","website":"not a site","brlms":"one","faceValue":0}');
    expect(d).toEqual({ brlms: [], promoters: [], exchanges: [] });
  });
  it('rounds rupees to the paisa and shares to whole', () => {
    expect(parseDrhpJson('{"fresh":{"crore":123.456,"shares":1000.4}}').fresh).toEqual({ shares: 1000, crore: 123.46 });
  });
  it('no JSON is an error', () => {
    expect(() => parseDrhpJson('Sorry, I cannot read this.')).toThrow('no JSON');
  });
});

describe('cleanWebsite / coverText', () => {
  it('normalises to an https origin', () => {
    expect(cleanWebsite('Website: www.Example.co.in/about')).toBe('https://www.example.co.in');
    expect(cleanWebsite('http://abc.com')).toBe('https://abc.com');
    expect(cleanWebsite('compliance@gvfpl.com')).toBeUndefined();
  });
  it('collapses whitespace and caps the length', () => {
    expect(coverText(['a  b\n c', '', 'd'], 100)).toBe('a b c\n\nd');
    expect(coverText(['x'.repeat(50)], 10)).toHaveLength(10);
  });
});

describe('logo finding', () => {
  const png = (w: number, h: number) => {
    const b = Buffer.alloc(33);
    b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1');
    b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
    return b;
  };
  it('reads PNG, ICO and JPEG sizes from the header', () => {
    expect(imageInfo(png(180, 180))).toEqual({ type: 'png', width: 180, height: 180 });
    const ico = Buffer.alloc(6 + 32);
    ico.writeUInt16LE(1, 2); ico.writeUInt16LE(2, 4); ico[6] = 32; ico[7] = 32; ico[22] = 0; ico[23] = 0; // 32px and 256px
    expect(imageInfo(ico)).toEqual({ type: 'ico', width: 256, height: 256 });
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0, 120, 0, 200, 3, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(imageInfo(jpg)).toEqual({ type: 'jpeg', width: 200, height: 120 });
    expect(imageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
  });
  it('a logo must be at least 96px and roughly square', () => {
    expect(goodLogo(imageInfo(png(180, 180)))).toBe(true);
    expect(goodLogo(imageInfo(png(32, 32)))).toBe(false);
    expect(goodLogo(imageInfo(png(600, 120)))).toBe(false);
  });
  it('lists apple-touch-icons first, skips small and SVG icons, adds the conventional path', () => {
    const html = `<head>
      <link rel="icon" href="/favicon-16.png" sizes="16x16">
      <link rel="icon" type="image/svg+xml" href="/logo.svg">
      <link rel="icon" href="https://cdn.x.com/i192.png" sizes="192x192">
      <link rel='apple-touch-icon' href='/apple-180.png'>
    </head>`;
    expect(iconCandidates(html, 'https://www.gvfpl.com/')).toEqual([
      'https://www.gvfpl.com/apple-180.png',
      'https://cdn.x.com/i192.png',
      'https://www.gvfpl.com/apple-touch-icon.png',
    ]);
  });
  it('tries the larger WordPress site-icon sizes when only the 32px one is listed (DOIT Industries)', () => {
    const html = '<link rel="shortcut icon" href="https://doitindustries.com/wp-content/uploads/2023/07/cropped-doit_iso-1-1-32x32-1.png" type="image/x-icon" />';
    expect(iconCandidates(html, 'https://doitindustries.com/')).toEqual([
      'https://doitindustries.com/wp-content/uploads/2023/07/cropped-doit_iso-1-1-270x270-1.png',
      'https://doitindustries.com/wp-content/uploads/2023/07/cropped-doit_iso-1-1-192x192-1.png',
      'https://doitindustries.com/wp-content/uploads/2023/07/cropped-doit_iso-1-1-180x180-1.png',
      'https://doitindustries.com/wp-content/uploads/2023/07/cropped-doit_iso-1-1-1.png',
      'https://doitindustries.com/apple-touch-icon.png',
      'https://doitindustries.com/wp-content/uploads/2023/07/cropped-doit_iso-1-1-32x32-1.png',
    ]);
  });
  it('finds the header logo image — the first one, lazy-loaded or JSON-escaped, never an SVG', () => {
    const doit = '<header><img width="125" src="data:image/svg+xml,%3Csvg" data-orig-src="https://doitindustries.com/wp-content/uploads/2026/02/Doit-Logo-e1772020639954.jpg" alt class="lazyload"/>'
      + '<img src="https://doitindustries.com/wp-content/uploads/2026/03/Digifabb-Logo-320x202.png"/>'
      + '<img src="https://doitindustries.com/wp-content/uploads/2026/03/METDOIT-LOGO.png"/></header>'
      + '<img src="https://doitindustries.com/client-logo.png"/>'.repeat(3);
    expect(logoImageCandidates(doit, 'https://doitindustries.com/')).toEqual([
      'https://doitindustries.com/wp-content/uploads/2026/02/Doit-Logo-e1772020639954.jpg',
      'https://doitindustries.com/wp-content/uploads/2026/03/Digifabb-Logo-320x202.png',
    ]);
    const gvf = '<script>x="<img class=\\" preload-me\\" src=\\"https:\\/\\/www.gvfpl.com\\/wp-content\\/uploads\\/2026\\/03\\/logo-GVFLimited.webp\\" alt=\\"GVFPL\\" \\/>"</script>'
      + '<img src="/images/brand-logo.svg" alt="logo"></header><img src="/subsidiary-logo.png">';
    expect(logoImageCandidates(gvf, 'https://www.gvfpl.com/')).toEqual(['https://www.gvfpl.com/wp-content/uploads/2026/03/logo-GVFLimited.webp']);
    expect(logoCandidates(gvf, 'https://www.gvfpl.com/').map((c) => c.kind)).toEqual(['wordmark', 'icon']);
  });
  it('a wordmark may be wide but must be legible', () => {
    expect(goodWordmark(imageInfo(png(594, 91)))).toBe(true);
    expect(goodWordmark(imageInfo(png(480, 60)))).toBe(true);
    expect(goodWordmark(imageInfo(png(1200, 100)))).toBe(false);
    expect(goodWordmark(imageInfo(png(80, 40)))).toBe(false);
  });
});

describe('parseDrhpJson — RHP dates, price band and lot (2026-12-11)', () => {
  it('keeps the dates, band, lot and employee discount an RHP prints', () => {
    const d = parseDrhpJson(JSON.stringify({
      brlms: [], promoters: [], exchanges: [],
      anchorDate: '2026-12-14', openDate: '2026-12-15', closeDate: '2026-12-17',
      priceBand: { min: '₹ 254', max: 268 }, lotSize: '55', employeeDiscount: 12,
    }));
    expect(d.anchorDate).toBe('2026-12-14');
    expect(d.openDate).toBe('2026-12-15');
    expect(d.closeDate).toBe('2026-12-17');
    expect(d.priceBand).toEqual({ min: 254, max: 268 });
    expect(d.lotSize).toBe(55);
    expect(d.employeeDiscount).toBe(12);
  });
  it('treats a single price as a fixed price for both ends', () => {
    expect(parseDrhpJson('{"priceBand":{"max":100}}').priceBand).toEqual({ min: 100, max: 100 });
  });
  it('drops placeholders, impossible dates and contradictions', () => {
    const d = parseDrhpJson(JSON.stringify({
      openDate: '2026-12-20', closeDate: '2026-12-18', anchorDate: '[●]',
      priceBand: { min: 300, max: 200 }, lotSize: '[●]',
    }));
    expect(d.openDate).toBeUndefined();
    expect(d.closeDate).toBeUndefined();
    expect(d.anchorDate).toBeUndefined();
    expect(d.priceBand).toBeUndefined();
    expect(d.lotSize).toBeUndefined();
    expect(parseDrhpJson('{"openDate":"2026-02-30"}').openDate).toBeUndefined();
    expect(parseDrhpJson('{"openDate":"15-12-2026"}').openDate).toBeUndefined();
  });
  it('drops an anchor date that falls after the opening', () => {
    const d = parseDrhpJson('{"anchorDate":"2026-12-16","openDate":"2026-12-15","closeDate":"2026-12-17"}');
    expect(d.anchorDate).toBeUndefined();
    expect(d.openDate).toBe('2026-12-15');
  });
});
