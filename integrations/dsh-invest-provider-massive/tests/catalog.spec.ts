import { describe, expect, it } from 'vitest';
import { massiveCatalogFacet, massiveFuturesCatalogFacet } from '../src/host/catalog.ts';
import { massiveStockAccepts, massiveFuturesAccepts } from '../src/host/symbols.ts';
import { envAuth, openGate, portOf } from './helpers.ts';

const BASE = 'https://example.test';

describe('massiveCatalogFacet', () => {
  it('游标翻页、去重、过滤到文法内的代码', async () => {
    const fake = portOf((call) => {
      if (!call.url.includes('cursor=')) {
        return {
          status: 200,
          body: {
            results: [
              { ticker: 'AAPL', name: 'Apple Inc.' },
              { ticker: 'BAD TICKER', name: '不是代码' },
            ],
            next_url: `${BASE}/v3/reference/tickers?cursor=next-page`,
          },
        };
      }
      return {
        status: 200,
        body: {
          results: [
            { ticker: 'AAPL', name: 'Apple Inc.' },
            { ticker: 'MSFT', name: 'Microsoft', market_cap: 3_000_000_000_000 },
          ],
        },
      };
    });
    const facet = massiveCatalogFacet({
      auth: envAuth('k'), gate: openGate(), base: BASE, bucket: 'stocks',
      market: 'stocks', rowType: 'stock', accept: massiveStockAccepts,
    });
    const rows = await facet.list('stock', fake.port);
    expect(rows.map((row) => row.ticker)).toEqual(['AAPL', 'MSFT']);
    expect(rows[1]!.marketCap).toBe(3_000_000_000_000);
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[0]!.url).toContain('market=stocks');
    expect(fake.calls[0]!.url).toContain('active=true');
    expect(fake.calls[0]!.url).toContain('limit=1000');
    expect(fake.calls[0]!.headers?.Authorization).toBe('Bearer k');
  });

  it('没有 next_url 就停；空结果就空数组', async () => {
    const fake = portOf(() => ({ status: 200, body: { results: [] } }));
    const facet = massiveCatalogFacet({
      auth: envAuth('k'), gate: openGate(), base: BASE, bucket: 'indices',
      market: 'indices', rowType: 'index', accept: (ticker) => ticker.startsWith('I:'),
    });
    expect(await facet.list('stock', fake.port)).toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });

  it('403 折 not-covered', () => {
    const facet = massiveCatalogFacet({
      auth: envAuth('k'), gate: openGate(), base: BASE, bucket: 'stocks',
      market: 'stocks', rowType: 'stock', accept: massiveStockAccepts,
    });
    expect(facet.classifyError!(new Error('HTTP 403'))).toBeUndefined();
    const fake = portOf(() => ({ status: 403, body: {} }));
    return facet.list('stock', fake.port).then(
      () => { throw new Error('should fail'); },
      (error: unknown) => { expect(facet.classifyError!(error)).toBe('not-covered'); },
    );
  });
});

describe('massiveFuturesCatalogFacet', () => {
  it('只保留 active 的合约', async () => {
    const fake = portOf(() => ({
      status: 200,
      body: {
        results: [
          { ticker: 'GCZ6', name: 'Gold Dec 2026', active: true, product_code: 'GC' },
          { ticker: 'GCV6', name: 'Gold Oct 2026', active: false, product_code: 'GC' },
          { ticker: 'bad ticker', name: 'x', active: true },
        ],
      },
    }));
    const facet = massiveFuturesCatalogFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, accept: massiveFuturesAccepts });
    const rows = await facet.list('stock', fake.port);
    expect(rows.map((row) => row.ticker)).toEqual(['GCZ6']);
    expect(fake.calls[0]!.url).toContain('/futures/v1/contracts');
    expect(fake.calls[0]!.url).toContain('active=true');
  });
});
