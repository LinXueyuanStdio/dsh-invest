/**
 * 英文界面字典（与 `i18nZh` 的 key 集合由类型强制一致）。
 *
 * @module dsh-invest-market/client/i18nEn
 */

import type { DictKey } from './i18nZh.ts';

export const DICT_EN = {
  'nav.title': 'Market',
  'nav.description': 'Global assets, A-share indices, breadth, turnover, intraday charts, movers, sectors and news',

  'page.title': 'Market',
  'page.subtitle': 'Mainland A-shares and global markets',
  'page.refresh': 'Refresh',
  'page.updated': 'Updated {time}',
  'page.never': 'Waiting for data',

  'status.preopen': 'Pre-open',
  'status.auction': 'Auction',
  'status.trading': 'Trading',
  'status.break': 'Lunch break',
  'status.closed': 'Closed',

  'section.global': 'Global markets',
  'section.indices': 'A-share indices',
  'section.pulse': 'Market pulse',
  'section.trends': 'Index intraday',
  'section.movers': 'Stock movers',
  'section.hotspots': 'Sector hotspots',
  'section.news': 'Financial news',

  'global.sse': 'SSE Composite',
  'global.hangSeng': 'Hang Seng',
  'global.nasdaq': 'Nasdaq',
  'global.kospi': 'KOSPI',
  'global.nikkei': 'Nikkei 225',
  'global.brent': 'Brent crude',
  'global.newYorkGold': 'New York gold',

  'index.sse': 'SSE Composite',
  'index.szse': 'SZSE Component',
  'index.chinext': 'ChiNext',
  'index.star50': 'STAR Composite',

  'breadth.label': 'Shanghai + Shenzhen breadth',
  'breadth.rising': 'Up',
  'breadth.falling': 'Down',
  'breadth.flat': 'Flat',

  'turnover.label': 'Market turnover',
  'turnover.latestDay': 'Latest trading day {date}',
  'turnover.previousDay': 'Prior trading day',
  'turnover.change': 'vs. prior trading day',
  'turnover.caveat': 'Daily turnover; while the market is open the latest bar is partial, so the change understates',

  'movers.gainers': 'Gainers',
  'movers.losers': 'Losers',
  'movers.netInflow': 'Net inflow',
  'movers.netOutflow': 'Net outflow',

  'hotspots.industry': 'Industries',
  'hotspots.concept': 'Concepts',

  'news.headlines': 'Headlines',
  'news.flash': '7×24 wire',

  'state.loading': 'Loading',
  'state.empty': 'No data',
  'state.error': 'Failed to load',
  'state.retry': 'Retry',
  'state.stale': 'Data may be stale',
  'state.staleChip': 'Stale',
  'state.cached': 'Last seen',
  'state.cachedHint': 'Data from the last time this page was open ({time}); waiting for a new frame',
  'state.closed': 'Closed',
  'state.closedHint': 'Outside A-share trading hours; showing the last data received. Updates resume when trading opens.',
  'state.emptyHint': 'The data source returned nothing this time.',
  'state.emptyClosed': 'No new data while the market is closed; it resumes when trading opens.',
  'state.unavailable': 'Unavailable',

  'instrument.open': 'Open {name}',
  'detail.fundFlow': 'Fund flow',
  'fundFlow.latest': 'Latest',
  'fundFlow.date': 'Date',
  'fundFlow.main': 'Main net',
  'fundFlow.pct': 'Main %',
  'fundFlow.super': 'Super large',
  'fundFlow.large': 'Large',
  'fundFlow.emptyHint': 'No fund-flow data for this instrument.',
  'fundFlow.errorHint': 'Fund flow is temporarily unavailable.',
  'fundFlow.notStock': 'This instrument has no fund flow.',
  'detail.sectors': 'Sectors',
  'sectors.notStock': 'This instrument has no sectors.',
  'sectors.emptyHint': 'Eastmoney returned no sectors.',
  'sectors.errorHint': 'Sectors are temporarily unavailable.',
  'sectors.open': 'Open sector {name}',
  'detail.constituents': 'Constituents',
  'constituents.count': '{count} constituents',
  'constituents.open': 'Open {name}',
  'constituents.emptyHint': 'This index returned no constituent list this time.',
  'constituents.errorHint': 'The constituent list is temporarily unavailable.',
  'constituents.notIndex': 'This instrument is not a mainland index.',
  'constituents.official': 'official',
  'constituents.more': 'Show {count} more',
  'constituents.sh': 'SH',
  'constituents.sz': 'SZ',

  'error.rate-limited': 'Data source is rate-limited; try again shortly',
  'error.not-covered': 'This source does not cover it',
  'error.upstream-error': 'Data source temporarily unavailable',
  'error.timeout': 'No data received yet',
  'error.down': 'Connection lost; retrying',
  'error.bad-request': 'The request was rejected',
  'error.unknown': 'Could not load',

  'chart.aria': '{name} intraday',
  'emptyCard.title': 'No data on this page yet',
  'emptyCard.body': 'Quotes come from data-source plugins. CN/ETF, crypto and prediction markets work out of the box; US needs an FMP key, HK needs Longbridge credentials.',
  'emptyCard.closedTitle': 'Market is closed',
  'emptyCard.closedBody': 'Outside A-share trading hours, and there is no cached data to show. It updates automatically when trading opens.',
  'emptyCard.action': 'Let the guide check data sources',
} as const satisfies Record<DictKey, string>;
