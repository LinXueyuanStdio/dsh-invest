import { massiveManifests } from '../src/shared/manifest.ts';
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

  it('403 标记为无权限，缺 Key 提示配置', async () => {
    const facet = massiveCatalogFacet({
      auth: envAuth('k'), gate: openGate(), base: BASE, bucket: 'stocks',
      market: 'stocks', rowType: 'stock', accept: massiveStockAccepts,
    });
    expect(facet.classifyError!(new Error('HTTP 403'))).toBeUndefined();
    const fake = portOf(() => ({ status: 403, body: {} }));
    const keyless = massiveCatalogFacet({
      auth: envAuth(undefined), bucket: 'stocks', market: 'stocks', rowType: 'stock', accept: massiveStockAccepts,
    });
    await expect(keyless.list('stock', fake.port).catch((error: unknown) => keyless.classifyError!(error)))
      .resolves.toBe('unconfigured');
    expect(fake.calls).toHaveLength(0);
    return facet.list('stock', fake.port).then(
      () => { throw new Error('should fail'); },
      (error: unknown) => { expect(facet.classifyError!(error)).toBe('forbidden'); },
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

it('按配置的标的索引期权合约，分页仅转发游标，异常循环拒绝不完整目录', async () => {
  const ticker = 'O:SPY280121C00750000';
  const fake = portOf(({ url }) => ({
    status: 200,
    body: url.includes('cursor=')
      ? { results: [{ ticker }, { ticker: 'O:SPY280230P00750000' }] }
      : {
        results: [{ ticker, underlying_ticker: 'SPY', expiration_date: '2028-01-21', contract_type: 'call', strike_price: 750 }],
        next_url: 'https://unrelated.test/path?cursor=next&apiKey=discard',
      },
  }));
  const venue = massiveManifests({ auth: envAuth('k'), base: BASE, optionUnderlyings: ['spy', 'SPY', '?'] })
    .find((one) => one.id === 'massive.options')!;
  const catalog = venue.facets.catalog!;
  expect(await catalog.list('stock', fake.port)).toEqual([{ ticker, description: 'SPY 2028-01-21 call 750', type: 'option' }]);
  expect(fake.calls).toHaveLength(2);
  expect(fake.calls[0]!.url).toContain('underlying_ticker=SPY&expired=false');
  expect(fake.calls[1]!.url).toBe(BASE + '/v3/reference/options/contracts?cursor=next');
  const loop = portOf(() => ({ status: 200, body: { next_url: '?cursor=same' } }));
  await expect(catalog.list('stock', loop.port)).rejects.toMatchObject({ code: 'upstream' });
  expect(loop.calls).toHaveLength(2);
});
