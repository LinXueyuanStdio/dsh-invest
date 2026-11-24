/**
 * 行情页十个分类的**纯数据**（不含 React 组件）。
 *
 * 与 `categories.tsx` 分开，是为了让「全部分类」页与单测能只读这份表，而不把
 * 十个页面组件（以及它们背后的 dataset 订阅）一起拖进来 —— 也避免
 * 注册表 → 全部分类页 → 注册表 的循环 import。
 *
 * `coverage` 是**诚实**的一部分：它说明这个分类当前能画多少，不是「规划」。
 * 只有 provider 真的供数了才写 `full` / `partial`；没有就写 `none` 并给出
 * `providerKey`，缺口页据此说明需要装什么。
 *
 * @module dsh-invest-market/client/category-meta
 */

import type { CategoryMeta, MarketCategoryId } from './types.ts';

/** 十个分类的 id，顺序就是 tablist 与全部分类页的顺序。 */
export const MARKET_CATEGORY_IDS: readonly MarketCategoryId[] = [
  'global',
  'a-share',
  'hk',
  'us',
  'crypto',
  'etf',
  'futures',
  'gold',
  'convertible',
  'all',
];

/** 首次打开落在哪一页（与 tab 顺序一致）。 */
export const DEFAULT_CATEGORY_ID: MarketCategoryId = 'global';

/** 分类注册表的纯数据部分。 */
export const CATEGORY_META: readonly CategoryMeta[] = [
  {
    id: 'global',
    titleKey: 'category.global',
    summaryKey: 'category.global.summary',
    coverage: 'full',
    datasets: [
      'sina:world-indices',
      'sina:futures',
      'eastmoney:us-movers',
      'eastmoney:hk-movers',
      'eastmoney:headlines',
      'eastmoney:flash',
    ],
  },
  {
    id: 'a-share',
    titleKey: 'category.a-share',
    summaryKey: 'category.a-share.summary',
    coverage: 'full',
    datasets: [
      'tencent:index-quotes',
      'eastmoney:trends',
      'eastmoney:breadth',
      'tencent:turnover',
      'eastmoney:capital-flow',
      'eastmoney:limit-up',
      'eastmoney:movers',
      'eastmoney:hotspots',
      'eastmoney:hot-sectors',
    ],
  },
  {
    id: 'hk',
    titleKey: 'category.hk',
    summaryKey: 'category.hk.summary',
    providerKey: 'category.hk.provider',
    coverage: 'partial',
    datasets: ['sina:hk'],
  },
  {
    id: 'us',
    titleKey: 'category.us',
    summaryKey: 'category.us.summary',
    providerKey: 'category.us.provider',
    coverage: 'partial',
    datasets: ['sina:us'],
  },
  {
    id: 'crypto',
    titleKey: 'category.crypto',
    summaryKey: 'category.crypto.summary',
    providerKey: 'category.crypto.provider',
    coverage: 'full',
    datasets: ['coingecko:top-coins'],
  },
  {
    id: 'etf',
    titleKey: 'category.etf',
    summaryKey: 'category.etf.summary',
    providerKey: 'category.etf.provider',
    coverage: 'partial',
    datasets: ['eastmoney:etf-quotes'],
  },
  {
    id: 'futures',
    titleKey: 'category.futures',
    summaryKey: 'category.futures.summary',
    providerKey: 'category.futures.provider',
    coverage: 'partial',
    datasets: ['sina:futures'],
  },
  {
    id: 'gold',
    titleKey: 'category.gold',
    summaryKey: 'category.gold.summary',
    providerKey: 'category.gold.provider',
    coverage: 'full',
    datasets: ['sina:metals'],
  },
  {
    id: 'convertible',
    titleKey: 'category.convertible',
    summaryKey: 'category.convertible.summary',
    providerKey: 'category.convertible.provider',
    coverage: 'partial',
    datasets: ['sina:convertibles'],
  },
  {
    id: 'all',
    titleKey: 'category.all',
    summaryKey: 'category.all.summary',
    coverage: 'full',
    datasets: [],
  },
];
