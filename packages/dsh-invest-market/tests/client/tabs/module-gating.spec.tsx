/**
 * 隐藏的模块不订阅：设置关掉「成交额榜」后，币页只订阅三条榜单。
 *
 * @module dsh-invest-market/tests/client/tabs/module-gating
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { CryptoTab } from '../../../src/client/tabs/crypto-tab.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { MODULE_PREFS_KEY, syncFromStorage } from '../../../src/client/module-prefs.ts';
import { CATEGORY_META } from '../../../src/client/category-meta.ts';
import type { MarketCategory, MarketTabProps } from '../../../src/client/types.ts';
import { settle, mount, type Mounted } from '../helpers/kit.ts';
import { framesData } from '../helpers/data.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => { map.clear(); },
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => { map.delete(key); },
    setItem: (key, value) => { map.set(key, value); },
  };
}

const storage = memoryStorage();
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

beforeEach(() => {
  storage.clear();
  syncFromStorage();
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
  storage.clear();
  syncFromStorage();
});

const CATEGORIES: readonly MarketCategory[] = CATEGORY_META.map((meta) => ({
  ...meta,
  icon: () => null,
  component: () => null,
}) as unknown as MarketCategory);

/** 挂币页。 */
function mountCrypto(): { view: Mounted; callsOf: (id: string) => number } {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  const fake = framesData({
    'coingecko:global-stats': { totalMarketCapUsd: 1, totalVolumeUsd: 2, btcDominancePct: 3, marketCapChangePct24h: 4, activeCoins: 5 },
    'market:crypto-top': { rows: [] },
  });
  const props: MarketTabProps = {
    data: fake.api,
    localeSource: createLocaleSource(),
    cache,
    nonce: 0,
    active: true,
    activeId: 'crypto',
    categories: CATEGORIES,
    selectTab: () => undefined,
  };
  return { view: mount(createElement(CryptoTab, props)), callsOf: fake.callsOf };
}

describe('模块开关 = 不订阅', () => {
  it('关掉成交额榜：只订阅 3 条榜单，卡片也不画', async () => {
    storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
      version: 1,
      pages: { crypto: [{ id: 'c.volume', enabled: false }] },
    }));
    syncFromStorage();
    const { view, callsOf } = mountCrypto();
    mounted = view;
    await settle();
    expect(callsOf('market:crypto-top')).toBe(3);
    expect(view.query('[data-module="coin-volume"]')).toBeNull();
    expect(view.query('[data-module="coin-cap"]')).not.toBeNull();
  });

  it('关掉总览：global-stats 一次也不订阅', async () => {
    storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
      version: 1,
      pages: { crypto: [{ id: 'c.stats', enabled: false }] },
    }));
    syncFromStorage();
    const { view, callsOf } = mountCrypto();
    mounted = view;
    await settle();
    expect(callsOf('coingecko:global-stats')).toBe(0);
    expect(view.query('.dsh-invest-market-stats')).toBeNull();
  });
});
