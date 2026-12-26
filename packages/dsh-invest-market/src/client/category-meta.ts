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

import { PREDICTION_VENUES, predictionScene } from '../shared/prediction-scenes.ts';
import type { CategoryMeta, MarketCategoryId } from './types.ts';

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
  'news',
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
      'market:world-indices',
      'market:futures',
      'market:us-movers',
      'market:hk-movers',
      'market:headlines',
      'market:flash',
    ],
  },
  {
    id: 'a-share',
    titleKey: 'category.a-share',
    summaryKey: 'category.a-share.summary',
    coverage: 'full',
    datasets: [
      'market:auction-benchmark', 'market:limit-statistics', 'market:opened-limits',
      'market:limit-down', 'market:sector-directory', 'market:ipo-calendar',
      'market:a-share-indices', 'market:intraday-trends', 'market:breadth',
      'market:turnover', 'market:capital-flow', 'market:a-share-limit-up',
      'market:a-share-movers', 'market:hotspots', 'market:hot-sectors',
      'market:limit-pools', 'market:sector-flow', 'market:skyrocket',
      'market:abnormal-stocks', 'market:ladder', 'market:anomalies',
      'market:hot-history', 'market:trading-days',
    ],
  },
  {
    id: 'hk',
    titleKey: 'category.hk',
    summaryKey: 'category.hk.summary',
    coverage: 'partial',
    datasets: [
      'market:hk-quotes', 'market:hk-applications', 'market:hk-ipo',
      'market:hk-issue',
    ],
  },
  {
    id: 'us',
    titleKey: 'category.us',
    summaryKey: 'category.us.summary',
    coverage: 'partial',
    datasets: ['market:us-quotes'],
  },
  {
    id: 'crypto',
    titleKey: 'category.crypto',
    summaryKey: 'category.crypto.summary',
    coverage: 'full',
    datasets: [
      'market:crypto-top',
      'market:crypto-global',
      'market:crypto-liquidation-rank',
      'market:crypto-exchange-rank',
      'market:crypto-perp-pairs',
      'market:crypto-long-short',
      'market:crypto-etf-flows',
      'market:crypto-max-pain',
      'market:crypto-exchange-balance',
      'market:crypto-basis',
    ],
  },
  {
    id: 'prediction',
    titleKey: 'category.prediction',
    summaryKey: 'category.prediction.summary',
    coverage: 'partial',
    datasets: PREDICTION_VENUES.map(predictionScene),
  },
  {
    id: 'etf',
    titleKey: 'category.etf',
    summaryKey: 'category.etf.summary',
    coverage: 'partial',
    datasets: [
      'market:etf-ranking', 'market:etf-flow-panel', 'market:fund-profile',
      'market:fund-portfolio', 'market:fund-nav', 'market:fund-nav-snapshot',
      'market:fund-volatility', 'market:fund-returns', 'market:fund-drawdowns',
      'market:fund-indicators', 'market:fund-allocation', 'market:fund-industries',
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
      'market:futures', 'market:futures-basis', 'market:futures-main',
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
    id: 'news',
    titleKey: 'category.news',
    summaryKey: 'category.news.summary',
    coverage: 'partial',
    datasets: [
      'market:flash', 'market:topics', 'market:news-by-category',
      'market:flash-refresh', 'market:article',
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
    datasets: ['market:convertible-ranking'],
  },
  {
    id: 'all',
    titleKey: 'category.all',
    summaryKey: 'category.all.summary',
    coverage: 'full',
    datasets: [],
  },
];
