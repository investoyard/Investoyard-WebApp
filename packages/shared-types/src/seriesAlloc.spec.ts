import {
  badEmails, formatSeriesNo, freeInStock, intersectRanges, largestBlock, mergeRanges, ourSeriesRanges, parseSeriesNo,
  pickBlock, seriesConflicts, seriesWidth, splitEmails, stockSummary, subtractRanges,
} from './seriesAlloc';

// FIBE as stored on 2026-12-10: printing 48480001–48530000, online 41724001–41725000 (Dam Capital).
const FIBE_EXTRA = {
  pdfSeries: [{ to: '48530000', from: '48480001', kind: 'syndicate', member: 'Dam Capital Advisors Limited' }],
  onlineSeries: [{ to: '41725000', from: '41724001', active: true, member: 'Dam Capital Advisors Limited', exchange: 'NSE' }],
};

describe('parse and format', () => {
  it('reads digits only', () => {
    expect(parseSeriesNo('48143001')).toBe(48143001);
    expect(parseSeriesNo(' 4814 3001 ')).toBe(48143001);
    expect(parseSeriesNo('4814300A')).toBeNull();
    expect(parseSeriesNo('')).toBeNull();
    expect(parseSeriesNo('1234567890123456')).toBeNull();
  });
  it('keeps the width of a series that starts with zero', () => {
    expect(seriesWidth('0012345')).toBe(7);
    expect(seriesWidth('48143001')).toBe(0);
    expect(formatSeriesNo(12345, 7)).toBe('0012345');
    expect(formatSeriesNo(48143001, 0)).toBe('48143001');
  });
});

describe('range arithmetic', () => {
  it('merges touching and overlapping ranges', () => {
    expect(mergeRanges([{ from: 10, to: 20 }, { from: 21, to: 25 }, { from: 1, to: 5 }, { from: 4, to: 6 }]))
      .toEqual([{ from: 1, to: 6 }, { from: 10, to: 25 }]);
  });
  it('subtracts', () => {
    expect(subtractRanges([{ from: 1, to: 100 }], [{ from: 10, to: 19 }, { from: 50, to: 200 }]))
      .toEqual([{ from: 1, to: 9 }, { from: 20, to: 49 }]);
    expect(subtractRanges([{ from: 1, to: 10 }], [{ from: 1, to: 10 }])).toEqual([]);
  });
  it('intersects', () => {
    expect(intersectRanges([{ from: 1, to: 100 }], [{ from: 90, to: 120 }, { from: 5, to: 6 }]))
      .toEqual([{ from: 5, to: 6 }, { from: 90, to: 100 }]);
  });
});

describe('pickBlock — one continuous block, lowest first', () => {
  const free = [{ from: 100, to: 149 }, { from: 300, to: 999 }];
  it('takes from the start of the first gap that fits', () => {
    expect(pickBlock(free, 50)).toEqual({ from: 100, to: 149 });
    expect(pickBlock(free, 51)).toEqual({ from: 300, to: 350 });
  });
  it('never splits a block, and says how many could be given', () => {
    expect(pickBlock(free, 701)).toBeNull();
    expect(largestBlock(free)).toBe(700);
  });
  it('refuses a count that is not a positive whole number', () => {
    expect(pickBlock(free, 0)).toBeNull();
    expect(pickBlock(free, 2.5)).toBeNull();
  });
});

describe('our own ranges are kept out', () => {
  it('reads every printing and online row', () => {
    const r = ourSeriesRanges(FIBE_EXTRA).map((x) => x.range);
    expect(r).toEqual([{ from: 48480001, to: 48530000 }, { from: 41724001, to: 41725000 }]);
  });
  it('treats a row with no end as open-ended — our allocator counts up without limit', () => {
    const r = ourSeriesRanges({ pdfSeries: [{ from: '500', member: 'X' }] });
    expect(r[0].range.from).toBe(500);
    expect(r[0].range.to).toBe(Number.MAX_SAFE_INTEGER);
    expect(r[0].label).toMatch(/no end set/);
  });
  it('a block from the merchant banker that contains our printing range gives brokers only the rest', () => {
    const block = { from: 48430001, to: 48630000 };
    const ours = ourSeriesRanges(FIBE_EXTRA).map((x) => x.range);
    const free = freeInStock(block, ours, []);
    expect(free).toEqual([{ from: 48430001, to: 48480000 }, { from: 48530001, to: 48630000 }]);
    // a 60,000-number request does not fit before our range, so it comes after it
    expect(pickBlock(free, 60000)).toEqual({ from: 48530001, to: 48590000 });
  });
});

describe('blocks already given', () => {
  const block = { from: 1, to: 1000 };
  it('an active block and a cancelled-but-kept block both hold their numbers', () => {
    const given = [
      { id: 'a', from: 1, to: 100, status: 'active' },
      { id: 'b', from: 101, to: 200, status: 'cancelled', returnedToPool: false },
      { id: 'c', from: 201, to: 300, status: 'cancelled', returnedToPool: true },
    ];
    expect(freeInStock(block, [], given)).toEqual([{ from: 201, to: 1000 }]);
  });
  it('summarises a stock row', () => {
    const s = stockSummary(
      [{ id: 's', member: 'M', kind: 'syndicate', from: 1, to: 1000 }],
      [{ from: 901, to: 1000 }],
      [{ id: 'a', from: 1, to: 100, status: 'active' }],
    )[0];
    expect(s).toEqual({ id: 's', total: 1000, ours: 100, given: 100, free: 800, largestFree: 800, nextFrom: 101 });
  });
});

describe('seriesConflicts', () => {
  it('flags our range running into a block a broker holds', () => {
    const c = seriesConflicts(FIBE_EXTRA, [{ id: 'x', label: 'Broker A', from: 48529001, to: 48531000, status: 'active' }]);
    expect(c).toHaveLength(1);
    expect(c[0].range).toEqual({ from: 48529001, to: 48530000 });
    expect(c[0].given).toBe('Broker A');
  });
  it('ignores a block that was cancelled and returned', () => {
    expect(seriesConflicts(FIBE_EXTRA, [{ id: 'x', from: 48529001, to: 48531000, status: 'cancelled', returnedToPool: true }])).toEqual([]);
  });
});

describe('email lists', () => {
  it('splits on comma, semicolon and space', () => {
    expect(splitEmails('a@x.com, b@y.in;c@z.co  ')).toEqual(['a@x.com', 'b@y.in', 'c@z.co']);
  });
  it('names the bad ones', () => {
    expect(badEmails('a@x.com, nope, b@y')).toEqual(['nope', 'b@y']);
  });
});
