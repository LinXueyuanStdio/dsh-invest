import { describe, expect, it } from 'vitest';
import type { QuoteTarget } from 'dsh-invest';
import { massiveQuoteFacet, quoteOfDailyBars, quoteOfSnapshot } from '../src/host/quote.ts';
import { DAY, NOW, envAuth, openGate, portOf } from './helpers.ts';

const BASE = 'https://example.test';
const target: QuoteTarget = { venue: 'massive', ticker: 'AAPL', market: 'stock' };

describe('quoteOfSnapshot', () => {
  it('纳秒 updated → 毫秒，day / prevDay → price / prevClose', () => {
    const quote = quoteOfSnapshot({
      ticker: 'AAPL',
      day: { c: 101, v: 1000, vw: 100 },
      prevDay: { c: 100 },
      todaysChange: 1,
      todaysChangePerc: 1,
      updated: 1_700_000_000_000_000_000,
    });
    expect(quote).toMatchObject({ price: 101, prevClose: 100, pct: 1, chg: 1, volume: 1000, amount: 100_000 });
    expect(quote!.timestamp).toBe(1_700_000_000_000);
  });

  it('没有价格就是 undefined', () => {
    expect(quoteOfSnapshot({ ticker: 'AAPL' })).toBeUndefined();
  });
});

describe('quoteOfDailyBars', () => {
  it('两根日线 → price / prevClose / chg / pct', () => {
    const quote = quoteOfDailyBars({
      results: [
        { t: Date.UTC(2026, 10, 30), o: 90, h: 91, l: 89, c: 90, v: 10, vw: 90 },
        { t: Date.UTC(2026, 11, 1), o: 100, h: 102, l: 99, c: 101, v: 20, vw: 100 },
      ],
    });
    expect(quote).toMatchObject({ price: 101, prevClose: 90, volume: 20 });
    expect(quote!.chg).toBeCloseTo(11);
    expect(quote!.pct).toBeCloseTo((11 / 90) * 100);
    expect(quote!.timestamp).toBe(Date.UTC(2026, 11, 1));
  });
});

describe('massiveQuoteFacet', () => {
  it('快照可用时一次批量返回', async () => {
    const fake = portOf(() => ({
      status: 200,
      body: { tickers: [{ ticker: 'AAPL', day: { c: 101, v: 10, vw: 100 }, prevDay: { c: 100 }, todaysChange: 1, todaysChangePerc: 1, updated: 1_700_000_000_000_000_000 }] },
    }));
    const facet = massiveQuoteFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW });
    const batch = await facet.quote([target], fake.port);
    expect(batch.rows).toHaveLength(1);
    expect(batch.rows[0]!.price).toBe(101);
    expect(batch.missing).toBeUndefined();
    expect(fake.calls[0]!.url).toContain('/v2/snapshot/locale/us/markets/stocks/tickers');
    expect(fake.calls[0]!.url).toContain('tickers=AAPL');
  });

  it('快照 403 时退到逐只最近两根日线', async () => {
    const fake = portOf((call) => {
      if (call.url.includes('/snapshot/')) return { status: 403, body: {} };
      return {
        status: 200,
        body: {
          results: [
            { t: Date.UTC(2026, 10, 30), o: 90, h: 91, l: 89, c: 90, v: 10, vw: 90 },
            { t: Date.UTC(2026, 11, 1), o: 100, h: 102, l: 99, c: 101, v: 20, vw: 100 },
          ],
        },
      };
    });
    const facet = massiveQuoteFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW });
    const batch = await facet.quote([target], fake.port);
    expect(batch.rows).toHaveLength(1);
    expect(batch.rows[0]).toMatchObject({ venue: 'massive', ticker: 'AAPL', price: 101, prevClose: 90 });
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1]!.url).toContain('/range/1/day/');
    expect(fake.calls[1]!.url).toContain(`/range/1/day/${NOW - 14 * DAY}/${NOW}`);
  });

  it('文法语外的代码放 missing，不抛整批', async () => {
    const facet = massiveQuoteFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW });
    const fake = portOf(() => ({ status: 403, body: {} }));
    const batch = await facet.quote([{ venue: 'massive', ticker: 'I:SPX', market: 'stock' }], fake.port);
    expect(batch.rows).toEqual([]);
    expect(batch.missing).toHaveLength(1);
  });
});
