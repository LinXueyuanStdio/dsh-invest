import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSymbolQuotes } from '../../src/client/symbol-catalog.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 按 URL 路由的 fetch 替身:两条路径各回答一份固定形状。 */
function stubFetch(): string[] {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    urls.push(input);
    if (input.includes('/tickers?')) {
      return {
        ok: true,
        json: async () => ({
          tickers: [
            { ticker: 'BTCUSDT', price: 110, changePct: 10 },
            { ticker: 'ETHUSDT', price: 50, changePct: -2 },
          ],
        }),
      };
    }
    if (input.includes('/sparks?')) {
      return {
        ok: true,
        json: async () => ({
          series: [
            { ticker: 'BTCUSDT', asOf: 1, stale: false, close: [100, 105, 110] },
            { ticker: 'ETHUSDT', asOf: 1, stale: false, close: [52, 51] },
            { ticker: 'SOLUSDT', asOf: 1, stale: false, close: [1, 2] },
          ],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return urls;
}

describe('loadSymbolQuotes', () => {
  it('价格与近 24h × 1h 收盘价一起回来', async () => {
    const urls = stubFetch();
    const quotes = await loadSymbolQuotes(['binance:BTCUSDT', 'binance:ETHUSDT']);
    expect(quotes.get('binance:BTCUSDT')).toMatchObject({
      price: 110, pct: 10, spark: [100, 105, 110],
    });
    expect(quotes.get('binance:ETHUSDT')).toMatchObject({ price: 50, pct: -2, spark: [52, 51] });
    const sparkUrl = urls.find((url) => url.includes('/sparks?'));
    expect(sparkUrl).toContain('timeframe=60');
    expect(sparkUrl).toContain('limit=24');
    expect(sparkUrl).toContain('tickers=BTCUSDT%2CETHUSDT');
  });

  it('sparks 失败不影响价格', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.includes('/tickers?')) {
        return { ok: true, json: async () => ({ tickers: [{ ticker: 'BTCUSDT', price: 110 }] }) };
      }
      throw new Error('sparks down');
    }));
    const quotes = await loadSymbolQuotes(['binance:BTCUSDT']);
    expect(quotes.get('binance:BTCUSDT')).toMatchObject({ price: 110 });
    expect(quotes.get('binance:BTCUSDT')?.spark).toBeUndefined();
  });

  it('sparks 里没有价格的标的不会凭空多出来', async () => {
    stubFetch();
    const quotes = await loadSymbolQuotes(['binance:BTCUSDT']);
    expect(quotes.has('binance:SOLUSDT')).toBe(false);
    expect(quotes.get('binance:BTCUSDT')?.spark).toEqual([100, 105, 110]);
  });

  it('超过 50 个标的时按批切分', async () => {
    const urls = stubFetch();
    const ids = Array.from({ length: 120 }, (_, index) => `binance:T${String(index)}`);
    await loadSymbolQuotes(ids);
    expect(urls.filter((url) => url.includes('/sparks?'))).toHaveLength(3);
  });
});
