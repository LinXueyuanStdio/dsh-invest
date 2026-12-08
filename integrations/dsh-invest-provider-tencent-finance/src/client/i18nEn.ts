/**
 * 「成交趋势」「全球机会」两张卡的英文文案。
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

  'turnover.latest': 'Latest',
  'turnover.days': '{count} days',
  'turnover.scope': 'Shanghai + Shenzhen turnover',
  'turnover.change': 'vs. prior day',
  'turnover.dayChange': 'Day change',
  'turnover.date': 'Date',
  'turnover.amount': 'Turnover (yuan)',
  'turnover.caveat': 'Daily turnover; while the market is open the latest bar is partial, so the day change understates',
  'turnover.chartAria': 'Turnover over the last {count} trading days (dashed line: average)',
  'detail.turnover': 'Market turnover: last {count} trading days',

  'global.asset.sse': 'SSE Composite',
  'global.asset.hangSeng': 'Hang Seng',
  'global.asset.nasdaq': 'Nasdaq',
  'global.asset.kospi': 'KOSPI',
  'global.asset.nikkei': 'Nikkei 225',
  'global.asset.brent': 'Brent crude',
  'global.asset.newYorkGold': 'New York gold',
  'global.caption': 'Global markets · {count} assets',
  'global.breadth.up': '{count} up',
  'global.breadth.down': '{count} down',
  'global.breadth.flat': '{count} flat',
  'global.group.indices': 'Global indices',
  'global.group.commodities': 'Commodities',
  'global.asOf': 'As of {time}',
  'global.source.sina': 'Source: Sina Finance',
  'global.source.tencent': 'Source: Tencent quotes',
  'global.unavailable': 'No quote',
  'global.detailCaption': 'Global markets: latest quotes for {count} assets',
  'global.asset': 'Asset',
  'global.price': 'Last',
  'global.change': 'Change',
  'global.changePct': 'Change %',
  'global.open': 'Open',
  'global.high': 'High',
  'global.low': 'Low',
  'global.marketTime': 'Market time',
  'column.open': 'Open',
} satisfies Record<DictKey, string>;
