/** Massive 的六类市场。 */

import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { CatalogFacet, VenueManifest } from 'dsh-invest';
import type { MassiveFeed } from '../config.ts';
import { US_STOCK_CLOCK } from './calendar.ts';
import { massiveLake } from '../host/lake.ts';
import { massiveStreamFacet } from '../host/stream.ts';
import type { MassiveAuthOptions } from '../host/auth.ts';
import { massiveCatalogFacet, massiveFuturesCatalogFacet, massiveOptionsCatalogFacet } from '../host/catalog.ts';
import { massiveDetailFacet } from '../host/detail.ts';
import type { TokenGate } from '../host/gate.ts';
import { massiveHistoryFacet } from '../host/history.ts';
import { massiveQuoteFacet, massiveSnapshotFacet } from '../host/quote.ts';
import {
  massiveCryptoAccepts,
  massiveOptionSymbolOf,
  type MassiveInstrumentKind,
  massiveFuturesAccepts,
  massiveFxAccepts,
  massiveIndexAccepts,
  massiveStockAccepts,
  massiveStockSymbolOf,
} from '../host/symbols.ts';
import {
  CRYPTO_DESCRIPTION,
  CRYPTO_LABEL,
  CRYPTO_VENUE,
  FUTURES_DESCRIPTION,
  FUTURES_LABEL,
  FUTURES_VENUE,
  FX_DESCRIPTION,
  FX_LABEL,
  FX_VENUE,
  INDEX_DESCRIPTION,
  INDEX_LABEL,
  INDEX_VENUE,
  OPTIONS_VENUE,
  SOURCE_DESCRIPTION,
  SOURCE_ID,
  SOURCE_LABEL,
} from './descriptor.ts';

export { US_MARKET_HOLIDAYS } from './calendar.ts';

/** 造 manifest 的入参。 */
export interface MassiveManifestOptions {
  readonly stream?: MassiveFeed;
  readonly paid?: boolean;
  readonly optionUnderlyings?: readonly string[];
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  /** 测试 origin。 */
  readonly base?: string;
  readonly now?: () => number;
}

