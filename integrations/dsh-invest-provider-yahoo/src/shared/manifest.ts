/**
 * Yahoo 的三个 history-only venue（美股 / 港股 / A 股）。
 *
 * 只做 `history`：Yahoo 没有稳定的目录接口可用于本仓库的选择器，而分钟线是这里唯一的
 * 目的。三个 id 而不是一个 venue 的三个 market —— 同一个 family 在一个 manifest 里
 * 出现两次会被 `marketKey` 去重拒掉。
 *
 * @module dsh-invest-provider-yahoo/shared/manifest
 */

import type { HistoryFacet, HistoryQuery, VenueManifest } from 'dsh-invest';
import {
  PAGE_SIZE,
  SOURCE_DESCRIPTION,
  SOURCE_LABEL,
  TIMEFRAMES,
  type YahooMarket,
} from './descriptor.ts';

const historyOf = (): HistoryFacet => ({
  caps: {
    timeframes: [...TIMEFRAMES],
    pageSize: PAGE_SIZE,
    // Yahoo 的 adjclose 只是一条额外的收盘价序列，OHLC 不复权；声明 qfq 会是一句谎。
    adjust: ['none'],
  },
  async fetch(_q: HistoryQuery) {
    return { bars: [] };
  },
  classifyError() {
    return undefined;
  },
});

const VENUES: Readonly<Record<YahooMarket, { id: string; display: { zh: string; en: string }; matches: RegExp; timezone: string; sessions: readonly { open: string; close: string }[] }>> = {
  us: {
    id: 'yahoo.us',
    display: { zh: '美股', en: 'US equities' },
    matches: /^[A-Z][A-Z0-9.-]{0,9}$/,
    timezone: 'America/New_York',
    sessions: [{ open: '09:30', close: '16:00' }],
  },
  hk: {
    id: 'yahoo.hk',
    display: { zh: '港股', en: 'Hong Kong stocks' },
    matches: /^\d{4}\.HK$/,
    timezone: 'Asia/Hong_Kong',
    sessions: [{ open: '09:30', close: '12:00' }, { open: '13:00', close: '16:00' }],
  },
  cn: {
    id: 'yahoo.cn',
    display: { zh: 'A 股', en: 'China A-shares' },
    matches: /^\d{6}\.(SS|SZ)$/,
    timezone: 'Asia/Shanghai',
    sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }],
  },
};

/**
 * 三个 venue 的 manifest。
 * @returns 美股 / 港股 / A 股各一份。
 */
export function yahooManifests(): VenueManifest[] {
  return (Object.keys(VENUES) as YahooMarket[]).map((market) => {
    const venue = VENUES[market];
    return {
      id: venue.id,
      display: SOURCE_LABEL,
      description: SOURCE_DESCRIPTION,
      assetClass: 'equity',
      marketType: 'stock',
      markets: [{
        family: 'stock',
        display: venue.display,
        symbols: { matches: (symbol: string) => venue.matches.test(symbol) },
        clock: { timezone: venue.timezone, sessions: [...venue.sessions] },
      }],
      facets: { history: historyOf() },
    };
  });
}
