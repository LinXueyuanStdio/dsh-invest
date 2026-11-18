/**
 * 四张东财卡片的界面文案(英文)。
 *
 * `satisfies Record<DictKey, string>` 是奇偶性的唯一守卫:中文加了 key 而这里没跟,
 * 或这里留了中文已经删掉的 key,typecheck 都会红。
 *
 * @module dsh-invest-provider-eastmoney/client/i18nEn
 */

import type { DictKey } from './i18nZh.ts';

export const DICT_EN = {
  'state.loading': 'Loading…',
  'state.empty': 'No data yet',
  'state.error': 'Failed to load',
  'state.retry': 'Retry',
  'state.stale': 'Quotes may be stale',

  'stock.rank': 'Rank',
  'stock.name': 'Name',
  'stock.code': 'Code',
  'stock.price': 'Price',
  'stock.change': 'Change',
  'stock.turnover': 'Turnover',

  'sector.name': 'Sector',
  'sector.change': 'Change',
  'sector.inflow': 'Net inflow',
  'sector.leader': 'Leader',

  'limitUp.count': 'Limit-ups',
  'limitUp.countValue': '{count}',
  'limitUp.name': 'Name',
  'limitUp.price': 'Price',
  'limitUp.change': 'Change',
  'limitUp.streak': 'Streak',
  'limitUp.streakValue': '{count} boards',
  'limitUp.time': 'First seal',
  'limitUp.reason': 'Reason',

  'flow.mainNet': 'Main net inflow',
  'flow.mainPct': 'Main net %',

  'detail.stocks': 'All hot stocks',
  'detail.sectors': 'All hot sectors',
  'detail.limitUp': 'All limit-ups',
  'detail.capitalFlow': 'All main-fund inflows',
} satisfies Record<DictKey, string>;