export function massiveManifests(options: MassiveManifestOptions): VenueManifest[] {
  const { auth, gate, base, now, stream = 'off' } = options;
  const source = { auth, gate, base, now };
  const data = (kind: MassiveInstrumentKind, id: string, catalog?: CatalogFacet) => ({
    ...(catalog ? { catalog } : {}),
    lake: massiveLake({ ...source, kind }, id, catalog, options.paid === true),
    history: massiveHistoryFacet({ ...source, kind }),
    quote: massiveQuoteFacet(source, kind),
    ...(stream === 'off' ? {} : { stream: massiveStreamFacet(auth, kind, stream) }),
    ...(kind === 'stock' || kind === 'fx' || kind === 'crypto' ? { snapshot: massiveSnapshotFacet(source, kind) } : {}),
  });
  const underlyings = [...new Set((options.optionUnderlyings ?? []).flatMap((value) => {
    const symbol = massiveStockSymbolOf(value);
    return symbol ? [symbol] : [];
  }))];
  return [
    {
      id: SOURCE_ID,
      display: SOURCE_LABEL,
      description: SOURCE_DESCRIPTION,
      assetClass: 'equity',
      marketType: 'stock',
      requiresApiKey: true,
      order: 16,
      defaultInstrument: { ticker: 'AAPL', market: 'stock', region: 'us' },
      markets: [{
        family: 'stock',
        display: { zh: '美股', en: 'US equities' },
        symbols: { matches: massiveStockAccepts },
        clock: US_STOCK_CLOCK,
      }],
      facets: {
        ...data('stock', SOURCE_ID, massiveCatalogFacet({
          ...source,
          bucket: 'stocks',
          market: 'stocks',
          rowType: 'stock',
          accept: massiveStockAccepts,
        })),
        detail: massiveDetailFacet(source),
        execution: cashPaperExecution(SOURCE_ID, {
          market: 'stock', currency: 'USD', tickerOf: massiveStockSymbolOf,
        }),
      },
    },
    {
      id: INDEX_VENUE,
      display: INDEX_LABEL,
      description: INDEX_DESCRIPTION,
      assetClass: 'index',
      marketType: 'stock',
      requiresApiKey: true,
      defaultInstrument: { ticker: 'I:NDX', market: 'stock', region: 'us' },
      markets: [{
        family: 'stock',
        display: { zh: '美股指数', en: 'US indices' },
        symbols: { matches: massiveIndexAccepts },
        clock: US_STOCK_CLOCK,
      }],
      facets: {
        ...data('index', INDEX_VENUE, massiveCatalogFacet({
          ...source,
          bucket: 'indices',
          market: 'indices',
          rowType: 'index',
          accept: massiveIndexAccepts,
        })),
      },
    },
    {
      id: FX_VENUE,
      display: FX_LABEL,
      description: FX_DESCRIPTION,
      assetClass: 'fx',
      marketType: 'fx',
      requiresApiKey: true,
      defaultInstrument: { ticker: 'C:EURUSD', market: 'fx', region: 'fx' },
      markets: [{
        family: 'fx',
        display: { zh: '外汇', en: 'Foreign exchange' },
        symbols: { matches: massiveFxAccepts },
        clock: { timezone: 'UTC', sessions: [{ open: '00:00', close: '24:00' }] },
      }],
      facets: {
        ...data('fx', FX_VENUE, massiveCatalogFacet({
          ...source,
          bucket: 'currencies',
          market: 'fx',
          rowType: 'fx',
          accept: massiveFxAccepts,
        })),
      },
    },
    {
      id: CRYPTO_VENUE,
      display: CRYPTO_LABEL,
      description: CRYPTO_DESCRIPTION,
      assetClass: 'crypto',
      marketType: 'spot',
      requiresApiKey: true,
      defaultInstrument: { ticker: 'X:BTCUSD', market: 'spot', region: 'crypto' },
      markets: [{
        family: 'spot',
        display: { zh: '加密货币', en: 'Crypto' },
        symbols: { matches: massiveCryptoAccepts },
      }],
      facets: {
        ...data('crypto', CRYPTO_VENUE, massiveCatalogFacet({
          ...source, bucket: 'currencies', market: 'crypto', rowType: 'crypto', accept: massiveCryptoAccepts,
        })),
      },
    },
    {
      id: FUTURES_VENUE,
      display: FUTURES_LABEL,
      description: FUTURES_DESCRIPTION,
      assetClass: 'future',
      marketType: 'future',
      requiresApiKey: true,
      defaultInstrument: { ticker: 'GCZ6', market: 'stock', region: 'us' },
      markets: [{
        family: 'stock',
        display: { zh: '美国期货', en: 'US futures' },
        symbols: { matches: massiveFuturesAccepts },
      }],
      facets: {
        ...data('futures', FUTURES_VENUE, massiveFuturesCatalogFacet({
          ...source,
          accept: massiveFuturesAccepts,
        })),
      },
    },
    {
      id: OPTIONS_VENUE,
      display: { zh: 'Massive 期权', en: 'Massive options' },
      description: {
        zh: '按 O: 合约代码查询美国期权行情，目录按配置的标的加载。',
        en: 'US option prices by O: contract ticker, with a directory for configured underlyings.',
      },
      assetClass: 'option',
      marketType: 'option',
      requiresApiKey: true,
      // 与期货一致，合约条款由源侧 ticker 区分，市场槽不固定到某一到期日或行权价。
      markets: [{
        family: 'stock',
        display: { zh: '美国期权', en: 'US options' },
        symbols: { matches: (ticker) => massiveOptionSymbolOf(ticker) !== undefined },
        clock: US_STOCK_CLOCK,
      }],
      facets: {
        ...data('option', OPTIONS_VENUE, underlyings.length ? massiveOptionsCatalogFacet(source, underlyings) : undefined),
      },
    },
  ];
}
