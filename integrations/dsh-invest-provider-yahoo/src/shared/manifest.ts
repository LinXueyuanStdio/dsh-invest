/**
 * Yahoo 的股票、指数、外汇与加密货币入口。
 *
 * 各市场共用 Chart 历史行情与 Spark 批量报价，搜索目录来自本地种子。
 * 同一个 family 在一个 manifest 里出现两次会被 `marketKey` 去重拒掉，因此每个市场独立注册。
 *
 * @module dsh-invest-provider-yahoo/shared/manifest
 */

import { withDailyLake } from 'dsh-invest-history-lake';
import { ashareExchangeOf, cashPaperExecution } from 'dsh-invest-executor-paper';
import type { VenueManifest } from 'dsh-invest';
import { HKEX_HOLIDAYS, JPX_HOLIDAYS, KRX_HOLIDAYS, NSE_HOLIDAYS, TWSE_HOLIDAYS, US_MARKET_HOLIDAYS } from 'dsh-invest-market-calendars';
import { CN_MARKET_HOLIDAYS, EURONEXT_HOLIDAYS, LSE_HOLIDAYS, XETRA_HOLIDAYS } from './calendar.ts';
import {
  SOURCE_DESCRIPTION,
  type YahooMarket,
} from './descriptor.ts';
import {
  euroCatalogFacet,
  yahooCatalogFacet,
  yahooIndexCatalogFacet,
  yahooWorldIndexCatalogFacet,
} from '../host/static-catalog.ts';
import { chartHistory, yahooHistoryFacet } from '../host/venue.ts';
import { yahooQuotes } from '../host/quotes.ts';
import { additionalMarkets } from '../host/markets.ts';
import {
  yahooAccepts,
  yahooSymbolOf,
  yahooIndexAccepts,
  yahooIndexSymbolOf,
  yahooWorldIndexAccepts,
  yahooWorldIndexSymbolOf,
} from '../host/symbol.ts';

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
    holidays: HKEX_HOLIDAYS,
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
  jp: {
    id: 'yahoo.jp',
    holidays: JPX_HOLIDAYS,
    label: { zh: 'Yahoo 日股', en: 'Yahoo Japan' },
    display: { zh: '日股', en: 'Japan equities' },
    timezone: 'Asia/Tokyo',
    sessions: [{ open: '09:00', close: '11:30' }, { open: '12:30', close: '15:30' }],
  },
  kr: {
    id: 'yahoo.kr',
    holidays: KRX_HOLIDAYS,
    label: { zh: 'Yahoo 韩股', en: 'Yahoo Korea' },
    display: { zh: '韩股', en: 'Korea equities' },
    timezone: 'Asia/Seoul',
    sessions: [{ open: '09:00', close: '15:30' }],
  },
  tw: {
    id: 'yahoo.tw',
    holidays: TWSE_HOLIDAYS,
    label: { zh: 'Yahoo 台股', en: 'Yahoo Taiwan' },
    display: { zh: '台股', en: 'Taiwan equities' },
    timezone: 'Asia/Taipei',
    sessions: [{ open: '09:00', close: '13:30' }],
  },
  in: {
    id: 'yahoo.in',
    holidays: NSE_HOLIDAYS,
    label: { zh: 'Yahoo 印度股', en: 'Yahoo India' },
    display: { zh: '印度股', en: 'India equities' },
    timezone: 'Asia/Kolkata',
    sessions: [{ open: '09:15', close: '15:30' }],
  },
};

const DEFAULTS: Readonly<Record<YahooMarket, { readonly ticker: string; readonly region: string }>> = {
  us: { ticker: 'AAPL', region: 'us' },
  hk: { ticker: '0700.HK', region: 'hk' },
  cn: { ticker: '600519.SS', region: 'cn' },
  jp: { ticker: '7203.T', region: 'jp' },
  kr: { ticker: '005930.KS', region: 'kr' },
  tw: { ticker: '2330.TW', region: 'tw' },
  in: { ticker: 'RELIANCE.NS', region: 'in' },
};

/** 同一交易所的股票、指数共用休市日。 */
const WORLD_INDEX_CLOCKS = {
  '.JP': { timezone: VENUES.jp.timezone, sessions: VENUES.jp.sessions, holidays: JPX_HOLIDAYS },
  '.HK': { timezone: VENUES.hk.timezone, sessions: VENUES.hk.sessions, holidays: HKEX_HOLIDAYS },
  '.UK': { timezone: 'Europe/London', sessions: [{ open: '08:00', close: '16:30' }], holidays: LSE_HOLIDAYS },
  '.DE': { timezone: 'Europe/Berlin', sessions: [{ open: '09:00', close: '17:30' }], holidays: XETRA_HOLIDAYS },
  '.FR': { timezone: 'Europe/Paris', sessions: [{ open: '09:00', close: '17:30' }], holidays: EURONEXT_HOLIDAYS },
  '.US': { timezone: VENUES.us.timezone, sessions: VENUES.us.sessions, holidays: US_MARKET_HOLIDAYS },
};

/**
 * 股票 venue 的 manifest。
 * @returns 股票、指数、外汇和加密货币的行情入口。
 */
