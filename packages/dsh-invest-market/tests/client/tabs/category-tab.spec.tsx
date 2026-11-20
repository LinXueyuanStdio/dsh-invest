/**
 * 部分覆盖的分类页：只画有的那几条，并说清还差什么。
 *
 * @module dsh-invest-market/tests/client/tabs/category-tab
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { CategoryTab } from '../../../src/client/tabs/category-tab.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { CATEGORY_META } from '../../../src/client/category-meta.ts';
import type { MarketCategory, MarketCategoryId, MarketTabProps, OpenInstrumentTarget } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';
import { framesData, silentData } from '../helpers/data.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
});

/** 真实注册表的十项（配占位 icon/component；本页只读 meta）。 */
const CATEGORIES: readonly MarketCategory[] = CATEGORY_META.map((meta) => ({
  ...meta,
  icon: () => null,
  component: () => null,
}) as unknown as MarketCategory);

/** 七个资产（只给测试关心的几条，其余推 null 不影响）。 */
function globalFrame(): Record<string, unknown> {
  const stamp = '2026-11-20 10:00:00';
  return {
    quotes: [
      { id: 'hangSeng', price: 22372, previousClose: 22800, open: null, high: null, low: null, change: -428, changePct: -1.88, marketTime: stamp },
      { id: 'nasdaq', price: 22484, previousClose: 22385, open: null, high: null, low: null, change: 99, changePct: 0.44, marketTime: stamp },
      { id: 'brent', price: 92.51, previousClose: 92, open: null, high: null, low: null, change: 0.5, changePct: 0.55, marketTime: stamp },
      { id: 'newYorkGold', price: 3549, previousClose: 3677, open: null, high: null, low: null, change: -128, changePct: -3.48, marketTime: stamp },
    ],
    unavailable: [],
  };
}

/** 挂一个部分覆盖分类页。 */
function mountCategory(activeId: MarketCategoryId, options: {
  readonly data?: MarketTabProps['data'];
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
  readonly onRestartGuide?: () => void;
} = {}): Mounted {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  const props: MarketTabProps = {
    data: options.data ?? framesData({ 'sina:global': globalFrame() }).api,
    localeSource: createLocaleSource(),
    cache,
    nonce: 0,
    active: true,
    activeId,
    categories: CATEGORIES,
    selectTab: () => undefined,
    ...(options.onOpenInstrument === undefined ? {} : { onOpenInstrument: options.onOpenInstrument }),
    ...(options.onRestartGuide === undefined ? {} : { onRestartGuide: options.onRestartGuide }),
    now: () => Date.parse('2026-11-20T12:00:00+08:00'),
  };
  return mount(createElement(CategoryTab, props));
}

describe('CategoryTab', () => {
  it('港股只有恒生一张卡，并点名长桥凭据', async () => {
    mounted = mountCategory('hk');
    await flush();
    expect(mounted.queryAll('.dsh-invest-market-global-item')).toHaveLength(1);
    expect(mounted.text()).toContain('22,372.00');
    expect(mounted.text()).toContain('Longbridge');
  });

  it('期货是布伦特 + 纽约金两张卡，并说明内盘未接', async () => {
    mounted = mountCategory('futures');
    await flush();
    expect(mounted.queryAll('.dsh-invest-market-global-item')).toHaveLength(2);
    expect(mounted.text()).toContain('92.51');
    expect(mounted.text()).toContain('3,549.00');
    expect(mounted.text()).toContain('domestic futures');
  });

  it('黄金只有纽约金，并说明更多贵金属未接', async () => {
    mounted = mountCategory('gold');
    await flush();
    expect(mounted.queryAll('.dsh-invest-market-global-item')).toHaveLength(1);
    expect(mounted.text()).toContain('3,549.00');
    expect(mounted.text()).toContain('metals');
  });

  it('美股只有纳斯达克，并点名 FMP Key', async () => {
    mounted = mountCategory('us');
    await flush();
    expect(mounted.text()).toContain('22,484.00');
    expect(mounted.text()).toContain('FMP');
  });

  it('资产这一帧缺失时标「暂不可用」，不画 0', async () => {
    mounted = mountCategory('hk', {
      data: framesData({ 'sina:global': { quotes: [], unavailable: ['hangSeng'] } }).api,
    });
    await flush();
    expect(mounted.text()).toContain('Unavailable');
    expect(mounted.text()).not.toContain('0.00');
  });

  it('点卡打开 quote-only 详情', async () => {
    const open = vi.fn();
    mounted = mountCategory('hk', { onOpenInstrument: open });
    await flush();
    const cell = mounted.query('.dsh-invest-market-global-item.is-clickable') as HTMLElement | null;
    await flush(() => { cell?.click(); });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({
      instrumentId: 'sina-global:hangSeng',
      template: 'market:quote',
    }));
  });

  it('整份载荷空时给缺口空卡与引导入口', async () => {
    const onRestartGuide = vi.fn();
    mounted = mountCategory('hk', { data: silentData(), onRestartGuide });
    await flush();
    // 静默数据面 → 加载态，不是空态；这里验的是「不会假装有数据」。
    expect(mounted.text()).toContain('Loading');
    mounted.unmount();
    mounted = mountCategory('hk', {
      data: framesData({ 'sina:global': { quotes: [], unavailable: [] } }).api,
      onRestartGuide,
    });
    await flush();
    const card = mounted.query('.dsh-invest-market-empty-card');
    expect(card).not.toBeNull();
    const action = card?.querySelector('button') as HTMLElement | null;
    await flush(() => { action?.click(); });
    expect(onRestartGuide).toHaveBeenCalledTimes(1);
  });
});
