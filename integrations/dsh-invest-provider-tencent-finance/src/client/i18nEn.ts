/**
 * 「成交趋势」卡的英文文案。
 *
 * `satisfies Record<DictKey, string>` 让漏译/多译在编译期报错；key 集合的真源在
 * `i18nZh.ts`。
 *
 * @module dsh-invest-provider-tencent-finance/client/i18nEn
 */

import type { DictKey } from './i18nZh.ts';

export const DICT_EN = {
  'state.loading': 'Loading…',
  'state.empty': 'No data',
  'state.emptyHint': 'Auto-refreshes shortly',
  'state.error': 'Failed to load',
  'state.retry': 'Retry',
  'state.stale': 'Quotes may be stale',

  'turnover.latest': 'Latest',
  'turnover.change': 'vs. prior day',
  'turnover.dayChange': 'Day change',
  'turnover.date': 'Date',
  'turnover.amount': 'Turnover (yuan)',
  'turnover.caption': 'Shanghai + Shenzhen turnover, last {count} trading days',
  'turnover.caveat': 'Daily turnover; while the market is open the latest bar is partial, so the day change understates',
  'turnover.chartAria': 'Turnover over the last {count} trading days',
  'detail.turnover': 'Market turnover: last {count} trading days',
} satisfies Record<DictKey, string>;
