/**
 * 加密货币页「衍生品」卡片：数据渲染、按场景隐藏、模块开关不订阅。
 *
 * @module dsh-invest-market/tests/client/tabs/crypto-derivatives
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { CryptoTab } from '../../../src/client/tabs/crypto-tab.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { CATEGORY_META } from '../../../src/client/category-meta.ts';
import { MODULE_PREFS_KEY, defaultOrderOf, syncFromStorage } from '../../../src/client/module-prefs.ts';
import type { MarketCategory, MarketTabProps } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';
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

const FRAMES = {
  'market:crypto-top': { rows: [] },
  'market:crypto-global': { totalMarketCapUsd: 1, totalVolumeUsd: 2, btcDominancePct: 3, marketCapChangePct24h: 4, activeCoins: 5 },
  'market:crypto-liquidation-rank': {
    rows: [{ symbol: 'BTC', liquidationUsd24h: 1000000, longLiquidationUsd24h: 600000, shortLiquidationUsd24h: 400000 }],
  },
  'market:crypto-exchange-rank': {
    rows: [{ exchange: 'Binance', openInterestUsd: 1000000000, volumeUsd: 500000000, liquidationUsd24h: 1000000 }],
  },
  'market:crypto-perp-pairs': {
    coin: 'BTC',
    rows: [{
      exchange: 'Binance', instrumentId: 'BTCUSDT', symbol: 'BTC/USDT', price: 60000,
      priceChangePct24h: 1.5, volumeUsd: 1_000_000_000, longVolumeUsd: 500_000_000,
      shortVolumeUsd: 500_000_000, openInterestUsd: 2_000_000_000, openInterestQuantity: 30000,
      openInterestChangePct24h: 2, fundingRate: 0.01, nextFundingTime: 1700000000000,
      longLiquidationUsd24h: 10, shortLiquidationUsd24h: 20, openInterestVolumeRatio: 1.2,
    }],
  },
  'market:crypto-long-short': {
    kind: 'global-account', exchange: 'Binance', symbol: 'BTCUSDT', interval: '1d',
    points: [
      { time: 1, longPercent: 55, shortPercent: 45, ratio: 1.22 },
      { time: 2, longPercent: 60, shortPercent: 40, ratio: 1.5 },
    ],
  },
  'market:crypto-etf-flows': {
    asset: 'bitcoin', days: 30,
    points: [{ time: 1704931200000, flowUsd: 655300000, priceUsd: 46663, etfFlows: [] }],
  },
  'market:crypto-max-pain': {
    coin: 'BTC', exchange: 'Deribit',
    rows: [{
      date: '261020', maxPainPrice: 100000, callOpenInterest: 1, putOpenInterest: 2,
      callOpenInterestNotional: 1_000_000_000, putOpenInterestNotional: 2_000_000_000,
    }],
  },
  'market:crypto-exchange-balance': {
    coin: 'BTC',
    rows: [{ exchange: 'Binance', totalBalance: 100000, balanceChange1d: 200, balanceChangePercent1d: 1.2 }],
  },
  'market:crypto-basis': {
    exchange: 'Binance', symbol: 'BTCUSDT', interval: '1d',
    points: [{ time: 1, openBasis: 0.1, closeBasis: 0.2, openChange: 1, closeChange: 2 }],
  },
};

function mountCrypto(options: {
  readonly frames?: Record<string, unknown>;
  readonly errors?: Record<string, unknown>;
  readonly silent?: boolean;
} = {}): { view: Mounted; callsOf: (id: string) => number } {
  const fake = framesData(options.frames ?? FRAMES, {
    ...(options.errors === undefined ? {} : { errors: options.errors }),
    ...(options.silent === true ? { silent: true } : {}),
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

const NEW_MODULE_IDS = [
  'crypto-liquidation-rank',
  'crypto-exchange-rank',
  'crypto-perp-pairs',
  'crypto-long-short',
  'crypto-etf-flows',
  'crypto-max-pain',
  'crypto-exchange-balance',
  'crypto-basis',
] as const;

describe('加密货币页的衍生品卡片', () => {
  it('八张卡都画出来，且带上 CoinGlass 的署名', async () => {
    const { view } = mountCrypto();
    mounted = view;
    await flush();
    expect(view.query('[data-section="crypto-derivatives"]')).not.toBeNull();
    expect(view.text()).toContain('Data Source: CoinGlass');
    for (const id of NEW_MODULE_IDS) {
      expect(view.query(`[data-module="${id}"]`), id).not.toBeNull();
    }
    expect(view.text()).toContain('BTC');
    expect(view.text()).toContain('1.50%');
    expect(view.text()).toContain('1.50');
    expect(view.query('[data-module="crypto-liquidation-rank"] .dsh-invest-market-depth')?.textContent).toContain('60.0%');
    expect(view.query('[data-module="crypto-etf-flows"] .dsh-invest-market-depth')?.textContent).toContain('$655.30M');
  });

  it('某个场景没有候选 → 只有这张卡不画，其他卡不受影响', async () => {
    const { view } = mountCrypto({
      errors: { 'market:crypto-perp-pairs': { code: 'not-covered', message: 'no provider' } },
    });
    mounted = view;
    await flush();
    expect(view.query('[data-module="crypto-perp-pairs"]')).toBeNull();
    expect(view.query('[data-module="crypto-liquidation-rank"]')).not.toBeNull();
  });

  it('衍生品场景缺凭据时保留每张可排序的卡片', async () => {
    const errors: Record<string, unknown> = {};
    for (const id of [
      'market:crypto-liquidation-rank', 'market:crypto-exchange-rank',
      'market:crypto-perp-pairs', 'market:crypto-long-short', 'market:crypto-etf-flows',
      'market:crypto-max-pain', 'market:crypto-exchange-balance', 'market:crypto-basis',
    ]) errors[id] = { code: 'unconfigured', message: 'no key' };
    const { view } = mountCrypto({ errors });
    mounted = view;
    await flush();
    expect(view.queryAll('[data-section="crypto-derivatives"] .dsh-invest-market-source-setup')).toHaveLength(8);
    expect(view.text()).not.toContain('Data Source: CoinGlass');
  });

  it('首帧还在 loading：整个衍生品分区不画，避免先闪一下骨架', async () => {
    const { view } = mountCrypto({ silent: true });
    mounted = view;
    await flush();
    expect(view.query('[data-section="crypto-derivatives"]')).toBeNull();
  });

  it('所有加密模块都关掉：衍生品分区不画', async () => {
    storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
      version: 1,
      pages: { crypto: defaultOrderOf('crypto').map((id) => ({ id, enabled: false })) },
    }));
    syncFromStorage();
    const { view } = mountCrypto();
    mounted = view;
    await flush();
    expect(view.query('[data-section="crypto-derivatives"]')).toBeNull();
  });

  it('关掉一张衍生品卡：不订阅那个场景，也不画卡', async () => {
    storage.setItem(MODULE_PREFS_KEY, JSON.stringify({
      version: 1,
      pages: { crypto: [{ id: 'crypto.basis', enabled: false }] },
    }));
    syncFromStorage();
    const { view, callsOf } = mountCrypto();
    mounted = view;
    await flush();
    expect(callsOf('market:crypto-basis')).toBe(0);
    expect(view.query('[data-module="crypto-basis"]')).toBeNull();
    expect(view.query('[data-module="crypto-liquidation-rank"]')).not.toBeNull();
  });
});
