import { describe, expect, it } from 'vitest';
import { createCatalogSourceRegistry, catalogStatusOf } from '../../../src/host/catalog/sources.ts';
import type { CatalogRow } from '../../../src/shared/invest/catalog.ts';
import type { VenueManifest } from '../../../src/shared/invest/manifest.ts';
import { ALWAYS_OPEN_CALENDAR } from '../../../src/shared/lake/driver.ts';

function manifest(): VenueManifest {
  return {
    id: 'ccxt.okx',
    display: { zh: 'OKX', en: 'OKX' },
    assetClass: 'crypto',
    markets: [{
      family: 'spot',
      display: { zh: '现货', en: 'Spot' },
      symbols: ['BTC/USDT'],
    }],
    facets: {
      catalog: {
        caps: { names: true },
        list: async () => [{
          ticker: 'BTC/USDT',
          description: 'BTC / USDT',
          type: 'crypto',
          mintick: 0.1,
        }],
      },
      lake: {
        caps: { markets: ['spot'], kinds: ['trade'], weightPerMinute: 1, calendars: { spot: ALWAYS_OPEN_CALENDAR } },
        map: { venue: 'okx', marketType: 'spot' },
        create: () => [],
      },
    },
  } as VenueManifest;
}

describe('catalog source registry', () => {
  it('注册 provider 与 lake 两个源，并解码湖 ticker', async () => {
    const registry = createCatalogSourceRegistry({
      lakeIndex: async () => [{
        symbol: 'BTC%2FUSDT', marketType: 'spot', status: 'TRADING', tickSize: 0.01,
      }],
    });
    registry.register({ manifest: manifest(), marketKeys: ['spot'] });
    const slot = registry.slotFor('ccxt.okx', 'spot');
    expect(slot?.id).toBe('ccxt.okx:spot');
    const sources = registry.sources('ccxt.okx:spot');
    expect(sources.map((source) => source.id)).toEqual([
      'provider:ccxt.okx:spot', 'lake:ccxt.okx:spot',
    ]);

    const port = { fetchJson: async () => ({ status: 200, body: {} }) };
    const provider = sources[0]!;
    const providerRows: CatalogRow[] = [];
    for await (const page of (await provider.read({
      slot: slot!, port, signal: new AbortController().signal, now: 1,
    })).rows) providerRows.push(...page);
    expect(providerRows[0]).toMatchObject({
      ticker: 'BTC/USDT', market: 'spot', assetClass: 'crypto', base: 'BTC', quote: 'USDT',
    });

    const lake = sources[1]!;
    const lakeRows: CatalogRow[] = [];
    for await (const page of (await lake.read({
      slot: slot!, port, signal: new AbortController().signal, now: 1,
    })).rows) lakeRows.push(...page);
    expect(lakeRows[0]).toMatchObject({
      ticker: 'BTC/USDT', status: 'trading', mintick: 0.01,
    });
  });

  it('dispose 后清空', () => {
    const registry = createCatalogSourceRegistry();
    registry.register({ manifest: manifest(), marketKeys: ['spot'] });
    registry.dispose();
    expect(registry.slots()).toEqual([]);
    expect(registry.all()).toEqual([]);
  });

  it('状态词归一', () => {
    expect(catalogStatusOf('TRADING')).toBe('trading');
    expect(catalogStatusOf('BREAK')).toBe('halted');
    expect(catalogStatusOf('CLOSED')).toBe('delisted');
    expect(catalogStatusOf(undefined)).toBe('unknown');
  });
});
