import { describe, expect, it } from 'vitest';
import { createTokenGate } from '../src/host/gate.ts';
import { massiveManifests, US_MARKET_HOLIDAYS } from '../src/shared/manifest.ts';
import { PAGE_SIZE, TIMEFRAMES } from '../src/shared/descriptor.ts';

const auth = { environment: () => ({ MASSIVE_API_KEY: 'k' }) };
const gate = createTokenGate({ limit: 100, windowMs: 60_000, now: () => 0, waitMs: 0 });
const manifests = massiveManifests({ auth, gate });
const byId = (id: string) => manifests.find((one) => one.id === id)!;

describe('massiveManifests', () => {
  it('六个 venue', () => {
    expect(manifests.map((one) => one.id)).toEqual(['massive', 'massive.index', 'massive.fx', 'massive.crypto', 'massive.futures', 'massive.options']);
    expect(manifests.every((one) => one.requiresApiKey === true)).toBe(true);
  });

  it('美股 venue：目录 / K 线 / 报价 / 详情 / 模拟执行', () => {
    const stock = byId('massive');
    expect(Object.keys(stock.facets).sort()).toEqual(['catalog', 'detail', 'execution', 'history', 'lake', 'quote', 'snapshot']);
    expect(stock.facets.history!.caps).toMatchObject({
      timeframes: [...TIMEFRAMES],
      pageSize: PAGE_SIZE,
      adjust: ['none', 'qfq'],
      planes: { stock: 'stock:us' },
    });
    expect(stock.facets.detail!.caps.sections).toEqual(['news', 'profile']);
    expect(stock.markets[0]!.clock!.holidays).toEqual(US_MARKET_HOLIDAYS);
    expect(stock.facets.execution!.caps.modes).toEqual(['paper']);
  });

  it('各市场报价、快照与历史平面', () => {
    expect(byId('massive.index').facets.history!.caps.planes).toEqual({ stock: 'index:us' });
    expect(byId('massive.fx').facets.history!.caps.planes).toEqual({ fx: 'fx:global' });
    expect(byId('massive.crypto').facets.history!.caps.planes).toEqual({ spot: 'crypto:spot' });
    expect(byId('massive.futures').facets.history!.caps.planes).toEqual({ stock: 'future:us' });
    expect(byId('massive.options').facets.history!.caps.planes).toEqual({ stock: 'option:us' });
    for (const venue of manifests) {
      expect(venue.facets.quote).toBeDefined();
      expect(venue.facets.stream).toBeUndefined();
    }
    expect(manifests.filter((one) => one.facets.snapshot).map((one) => one.id))
      .toEqual(['massive', 'massive.fx', 'massive.crypto']);
    expect(byId('massive.options').facets.catalog).toBeUndefined();
  });

  it('符号文法是各资产类别的上游写法', () => {
    const stock = byId('massive').markets[0]!.symbols as { matches: (s: string) => boolean };
    expect(stock.matches('AAPL')).toBe(true);
    expect(stock.matches('I:SPX')).toBe(false);
    const index = byId('massive.index').markets[0]!.symbols as { matches: (s: string) => boolean };
    expect(index.matches('I:NDX')).toBe(true);
    expect(index.matches('AAPL')).toBe(false);
    const fx = byId('massive.fx').markets[0]!.symbols as { matches: (s: string) => boolean };
    expect(fx.matches('C:EURUSD')).toBe(true);
    const crypto = byId('massive.crypto').markets[0]!.symbols as { matches: (s: string) => boolean };
    expect(crypto.matches('X:BTCUSD')).toBe(true);
    const futures = byId('massive.futures').markets[0]!.symbols as { matches: (s: string) => boolean };
    expect(futures.matches('GCZ6')).toBe(true);
    expect(futures.matches('GC Z6')).toBe(false);
  });
});
