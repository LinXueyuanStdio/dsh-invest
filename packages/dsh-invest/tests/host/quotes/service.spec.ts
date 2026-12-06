import { describe, expect, test, vi } from 'vitest';
import { createQuoteService } from '../../../src/host/quotes/service.ts';
import type { QuoteFacet } from '../../../src/shared/invest/manifest.ts';
import type { QuoteBatch, QuoteTarget } from '../../../src/shared/invest/quote.ts';
import { instrumentRefKey } from '../../../src/shared/invest/identity.ts';
import type { TickerAggregator, TickerReadOptions, TickerTarget } from '../../../src/host/quotes/ticker-aggregator.ts';
import type { EgressPort } from '../../../src/shared/invest/manifest.ts';

const port = {} as EgressPort;

function facet(rows: QuoteBatch['rows'], missing: readonly string[] = []): QuoteFacet {
  return { caps: {}, quote: async () => ({ rows, asOf: 1, missing }) };
}

function aggregator(rows: QuoteBatch['rows']): TickerAggregator {
  return { read: vi.fn(async () => ({ rows, asOf: 1 })) };
}

describe('QuoteService', () => {
  test('有 QuoteFacet 的 venue 走批量；缺批量的行交给聚合器', async () => {
    const batch = vi.fn();
    const facets = new Map<string, QuoteFacet>([
      ['a', { caps: {}, quote: async (targets, port) => { batch(targets, port); return { rows: [{ instrumentId: 'a:1', price: 10, timestamp: 2 }], asOf: 2 }; } }],
    ]);
    const agg = aggregator([{ instrumentId: 'b:1', price: 20, timestamp: 3 }]);
    const service = createQuoteService({
      facetOf: (venue) => facets.get(venue),
      aggregator: agg,
      portFor: async () => port,
      now: () => 5,
    });
    const result = await service.readRows([{ venue: 'a', ticker: '1' }, { venue: 'b', ticker: '1' }]);
    expect(batch).toHaveBeenCalledWith([{ instrumentId: 'a:1', venue: 'a', ticker: '1' }], port);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error('expected ok');
    expect(result.quotes.map((quote) => `${quote.venue}:${quote.ticker}`)).toEqual(['a:1', 'b:1']);
    expect(result.quotes[0]?.key).toBe(instrumentRefKey({ venue: 'a', ticker: '1' }));
    expect(result.quotes[0]).toMatchObject({ price: 10, prevClose: 10, pct: 0, chg: 0, asOf: 2, fetchedAt: 5 });
  });

  test('结构化行直接落到对应切面,不拆任何字符串', async () => {
    const batch = vi.fn(async (targets: readonly QuoteTarget[]) => ({
      rows: [{ instrumentId: targets[0]!.instrumentId, price: 42, timestamp: 9 }],
      asOf: 9,
    }));
    const service = createQuoteService({
      facetOf: (venue) => (venue === 'binance' ? { caps: {}, quote: batch } : undefined),
      aggregator: aggregator([]),
      portFor: async () => port,
      now: () => 10,
    });
    const result = await service.readRows([{ venue: 'binance', ticker: 'BTC/USDT', market: 'spot' }]);
    if (!result.ok) throw new Error(`expected ok, got ${result.code}`);
    expect(result.quotes[0]).toMatchObject({
      key: instrumentRefKey({ venue: 'binance', ticker: 'BTC/USDT', market: 'spot' }),
      price: 42,
      providerId: 'binance',
    });
    const [targets] = batch.mock.calls[0]!;
    expect(targets[0]).toMatchObject({
      instrumentId: 'binance:spot:BTC/USDT',
      venue: 'binance',
      ticker: 'BTC/USDT',
      market: 'spot',
    });
  });

  test('ticker 自带结算段时原样交给切面', async () => {
    const batch = vi.fn(async (targets: readonly QuoteTarget[]) => ({
      rows: [{ instrumentId: targets[0]!.instrumentId, price: 42, timestamp: 9 }],
      asOf: 9,
    }));
    const service = createQuoteService({
      facetOf: () => ({ caps: {}, quote: batch }),
      aggregator: aggregator([]),
      portFor: async () => port,
      now: () => 10,
    });
    const result = await service.readRows([{
      venue: 'binance',
      ticker: 'ANT/USDT:USDT',
      market: 'linear-usdt',
    }]);
    if (!result.ok) throw new Error(`expected ok, got ${result.code}`);
    const [targets] = batch.mock.calls[0]!;
    expect(targets[0]).toMatchObject({ ticker: 'ANT/USDT:USDT', market: 'linear-usdt' });
  });

  test('缺 venue 的行被忽略(不猜场所),全空时 quote-failed', async () => {
    const service = createQuoteService({
      facetOf: () => ({ caps: {}, quote: async () => ({ rows: [], asOf: 1 }) }),
      aggregator: aggregator([]),
      portFor: async () => port,
    });
    const result = await service.readRows([{ venue: '   ', ticker: 'BTC/USDT' }]);
    expect(result).toMatchObject({ ok: false, code: 'quote-failed' });
  });

  test('批量失败时该 venue 整体回退聚合器', async () => {
    const agg = aggregator([{ instrumentId: 'a:1', price: 11, timestamp: 3 }]);
    const service = createQuoteService({
      facetOf: () => ({ caps: {}, quote: async () => { throw new Error('boom'); } }),
      aggregator: agg,
      portFor: async () => port,
    });
    const result = await service.readRows([{ venue: 'a', ticker: '1' }]);
    expect(agg.read).toHaveBeenCalledWith([{ instrumentId: 'a:1', venue: 'a', ticker: '1' }], {});
    expect(result.ok && result.quotes[0]?.price).toBe(11);
  });

  test('批量因上游不可用失败时逐只票的 bars 兜底被关掉(1 个请求不许放大成 2N 个)', async () => {
    for (const code of ['upstream-error', 'rate-limited']) {
      // 替身按真实契约读 barsFallback:说不的 id 不出价。
      const readSpy = vi.fn(async (targets: readonly TickerTarget[], options?: TickerReadOptions) => ({
        rows: targets
          .filter((target) => options?.barsFallback?.(target.instrumentId) !== false)
          .map((target) => ({ instrumentId: target.instrumentId, price: 11, timestamp: 3 })),
        asOf: 1,
      }));
      const service = createQuoteService({
        facetOf: () => ({
          caps: {},
          quote: async () => { throw Object.assign(new Error('fetch failed'), { code }); },
        }),
        aggregator: { read: readSpy } as TickerAggregator,
        portFor: async () => port,
      });
      const result = await service.readRows([{ venue: 'a', ticker: '1' }, { venue: 'a', ticker: '2' }]);
      expect(readSpy).toHaveBeenCalledTimes(1);
      const [targets, passed] = readSpy.mock.calls[0]!;
      expect(targets).toEqual([
        { instrumentId: 'a:1', venue: 'a', ticker: '1' },
        { instrumentId: 'a:2', venue: 'a', ticker: '2' },
      ]);
      expect(passed?.barsFallback?.('a:1')).toBe(false);
      expect(passed?.barsFallback?.('a:2')).toBe(false);
      expect(result).toMatchObject({ ok: false, code: 'quote-failed' });
    }
  });

  test('批量 missing 交给聚合器；聚合器也没有就缺行', async () => {
    const agg = aggregator([]);
    const service = createQuoteService({
      facetOf: () => facet([{ instrumentId: 'a:1', price: 1, timestamp: 1 }], ['a:2']),
      aggregator: agg,
      portFor: async () => port,
    });
    const result = await service.readRows([{ venue: 'a', ticker: '1' }, { venue: 'a', ticker: '2' }]);
    expect(agg.read).toHaveBeenCalledWith([{ instrumentId: 'a:2', venue: 'a', ticker: '2' }], {});
    expect(result.ok && result.quotes).toHaveLength(1);
  });

  test('全部失败才 quote-failed', async () => {
    const service = createQuoteService({
      facetOf: () => undefined,
      aggregator: aggregator([]),
      portFor: async () => port,
    });
    await expect(service.readRows([{ venue: 'a', ticker: '1' }])).resolves.toMatchObject({ ok: false, code: 'quote-failed' });
  });

  test('readRows 只问 supported 字段，映射 cells 与派生槽', async () => {
    const quote = vi.fn(async (
      targets: readonly QuoteTarget[],
      _port: EgressPort,
      _options?: { readonly fields?: readonly string[]; readonly markets?: Readonly<Record<string, string>> },
    ) => ({
      rows: [{
        instrumentId: targets[0]!.instrumentId, price: 10, prevClose: 9, timestamp: 2,
        cells: { turnover: 1.5, pe: 9, bogus: Number.NaN },
      }],
      asOf: 2,
    }));
    const service = createQuoteService({
      facetOf: () => ({ caps: { fields: ['turnover', 'pe'] }, quote }),
      aggregator: { read: async () => ({ rows: [], asOf: 1 }) },
      portFor: async () => port,
      now: () => 5,
    });
    const result = await service.readRows([{ venue: 'a', ticker: '1', market: 'stock' }], {
      fields: ['price', 'turnover', 'pe', 'vr'],
    });
    expect(quote.mock.calls[0]?.[2]).toEqual({
      fields: ['chg', 'pct', 'pe', 'prev-close', 'price', 'turnover'],
      markets: { 'a:stock:1': 'stock' },
    });
    if (!result.ok) throw new Error('expected ok');
    expect(result.quotes[0]).toMatchObject({ price: 10, cells: { turnover: 1.5, pe: 9 }, turnover: 1.5 });
    expect(result.quotes[0]?.cells).not.toHaveProperty('bogus');
    expect(result.quotes[0]?.vr).toBeUndefined();
  });

  test('聚合器回退的 cells 也只保留请求字段', async () => {
    const service = createQuoteService({
      facetOf: () => undefined,
      aggregator: {
        read: async () => ({
          rows: [{
            instrumentId: 'a:1', price: 10, timestamp: 1,
            cells: { open: 9, high: 11, low: 8 },
          }],
          asOf: 1,
        }),
      },
      portFor: async () => port,
    });
    const result = await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['price'] });
    if (!result.ok) throw new Error('expected ok');
    expect(result.quotes[0]?.cells).toBeUndefined();
  });

  test('不同 venue 的分组并发读取，慢的一组不挡住快的一组', async () => {
    let releaseSlow: (batch: QuoteBatch) => void = () => { /* 由下面的 Promise 赋值 */ };
    const slow = new Promise<QuoteBatch>((resolve) => { releaseSlow = resolve; });
    const quote = vi.fn(async (targets: readonly QuoteTarget[]): Promise<QuoteBatch> => {
      if (targets[0]?.venue === 'slow') return slow;
      return { rows: [{ instrumentId: 'fast:1', price: 20, timestamp: 1 }], asOf: 1 };
    });
    const portFor = vi.fn(async () => port);
    const service = createQuoteService({
      facetOf: () => ({ caps: {}, quote }),
      aggregator: aggregator([]),
      portFor,
    });
    const result = service.readRows([{ venue: 'slow', ticker: '1' }, { venue: 'fast', ticker: '1' }]);
    // 两组都已发出，才允许慢的一组返回：串行实现不可能做到这一点。
    await vi.waitFor(() => { expect(quote).toHaveBeenCalledTimes(2); });
    expect(portFor).toHaveBeenCalledTimes(1);
    releaseSlow({ rows: [{ instrumentId: 'slow:1', price: 10, timestamp: 1 }], asOf: 1 });
    const settled = await result;
    if (!settled.ok) throw new Error(`expected ok, got ${settled.code}`);
    expect(settled.quotes.map((one) => `${one.venue}:${one.ticker}`)).toEqual(['slow:1', 'fast:1']);
  });

  test('缓存有上限：超过后最旧的字段集被淘汰', async () => {
    const quote = vi.fn(async (
      _targets: readonly QuoteTarget[],
      _port: EgressPort,
      _options?: { readonly fields?: readonly string[] },
    ) => ({ rows: [{ instrumentId: 'a:1', price: 10, timestamp: 2 }], asOf: 2 }));
    const service = createQuoteService({
      facetOf: () => ({ caps: { fields: ['pe'] }, quote }),
      aggregator: { read: async () => ({ rows: [], asOf: 1 }) },
      portFor: async () => port,
      cacheMaxEntries: 1,
    });
    await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['price'] });
    await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['price', 'pe'] });
    await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['price'] });
    expect(quote).toHaveBeenCalledTimes(3);
  });

  test('每行带字段级时间戳', async () => {
    const quote = vi.fn(async () => ({
      rows: [{ instrumentId: 'a:1', price: 10, timestamp: 5, cells: { pe: 9 } }],
      asOf: 5,
    }));
    const service = createQuoteService({
      facetOf: () => ({ caps: { fields: ['pe'] }, quote }),
      aggregator: { read: async () => ({ rows: [], asOf: 1 }) },
      portFor: async () => port,
    });
    const result = await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['pe'] });
    if (!result.ok) throw new Error('expected ok');
    expect(result.quotes[0]?.fieldAsOf).toMatchObject({
      price: 5, 'prev-close': 5, pct: 5, chg: 5, pe: 5,
    });
  });

  test('声明过的非有限 cells 也丢弃', async () => {
    const quote = vi.fn(async (
      _targets: readonly QuoteTarget[],
      _port: EgressPort,
      _options?: { readonly fields?: readonly string[] },
    ) => ({
      rows: [{ instrumentId: 'a:1', price: 10, timestamp: 2, cells: { turnover: Number.NaN, pe: 9 } }],
      asOf: 2,
    }));
    const service = createQuoteService({
      facetOf: () => ({ caps: { fields: ['turnover', 'pe'] }, quote }),
      aggregator: { read: async () => ({ rows: [], asOf: 1 }) },
      portFor: async () => port,
    });
    const result = await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['turnover', 'pe'] });
    if (!result.ok) throw new Error('expected ok');
    expect(result.quotes[0]?.cells).toEqual({ pe: 9 });
  });

  test('缓存键含 fields：同字段复用，换字段重读', async () => {
    const quote = vi.fn(async (
      _targets: readonly QuoteTarget[],
      _port: EgressPort,
      _options?: { readonly fields?: readonly string[] },
    ) => ({ rows: [{ instrumentId: 'a:1', price: 10, timestamp: 2 }], asOf: 2 }));
    const service = createQuoteService({
      facetOf: () => ({ caps: {}, quote }),
      aggregator: { read: async () => ({ rows: [], asOf: 1 }) },
      portFor: async () => port,
    });
    await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['price'] });
    await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['price'] });
    expect(quote).toHaveBeenCalledTimes(1);
    await service.readRows([{ venue: 'a', ticker: '1' }], { fields: ['price', 'amount'] });
    expect(quote).toHaveBeenCalledTimes(2);
  });
});


