/**
 * 七张东财卡片的界面文案(英文)。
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
  'stock.summary.count': '{count} names',
  'stock.summary.up': '{count} up',
  'stock.summary.down': '{count} down',
  'stock.summary.turnover': 'Turnover {amount}',

  'sector.name': 'Sector',
  'sector.change': 'Change',
  'sector.inflow': 'Net inflow',
  'sector.summary.leader': 'Leading {name} {pct}',
  'sector.summary.inflow': 'Net in {amount}',
'sector.leader': 'Leader',

  'limitUp.count': 'Limit-ups',
  'limitUp.countValue': '{count}',
  'limitUp.name': 'Name',
  'limitUp.price': 'Price',
  'limitUp.change': 'Change',
  'limitUp.streak': 'Streak',
  'limitUp.firstBoard': 'First board',
  'limitUp.streakValue': '{count} boards',
  'limitUp.time': 'First seal',
  'limitUp.reason': 'Reason',

  'flow.summary.in': 'Net in {amount}',
  'flow.summary.out': 'Net out {amount}',
  'flow.mainNet': 'Main net inflow',
  'flow.mainPct': 'Main net %',
  'flow.more': 'View all',

  'calendar.date': 'Date',
  'calendar.time': 'Time',
  'calendar.event': 'Event',
  'calendar.importance': 'Importance',
  'calendar.country': 'Region',
  'calendar.previous': 'Previous',
  'calendar.forecast': 'Forecast',
  'calendar.actual': 'Actual',
  'calendar.high': 'High',
  'calendar.medium': 'Medium',
  'calendar.low': 'Low',
  'calendar.source': 'Source: Wallstreetcn',

  'ma.date': 'Date',
  'ma.name': 'Target',
  'ma.code': 'Stock code',
  'ma.listed': 'Listed co.',
  'ma.acquirer': 'Buyer',
  'ma.progress': 'Progress',
  'ma.amount': 'Amount',

  'dc.caption': 'Data entries',
  'dc.captionHint': 'Browse on Markets',
  'dc.announcements': 'Announcements',
  'dc.announcementsHint': 'New issues and company filings',
  'dc.research': 'Research',
  'dc.researchHint': 'Broker views and ratings',
  'dc.data': 'Data',
  'dc.dataHint': 'Macro and market data',
  'dc.news': 'News',
  'dc.newsHint': 'Headlines and 7×24 flashes',
  'dc.note': 'Opens the market page; announcements/research live in instrument details',

  'today.count': '{count} stories',
  'today.latest': 'Latest {time}',
  'today.open': 'Open story',

  'detail.today': 'Today’s stories',
  'detail.stocks': 'All hot stocks',
  'detail.sectors': 'All hot sectors',
  'detail.limitUp': 'All limit-ups',
  'detail.capitalFlow': 'All main-fund inflows',
  'detail.calendar': 'Upcoming financial calendar',
  'detail.ma': 'Recent M&A and restructuring',

  'intraday.title': 'Intraday',
  'intraday.aria': '{ticker} intraday',
  'intraday.price': 'Last',
  'intraday.average': 'Avg',
  'intraday.prevClose': 'Prev close',
  'intraday.change': 'Change',
  'intraday.empty': 'No intraday data for today yet.',
  'intraday.unavailable': 'Intraday unavailable',
  'intraday.timeout': 'Timed out waiting for the first intraday frame ({seconds}s).',
  'intraday.loading': 'Loading intraday…',
  'column.turnover': 'Turnover',
  'column.pe': 'PE',
} satisfies Record<DictKey, string>;
