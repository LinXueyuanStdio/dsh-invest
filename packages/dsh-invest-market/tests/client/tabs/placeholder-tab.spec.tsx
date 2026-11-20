/**
 * 缺口分类页：不订阅、不假数据、说清装哪个插件。
 *
 * @module dsh-invest-market/tests/client/tabs/placeholder-tab
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { PlaceholderTab } from '../../../src/client/tabs/placeholder-tab.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { CATEGORY_META } from '../../../src/client/category-meta.ts';
import type { MarketCategory, MarketCategoryId, MarketTabProps } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';
import { framesData } from '../helpers/data.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
});

/** 真实注册表的十项（配占位 icon/component）。 */
const CATEGORIES: readonly MarketCategory[] = CATEGORY_META.map((meta) => ({
  ...meta,
  icon: () => null,
  component: () => null,
}) as unknown as MarketCategory);

/** 挂一个缺口分类页。 */
function mountPlaceholder(activeId: MarketCategoryId, options: {
  readonly onRestartGuide?: () => void;
} = {}): { view: Mounted; calls: () => number } {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  const fake = framesData({});
  const props: MarketTabProps = {
    data: fake.api,
    localeSource: createLocaleSource(),
    cache,
    nonce: 0,
    active: true,
    activeId,
    categories: CATEGORIES,
    selectTab: () => undefined,
    ...(options.onRestartGuide === undefined ? {} : { onRestartGuide: options.onRestartGuide }),
  };
  return { view: mount(createElement(PlaceholderTab, props)), calls: fake.calls };
}

describe('PlaceholderTab', () => {
  it('三个缺口分类都不订阅任何 dataset', async () => {
    for (const id of ['crypto', 'etf', 'convertible'] as const) {
      const { view, calls } = mountPlaceholder(id);
      await flush();
      expect(calls(), `${id} 不该订阅`).toBe(0);
      view.unmount();
    }
  });

  it('加密货币点名 Binance / CCXT', async () => {
    const { view } = mountPlaceholder('crypto');
    mounted = view;
    expect(view.text()).toContain('No data source for this category yet');
    expect(view.text()).toContain('dsh-invest-provider-binance');
    expect(view.text()).toContain('dsh-invest-provider-ccxt');
  });

  it('ETF 说清目录在哪、缺的是列表 dataset', async () => {
    const { view } = mountPlaceholder('etf');
    mounted = view;
    expect(view.text()).toContain('dsh-invest-provider-eastmoney');
    expect(view.text()).toContain('list dataset');
  });

  it('可转债只说缺覆盖，不编造来源', async () => {
    const { view } = mountPlaceholder('convertible');
    mounted = view;
    expect(view.text()).toContain('No provider covers convertible bonds yet.');
  });

  it('有引导入口时按钮触发它；没有时不画按钮', async () => {
    const onRestartGuide = vi.fn();
    const withAction = mountPlaceholder('crypto', { onRestartGuide });
    mounted = withAction.view;
    const action = withAction.view.query('.dsh-invest-market-empty-card-action') as HTMLElement | null;
    expect(action).not.toBeNull();
    await flush(() => { action?.click(); });
    expect(onRestartGuide).toHaveBeenCalledTimes(1);
    withAction.view.unmount();

    const without = mountPlaceholder('crypto');
    mounted = without.view;
    expect(without.view.query('.dsh-invest-market-empty-card-action')).toBeNull();
  });
});
