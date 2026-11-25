/**
 * Yahoo 的三个 history-only venue（美股 / 港股 / A 股）。
 *
 * 只做 `history`：Yahoo 没有稳定的目录接口可用于本仓库的选择器，而分钟线是这里唯一的
 * 目的。三个 id 而不是一个 venue 的三个 market —— 同一个 family 在一个 manifest 里
 * 出现两次会被 `marketKey` 去重拒掉。
 *
 * @module dsh-invest-provider-yahoo/shared/manifest
 */

import type { VenueManifest } from 'dsh-invest';
import { CN_MARKET_HOLIDAYS, US_MARKET_HOLIDAYS } from './calendar.ts';
import {
  SOURCE_DESCRIPTION,
  type YahooMarket,
} from './descriptor.ts';
import { yahooHistoryFacet } from '../host/venue.ts';
import { yahooAccepts } from '../host/symbol.ts';

interface VenueSpec {
  readonly id: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly display: { readonly zh: string; readonly en: string };
  readonly timezone: string;
  readonly sessions: readonly { readonly open: string; readonly close: string }[];
  readonly holidays?: readonly string[];
}

const VENUES: Readonly<Record<YahooMarket, VenueSpec>> = {
  us: {
    id: 'yahoo.us',
    label: { zh: 'Yahoo 美股', en: 'Yahoo US' },
    display: { zh: '美股', en: 'US equities' },
    timezone: 'America/New_York',
    sessions: [{ open: '09:30', close: '16:00' }],
    holidays: US_MARKET_HOLIDAYS,
  },
  hk: {
    id: 'yahoo.hk',
    label: { zh: 'Yahoo 港股', en: 'Yahoo HK' },
    display: { zh: '港股', en: 'Hong Kong stocks' },
    timezone: 'Asia/Hong_Kong',
    sessions: [{ open: '09:30', close: '12:00' }, { open: '13:00', close: '16:00' }],
  },
  cn: {
    id: 'yahoo.cn',
    label: { zh: 'Yahoo A 股', en: 'Yahoo A-shares' },
    display: { zh: 'A 股', en: 'China A-shares' },
    timezone: 'Asia/Shanghai',
    sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }],
    holidays: CN_MARKET_HOLIDAYS,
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
      display: venue.label,
      description: SOURCE_DESCRIPTION,
      assetClass: 'equity',
      marketType: 'stock',
      markets: [{
        family: 'stock',
        display: venue.display,
        symbols: { matches: yahooAccepts(market) },
        clock: {
          timezone: venue.timezone,
          sessions: [...venue.sessions],
          ...(venue.holidays === undefined ? {} : { holidays: [...venue.holidays] }),
        },
      }],
      facets: { history: yahooHistoryFacet(market) },
    };
  });
}