export function yahooManifests(): VenueManifest[] {
  const stocks: VenueManifest[] = (Object.keys(VENUES) as YahooMarket[]).map((market) => {
    const venue = VENUES[market];
    return {
      id: venue.id,
      display: venue.label,
      description: SOURCE_DESCRIPTION,
      assetClass: 'equity',
      marketType: 'stock',
      defaultInstrument: { ...DEFAULTS[market], market: 'stock' },
      markets: [{
        family: 'stock',
        display: venue.display,
        symbols: { matches: yahooAccepts(market) },
        clock: {
          timezone: venue.timezone,
          ...(market === 'us' ? { extended: [{ open: '04:00', close: '09:30' }, { open: '16:00', close: '20:00' }] } : {}),
          sessions: [...venue.sessions],
          ...(venue.holidays === undefined ? {} : { holidays: [...venue.holidays] }),
        },
      }],
      facets: {
        catalog: yahooCatalogFacet(market),
        history: yahooHistoryFacet(market),
        ...yahooQuotes((raw) => yahooSymbolOf(market, raw)),
        execution: cashPaperExecution(venue.id, {
          market: 'stock',
          currency: { us: 'USD', cn: 'CNY', hk: 'HKD', jp: 'JPY', kr: 'KRW', tw: 'TWD', in: 'INR' }[market],
          lotSize: market === 'jp' ? 100 : market === 'tw' ? 1_000 : undefined,
          tickerOf(raw) {
            const ticker = yahooSymbolOf(market, raw);
            if (market === 'cn' && ticker) {
              const exchange = ticker.endsWith('.SS') ? 'SH' : 'SZ';
              if (ashareExchangeOf(ticker.slice(0, 6)) !== exchange) return undefined;
            }
            return ticker;
          },
        }),
      },
    };
  });
  const us = VENUES.us;
  const index: VenueManifest = {
    id: 'yahoo.index',
    display: { zh: 'Yahoo 美股指数', en: 'Yahoo US indices' },
    description: { zh: '美股指数分钟至月线（Yahoo 图表接口，免 Key）', en: 'US index intraday to monthly candles from the Yahoo chart endpoint' },
    assetClass: 'index',
    marketType: 'stock',
    order: 36,
    defaultInstrument: { ticker: '^GSPC', market: 'stock', region: 'us' },
    markets: [{
      family: 'stock',
      display: { zh: '美股指数', en: 'US indices' },
      symbols: { matches: (ticker: string) => yahooIndexAccepts(ticker) },
      clock: {
        timezone: us.timezone,
        sessions: [...us.sessions],
        ...(us.holidays === undefined ? {} : { holidays: [...us.holidays] }),
      },
    }],
    facets: {
      catalog: yahooIndexCatalogFacet(),
      ...yahooQuotes(yahooIndexSymbolOf),
      history: chartHistory('index', yahooIndexSymbolOf, {
        planes: { stock: 'index:us' },
      }),
    },
  };
  const indexWorld: VenueManifest = {
    id: 'yahoo.index.world',
    display: { zh: 'Yahoo 全球指数', en: 'Yahoo world indices' },
    description: {
      zh: '全球主要指数的分钟至月线（Yahoo 图表接口，免 Key）',
      en: 'Global index intraday to monthly candles from the Yahoo chart endpoint',
    },
    assetClass: 'index',
    marketType: 'stock',
    order: 37,
    defaultInstrument: { ticker: 'N225.JP', market: 'stock', region: 'global' },
    markets: [{
      family: 'stock',
      display: { zh: '全球指数', en: 'World indices' },
      symbols: { matches: (ticker: string) => yahooWorldIndexAccepts(ticker) },
      clocks: WORLD_INDEX_CLOCKS,
    }],
    facets: {
      catalog: yahooWorldIndexCatalogFacet(),
      ...yahooQuotes(yahooWorldIndexSymbolOf),
      history: chartHistory('index.world', yahooWorldIndexSymbolOf, {
        planes: { stock: 'index:world' },
      }),
    },
  };
  const europeanSymbol = (raw: string) => /^[A-Z0-9-]{1,12}\.(AS|DE|PA|MI|MC|BR)$/u.test(raw) ? raw : undefined;
  const europe: VenueManifest = {
    id: 'yahoo.eu',
    display: { zh: 'Yahoo 欧元区股票', en: 'Yahoo euro area equities' },
    description: { zh: '欧元区代表股目录及分钟至月线', en: 'Selected euro area stocks, intraday to monthly candles' },
    assetClass: 'equity',
    marketType: 'stock',
    defaultInstrument: { ticker: 'ASML.AS', market: 'stock', region: 'eu' },
    markets: [{
      family: 'stock',
      display: { zh: '欧元区股票', en: 'Euro area equities' },
      symbols: { matches: (raw: string) => europeanSymbol(raw) !== undefined },
      clock: WORLD_INDEX_CLOCKS['.FR'],
      clocks: { '.DE': WORLD_INDEX_CLOCKS['.DE'] },
    }],
    facets: {
      catalog: euroCatalogFacet(),
      ...yahooQuotes(europeanSymbol),
      history: chartHistory('eu', europeanSymbol, { planes: { stock: 'stock:eu' } }),
    },
  };
  return [...stocks.map((venue) => withDailyLake(venue, { weightPerMinute: 20 })), index, indexWorld, europe, ...additionalMarkets()];
}
