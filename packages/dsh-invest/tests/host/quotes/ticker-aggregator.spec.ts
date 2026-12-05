import { describe, expect, test, vi } from 'vitest';
import { createTickerAggregator } from '../../../src/host/quotes/ticker-aggregator.ts';
import type { InvestHub } from '../../../src/host/invest/hub/index.ts';

function hubOf(push?: (sink: { push(payload: unknown): boolean; status(): void; error(): void }) => void): Pick<InvestHub, 'subscribe'> {
  return {
    async subscribe(_venue: string, _request: unknown, sink: { push(payload: unknown): boolean; status(): void; error(): void }) {
      push?.(sink as never);
      return { key: 'k', stop: () => {} };
    },
  } as unknown as Pick<InvestHub, 'subscribe'>;
}

describe('TickerAggregator', () => {
  test('ticker 首帧映射成 QuoteRow', async () => {
    const hub = hubOf((sink) => {
      sink.push({ last: 10, changePct: 25, quoteVolume: 100, baseVolume: 5, timestamp: 7 });
    });
    const aggregator = createTickerAggregator({ hub, now: () => 9 });
    const batch = await aggregator.read([{ instrumentId: 'binance:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT' }]);
    expect(batch.rows).toEqual([{
      instrumentId: 'binance:BTCUSDT', price: 10, prevClose: 8, pct: 25, chg: 2,
      amount: 100, volume: 5, timestamp: 7,
    }]);
  });

  test('open/high/low 进 cells，首帧就能填列', async () => {
    const hub = hubOf((sink) => {
      sink.push({ last: 10, open: 9, high: 12, low: 8, timestamp: 7 });
    });
    const aggregator = createTickerAggregator({ hub });
    const batch = await aggregator.read([{ instrumentId: 'a:1', venue: 'a', ticker: '1' }]);
    expect(batch.rows[0]).toMatchObject({ price: 10, cells: { open: 9, high: 12, low: 8 } });
  });

  test('ticker 不可用时读 bars；bars 也没有就 missing', async () => {
    const hub = { subscribe: vi.fn(async () => { throw Object.assign(new Error('no-ticker'), { code: 'not-covered' }); }) } as unknown as Pick<InvestHub, 'subscribe'>;
    const aggregator = createTickerAggregator({
      hub,
      now: () => 10,
      timeoutMs: 50,
      bars: async (target) => target.instrumentId === 'a:1'
        ? { instrumentId: 'a:1', price: 3, timestamp: 1 }
        : undefined,
    });
    const batch = await aggregator.read([
      { instrumentId: 'a:1', venue: 'a', ticker: '1' },
      { instrumentId: 'a:2', venue: 'a', ticker: '2' },
    ]);
    expect(batch.rows.map((row) => row.instrumentId)).toEqual(['a:1']);
    expect(batch.missing).toEqual(['a:2']);
  });

  test('barsFallback 说不的 id 不读 bar(流仍然等)', async () => {
    const hub = { subscribe: vi.fn(async () => { throw Object.assign(new Error('no-ticker'), { code: 'not-covered' }); }) } as unknown as Pick<InvestHub, 'subscribe'>;
    const bars = vi.fn(async (target: { readonly instrumentId: string }) => ({
      instrumentId: target.instrumentId,
      price: 3,
      timestamp: 1,
    }));
    const aggregator = createTickerAggregator({ hub, timeoutMs: 20, bars });
    const batch = await aggregator.read([
      { instrumentId: 'a:1', venue: 'a', ticker: '1' },
      { instrumentId: 'a:2', venue: 'a', ticker: '2' },
    ], { barsFallback: (id) => id === 'a:2' });
    expect(bars).toHaveBeenCalledTimes(1);
    expect(bars).toHaveBeenCalledWith(expect.objectContaining({ instrumentId: 'a:2' }), undefined);
    expect(batch.rows.map((row) => row.instrumentId)).toEqual(['a:2']);
    expect(batch.missing).toEqual(['a:1']);
  });

  test('空 venue/ticker 直接 missing', async () => {
    const aggregator = createTickerAggregator({ hub: hubOf(), timeoutMs: 20 });
    const batch = await aggregator.read([{ instrumentId: 'bad', venue: '', ticker: '' }]);
    expect(batch.rows).toEqual([]);
    expect(batch.missing).toEqual(['bad']);
  });

  test('bars 兜底拿到的 target 带市场键', async () => {
    const hub = { subscribe: vi.fn(async () => { throw Object.assign(new Error('no-ticker'), { code: 'not-covered' }); }) } as unknown as Pick<InvestHub, 'subscribe'>;
    const bars = vi.fn(async () => ({ instrumentId: 'sse:linear-usdt:BTCUSDT', price: 3, timestamp: 1 }));
    const aggregator = createTickerAggregator({ hub, timeoutMs: 20, bars, marketOf: () => 'linear-usdt' });
    await aggregator.read([{ instrumentId: 'sse:linear-usdt:BTCUSDT', venue: 'sse', ticker: 'BTCUSDT' }]);
    expect(bars).toHaveBeenCalledWith(expect.objectContaining({ market: 'linear-usdt' }), undefined);
  });

  test('市场轴进 family，结算段留在 ticker 里', async () => {
    const requests: unknown[] = [];
    const hub = {
      async subscribe(_venue: string, request: unknown, sink: { push(payload: unknown): boolean; status(): void; error(): void }) {
        requests.push(request);
        sink.push({ last: 10, timestamp: 1 });
        return { key: 'k', stop: () => {} };
      },
    } as unknown as Pick<InvestHub, 'subscribe'>;
    const aggregator = createTickerAggregator({ hub });
    await aggregator.read([{
      instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT',
      venue: 'BINANCE',
      ticker: 'BTC/USDT:USDT',
      market: 'linear-usdt',
    }]);
    const request = requests[0] as { series: { symbol: string; family: string; contract?: unknown } };
    expect(request.series).toMatchObject({
      symbol: 'BTC/USDT:USDT',
      family: 'perp',
      contract: { margin: 'linear', settle: 'USDT' },
    });
  });
});
