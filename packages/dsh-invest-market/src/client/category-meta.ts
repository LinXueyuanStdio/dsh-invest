/**
 * 行情页行情分类的**纯数据**（不含 React 组件）。
 *
 * 与 `categories.tsx` 分开，是为了让「全部分类」页与单测能只读这份表，而不把
 * 分类页面组件（以及它们背后的 dataset 订阅）一起拖进来 —— 也避免
 * 注册表 → 全部分类页 → 注册表 的循环 import。
 *
 * `coverage` 是**诚实**的一部分：它说明这个分类当前能画多少，不是「规划」。
 * 只有 provider 真的供数了才写 `full` / `partial`；没有就写 `none`。
 *
 * @module dsh-invest-market/client/category-meta
 */

import { CARD_SCENES } from './card-scenes.ts';
import type { CategoryMeta, MarketCategoryId } from './types.ts';

/** 静态目录只列场景，组件按需订阅。 */
function cardScenes(category: MarketCategoryId): string[] {
  return [...new Set(Object.entries(CARD_SCENES).filter(([id]) => id.startsWith(category + '.')).flatMap(([, ids]) => [...ids]))];
}

/** 行情分类的 id，顺序就是 tablist 与全部分类页的顺序。 */
export const MARKET_CATEGORY_IDS: readonly MarketCategoryId[] = [
  'global',
  'a-share',
  'hk',
  'us',
  'crypto',
  'prediction',
  'etf',
  'futures',
  'options',
  'gold',
  'convertible',
  'all',
];

/** 没有可匹配的市场偏好时展示全球。 */
export const DEFAULT_CATEGORY_ID: MarketCategoryId = 'global';

export function defaultCategoryOf(markets: readonly string[] = []): MarketCategoryId {
  for (const market of markets) {
    if (market === 'cn') return 'a-share';
    if (market === 'hk' || market === 'us' || market === 'crypto' || market === 'prediction') return market;
  }
  return DEFAULT_CATEGORY_ID;
}

/** 分类注册表的纯数据部分。 */
export const CATEGORY_META: readonly CategoryMeta[] = [
  {
    id: 'global',
    titleKey: 'category.global',
    summaryKey: 'category.global.summary',
    coverage: 'full',
    datasets: cardScenes('global'),
  },
  {
    id: 'a-share',
    titleKey: 'category.a-share',
    summaryKey: 'category.a-share.summary',
    coverage: 'full',
    datasets: [
      'market:auction-benchmark', 'market:limit-statistics', 'market:opened-limits',
      'market:auction-dates', 'market:auction-opportunities',
      'market:limit-down', 'market:sector-directory', 'market:ipo-calendar',
      ...cardScenes('a-share'), 'market:skyrocket',
      'market:abnormal-stocks', 'market:ladder',
      'market:hot-reason', 'market:hot-history', 'market:trading-days',
    ],
  },
  {
    id: 'hk',
    titleKey: 'category.hk',
    summaryKey: 'category.hk.summary',
    coverage: 'partial',
    datasets: [
      ...cardScenes('hk'), 'market:hk-applications', 'market:hk-ipo',
      'market:hk-issue',
    ],
  },
  {
    id: 'us',
    titleKey: 'category.us',
    summaryKey: 'category.us.summary',
    coverage: 'partial',
    datasets: cardScenes('us'),
  },
  {
    id: 'crypto',
    titleKey: 'category.crypto',
    summaryKey: 'category.crypto.summary',
    coverage: 'full',
    datasets: cardScenes('crypto'),
  },
  {
    id: 'prediction',
    titleKey: 'category.prediction',
    summaryKey: 'category.prediction.summary',
    coverage: 'partial',
    datasets: cardScenes('prediction'),
  },
  {
    id: 'etf',
    titleKey: 'category.etf',
    summaryKey: 'category.etf.summary',
    coverage: 'partial',
    datasets: [
      ...cardScenes('etf'), 'market:fund-profile',
      'market:fund-portfolio', 'market:fund-nav', 'market:fund-nav-snapshot',
      'market:fund-volatility', 'market:fund-returns', 'market:fund-drawdowns',
      'market:fund-indicators', 'market:fund-allocation', 'market:fund-industries',
      'market:fund-rsi', 'market:fund-drawdown-comparison', 'market:fund-diagnosis',
      'market:fund-holders', 'market:fund-top-holders', 'market:fund-financials',
      'market:fund-income', 'market:fund-balance', 'market:fund-dividends',
      'market:fund-news', 'market:fund-offerings', 'market:qdii-summary',
      'market:fund-search', 'market:manager-experience',
      'market:qdii-list', 'market:fund-company', 'market:manager-profile',
      'market:manager-performance', 'market:manager-style', 'market:fund-stock-dates',
      'market:fund-bond-dates', 'market:fund-stocks', 'market:fund-bonds',
    ],
  },
  {
    id: 'futures',
    titleKey: 'category.futures',
    summaryKey: 'category.futures.summary',
    coverage: 'partial',
    datasets: [
      'market:futures', 'market:derivatives-daily', 'market:futures-basis', 'market:futures-main',
      'market:futures-varieties', 'market:futures-plates', 'market:futures-contracts',
      'market:futures-continuous', 'market:futures-secondary', 'market:futures-indices',
      'market:futures-contract', 'market:futures-daily', 'market:futures-intraday',
      'market:futures-session', 'market:futures-trading-schedule', 'market:futures-basis-history',
      'market:futures-warehouse', 'market:futures-positions', 'market:futures-company-positions',
      'market:futures-contract-positions', 'market:futures-position-history', 'market:futures-companies',
    ],
  },
  {
    id: 'options',
    titleKey: 'category.options',
    summaryKey: 'category.options.summary',
    coverage: 'partial',
    datasets: [
      'market:option-varieties', 'market:option-contracts', 'instrument:option-chain',
      'market:options-contract', 'market:options-daily', 'market:options-intraday',
      'market:options-session',
    ],
  },
  {
    id: 'gold',
    titleKey: 'category.gold',
    summaryKey: 'category.gold.summary',
    coverage: 'full',
    datasets: ['market:metals'],
  },
  {
    id: 'convertible',
    titleKey: 'category.convertible',
    summaryKey: 'category.convertible.summary',
    coverage: 'partial',
    datasets: [...cardScenes('convertible'), 'market:yield-curves'],
  },
  {
    id: 'all',
    titleKey: 'category.all',
    summaryKey: 'category.all.summary',
    coverage: 'full',
    datasets: [],
  },
];
