/**
 * 隐藏的模块不订阅：设置关掉「成交额榜」后，币页只订阅三条榜单。
 *
 * @module dsh-invest-market/tests/client/tabs/module-gating
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { GlobalTab } from '../../../src/client/tabs/global-tab.tsx';
import { AShareTab } from '../../../src/client/tabs/a-share-tab.tsx';
import { CryptoTab } from '../../../src/client/tabs/crypto-tab.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { MODULE_PREFS_KEY, syncFromStorage } from '../../../src/client/module-prefs.ts';
import { CATEGORY_META } from '../../../src/client/category-meta.ts';
import type { MarketCategory, MarketTabProps } from '../../../src/client/types.ts';
import { flush, settle, mount, type Mounted } from '../helpers/kit.ts';
import { framesData } from '../helpers/data.ts';

let mounted: Mounted | undefined;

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
  const fake = framesData({
    'market:crypto-global': { totalMarketCapUsd: 1, totalVolumeUsd: 2, btcDominancePct: 3, marketCapChangePct24h: 4, activeCoins: 5 },
    'market:crypto-top': { rows: [] },
  });
  const props: MarketTabProps = {
    data: fake.api,
    localeSource: createLocaleSource(),
    nonce: 0,
    active: true,
    activeId: 'crypto',
    categories: CATEGORIES,
    selectTab: () => undefined,
  };
  return { view: mount(createElement(CryptoTab, props)), callsOf: fake.callsOf };
}

describe('模块开关 = 不订阅', () => {
  it('A 股涨跌家数和成交额随各自的显隐独立订退', async () => {
    const hide = (id: string) => {
      storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
        version: 1, pages: { 'a-share/market': [{ id, enabled: false }] },
      }));
      syncFromStorage();
    };
    hide('a-share.breadth');
    const fake = framesData();
    mounted = mount(createElement(AShareTab, {
      data: fake.api, localeSource: createLocaleSource(), nonce: 0, active: true, activeId: 'a-share',
      categories: CATEGORIES, selectTab: () => {},
    }));
    await settle();
    expect(fake.callsOf('market:breadth')).toBe(0);
    expect(fake.liveOf('market:turnover')).toBe(1);
    await flush(() => hide('a-share.turnover'));
    expect(fake.liveOf('market:breadth')).toBe(1);
    expect(fake.liveOf('market:turnover')).toBe(0);
  });

  it('全球页最后一个使用者关闭才停止订阅，日历关闭立即停订', async () => {
    const disable = (...names: string[]) => {
      storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
        version: 1, pages: { global: names.map(name => ({ id: 'global.' + name, enabled: false })) },
      }));
      syncFromStorage();
    };
    disable('events', 'fx', 'curve', 'heat', 'commodities');
    const fake = framesData({});
    mounted = mount(createElement(GlobalTab, {
      data: fake.api, localeSource: createLocaleSource(), nonce: 0, active: true, activeId: 'global',
      categories: CATEGORIES, selectTab: () => {},
    }));
    await settle();
    expect(fake.liveOf('calendar:macro')).toBe(0);
    for (const id of ['world-fx', 'us-curve', 'world-extra', 'world-contracts', 'regional-indices', 'russell-future', 'asia-futures']) {
      expect(fake.liveOf('market:' + id)).toBe(1);
    }
    await flush(() => disable('events', 'fx', 'cny', 'curve', 'bonds', 'heat', 'indices', 'commodities', 'futures', 'rank', 'liquidity', 'compare', 'risk', 'tech', 'chinaStocks', 'correlation', 'ratios', 'breadth'));
    for (const id of ['world-fx', 'us-curve', 'world-extra', 'world-contracts', 'regional-indices', 'russell-future', 'asia-futures', 'futures', 'world-returns', 'us-quotes', 'us-overnight', 'shibor']) {
      expect(fake.liveOf('market:' + id)).toBe(0);
    }
  });

  it('关掉成交额榜：只订阅 3 条榜单，卡片也不画', async () => {
    storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
      version: 1,
      pages: { crypto: [{ id: 'crypto.volume', enabled: false }] },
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
      pages: { crypto: [{ id: 'crypto.stats', enabled: false }] },
    }));
    syncFromStorage();
    const { view, callsOf } = mountCrypto();
    mounted = view;
    await settle();
    expect(callsOf('market:crypto-global')).toBe(0);
    expect(view.query('.dsh-invest-market-stats')).toBeNull();
  });
});
