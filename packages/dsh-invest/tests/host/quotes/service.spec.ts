import { describe, expect, test, vi } from 'vitest';
import { createQuoteService } from '../../../src/host/quotes/service.ts';
import type { QuoteFacet } from '../../../src/shared/invest/manifest.ts';
import type { QuoteBatch } from '../../../src/shared/invest/quote.ts';
import type { TickerAggregator } from '../../../src/host/quotes/ticker-aggregator.ts';
import type { EgressPort } from '../../../src/shared/invest/manifest.ts';

const port = {} as EgressPort;

function facet(rows: QuoteBatch['rows'], missing: readonly string[] = []): QuoteFacet {
  return { caps: {}, quote: async () => ({ rows, asOf: 1, missing }) };
}

function aggregator(rows: QuoteBatch['rows']): TickerAggregator {
  return { read: vi.fn(async () => ({ rows, asOf: 1 })) };
}

describe('QuoteService', () => {
  test('有 QuoteFacet 的 venue 走批量；缺批量的 id 交给聚合器', async () => {
    const batch = vi.fn();
    const facets = new Map<string, QuoteFacet>([
      ['a', { caps: {}, quote: async (ids, port) => { batch(ids, port); return { rows: [{ instrumentId: 'a:1', price: 10, timestamp: 2 }], asOf: 2 }; } }],
    ]);
    const agg = aggregator([{ instrumentId: 'b:1', price: 20, timestamp: 3 }]);
    const service = createQuoteService({
      facetOf: (venue) => facets.get(venue),
      aggregator: agg,
      portFor: async () => port,
      now: () => 5,
    });
    const result = await service.read(['a:1', 'b:1']);
    expect(batch).toHaveBeenCalledWith(['a:1'], port);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error('expected ok');
    expect(result.quotes.map((quote) => quote.instrumentId)).toEqual(['a:1', 'b:1']);
    expect(result.quotes[0]).toMatchObject({ price: 10, prevClose: 10, pct: 0, chg: 0, asOf: 2, fetchedAt: 5 });
  });

  test('批量失败时该 venue 整体回退聚合器', async () => {
    const agg = aggregator([{ instrumentId: 'a:1', price: 11, timestamp: 3 }]);
    const service = createQuoteService({
      facetOf: () => ({ caps: {}, quote: async () => { throw new Error('boom'); } }),
      aggregator: agg,
      portFor: async () => port,
    });
    const result = await service.read(['a:1']);
    expect(agg.read).toHaveBeenCalledWith(['a:1'], {});
    expect(result.ok && result.quotes[0]?.price).toBe(11);
  });

  test('批量 missing 交给聚合器；聚合器也没有就缺行', async () => {
    const agg = aggregator([]);
    const service = createQuoteService({
      facetOf: () => facet([{ instrumentId: 'a:1', price: 1, timestamp: 1 }], ['a:2']),
      aggregator: agg,
      portFor: async () => port,
    });
    const result = await service.read(['a:1', 'a:2']);
    expect(agg.read).toHaveBeenCalledWith(['a:2'], {});
    expect(result.ok && result.quotes).toHaveLength(1);
  });

  test('全部失败才 quote-failed', async () => {
    const service = createQuoteService({
      facetOf: () => undefined,
      aggregator: aggregator([]),
      portFor: async () => port,
    });
    await expect(service.read(['a:1'])).resolves.toMatchObject({ ok: false, code: 'quote-failed' });
  });
});