describe('QuoteTarget 的 ticker 来自请求行', () => {
  test('显式 ticker 是源侧写法，不按 venue 去纠正它', async () => {
    const seen: string[] = [];
    const facets = new Map<string, QuoteFacet>([
      ['binance', { caps: {}, quote: async (targets) => { seen.push(...targets.map((one) => one.ticker)); return { rows: [], asOf: 1 }; } }],
    ]);
    const service = createQuoteService({ facetOf: (venue) => facets.get(venue), aggregator: aggregator([]), portFor: async () => port });
    await service.readRows([{ venue: 'binance', ticker: 'WRONG', market: 'linear-usdt' }]);
    expect(seen).toEqual(['WRONG']);
  });

  test('回包里带上归一后的 venue/ticker，下游不再拆 instrumentId', async () => {
    const service = createQuoteService({
      facetOf: () => ({
        caps: {},
        quote: async (targets) => ({
          rows: targets.map((one) => ({ instrumentId: one.instrumentId, price: 10, timestamp: 1 })),
          asOf: 1,
        }),
      }),
      aggregator: aggregator([]),
      portFor: async () => port,
    });
    const result = await service.readRows([{ venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quotes[0]).toMatchObject({ venue: 'binance', ticker: 'BTCUSDT' });
  });
});

test('兜底用行自己的结构字段拼对齐串，不重新拆字符串', async () => {
  const read = vi.fn(async () => ({ rows: [], asOf: 1 }));
  const service = createQuoteService({
    facetOf: () => undefined,
    aggregator: { read } as unknown as TickerAggregator,
    portFor: async () => port,
    now: () => 5,
  });
  await service.readRows([{ venue: 'sse', ticker: 'BTCUSDT', market: 'linear-usdt' }]);
  expect(read).toHaveBeenCalledWith(
    [{ instrumentId: 'sse:linear-usdt:BTCUSDT', venue: 'sse', ticker: 'BTCUSDT', market: 'linear-usdt' }],
    expect.any(Object),
  );
});
