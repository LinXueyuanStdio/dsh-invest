import { describe, expect, it } from 'vitest';
import type { QuoteTarget } from 'dsh-invest';
import { massiveQuoteFacet, massiveSnapshotFacet, quoteOfDailyBars, quoteOfSnapshot } from '../src/host/quote.ts';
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
      body: { tickers: [{ ticker: 'AAPL', day: { c: 101, o: 99, h: 102, l: 94, v: 10, vw: 100 }, prevDay: { c: 100 }, todaysChange: 1, todaysChangePerc: 1, updated: 1_700_000_000_000_000_000 }] },
    }));
    const facet = massiveQuoteFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW });
    const batch = await facet.quote([target], fake.port, { fields: ['open', 'low'] });
    expect(batch.rows).toHaveLength(1);
    expect(batch.rows[0]!.price).toBe(101);
    expect(batch.rows[0]!.cells).toEqual({ open: 99, low: 94 });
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
    const batch = await facet.quote([target], fake.port, { fields: ['open', 'low'] });
    expect(batch.rows).toHaveLength(1);
    expect(batch.rows[0]).toMatchObject({ venue: 'massive', ticker: 'AAPL', price: 101, prevClose: 90 });
    expect(batch.rows[0]!.cells).toEqual({ open: 100, low: 99 });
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

describe('跨市场行情', () => {
  it.each([
    ['fx', 'C:EURUSD', '/global/markets/forex/tickers', { lastQuote: { b: 1, a: 2, t: NOW } }, 1.5],
    ['crypto', 'X:BTCUSD', '/global/markets/crypto/tickers', { lastTrade: { p: 10 }, updated: NOW }, 10],
    ['index', 'I:SPX', '/v3/snapshot/indices', { value: 9, last_updated: NOW * 1e6 }, 9],
    ['option', 'O:SPY280121C00750000', '/v3/snapshot', { last_trade: { price: 3, sip_timestamp: NOW * 1e6 } }, 3],
    ['futures', 'GCZ6', '/futures/v1/snapshot', { last_trade: { price: 30, last_updated: NOW * 1e6 } }, 30],
  ] as const)('%s 批量报价保持原始目标身份并按上游单位转换时间', async (kind, ticker, path, data, price) => {
    const v2 = kind === 'fx' || kind === 'crypto';
    const fake = portOf(() => ({ status: 200, body: { [v2 ? 'tickers' : 'results']: [{ ticker, ...data }] } }));
    const facet = massiveQuoteFacet({ auth: envAuth('k'), now: () => NOW + DAY }, kind);
    const input = { venue: 'test', ticker: ticker.toLowerCase() };
    const invalid = { ...input, ticker: 'bad ticker' };
    const result = await facet.quote([input, input, invalid], fake.port);
    expect(result.rows).toHaveLength(2);
    expect(result.missing).toEqual([invalid]);
    expect(result.rows[0]).toMatchObject({ ...input, price, timestamp: NOW });
    expect(fake.calls).toHaveLength(1);
    const url = new URL(fake.calls[0]!.url);
    expect(url.pathname).toContain(path);
    expect(url.searchParams.get(v2 ? 'tickers' : 'ticker.any_of')).toEqual(ticker);
  });

  it('期货快照缺行使用 session 回退，限流时保留已有行并停止发请求', async () => {
    const fake = portOf(({ url }) => {
      if (url.includes('snapshot')) return { status: 200, body: { results: [] } };
      if (!url.includes('GCZ6')) return { status: 429, body: {} };
      return { status: 200, body: { results: [{
        session_end_date: '2026-12-01', window_start: NOW * 1e6, open: 40, high: 43, low: 39, close: 42,
      }] } };
    });
    const inputs = ['GCZ6', 'ESZ6', 'NQZ6'].map((ticker) => ({ venue: 'massive.futures', ticker }));
    const facet = massiveQuoteFacet({ auth: envAuth('k'), now: () => NOW }, 'futures');
    const result = await facet.quote(inputs, fake.port);
    expect(result.rows).toMatchObject([{ ticker: 'GCZ6', price: 42, timestamp: Date.UTC(2026, 11, 1) }]);
    expect(result.missing).toEqual(inputs.slice(1));
    expect(fake.calls).toHaveLength(3);
    expect(fake.calls[1]!.url).toContain('resolution=1session');
  });

  it('全市场快照只返回该市场有价格的行，不为缺失数据伪造时间', async () => {
    const fake = portOf(() => ({ status: 200, body: { tickers: [
      { ticker: 'AAPL', day: { o: 9, c: 10, h: 11, l: 8, v: 7, vw: 9 }, prevDay: { c: 8 }, updated: NOW * 1e6 },
      { ticker: 'I:NDX', value: 10, updated: NOW },
      { ticker: 'MSFT', day: { c: 9 } },
    ] } }));
    const facet = massiveSnapshotFacet({ auth: envAuth('k'), now: () => NOW }, 'stock');
    const page = await facet.read(fake.port);
    expect(page.asOf).toBe(NOW);
    expect(page.tickers).toMatchObject([{ ticker: 'AAPL', price: 10, changePct: 25, high: 11, quoteVolume: 63 }]);
    expect(new URL(fake.calls[0]!.url).search).toBe('');
  });
});
