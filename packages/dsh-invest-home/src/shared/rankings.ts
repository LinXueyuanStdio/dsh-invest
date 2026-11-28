/**
 * 榜单页的类目种子：只有 id / 双语文案 / 顺序，不含任何 provider 数据。
 *
 * 面板由下游按 `category` id 分组；已知 id 用这份文案，未知 id 必须自带 label/order。
 *
 * @module dsh-invest-home/shared/rankings
 */

import type { LocalizedText } from 'dsh-invest';

/** 一个内置类目。 */
export interface RankingCategorySeed {
  readonly id: string;
  readonly label: LocalizedText;
  readonly order: number;
}

/** 内置类目；顺序即二级 tablist 的顺序。 */
export const RANKING_CATEGORIES: readonly RankingCategorySeed[] = Object.freeze([
  { id: 'a-share', label: { zh: 'A股', en: 'A-shares' }, order: 10 },
  { id: 'sector', label: { zh: '板块', en: 'Sectors' }, order: 20 },
  { id: 'etf', label: { zh: 'ETF', en: 'ETFs' }, order: 30 },
  { id: 'convertible', label: { zh: '可转债', en: 'Convertibles' }, order: 40 },
  { id: 'futures', label: { zh: '期货', en: 'Futures' }, order: 50 },
  { id: 'hk', label: { zh: '港股', en: 'Hong Kong' }, order: 60 },
  { id: 'us', label: { zh: '美股', en: 'US' }, order: 70 },
]);
