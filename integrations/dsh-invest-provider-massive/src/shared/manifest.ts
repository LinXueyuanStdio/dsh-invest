/** Massive 的六类市场。 */

import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { VenueManifest } from 'dsh-invest';
import type { MassiveFeed } from '../config.ts';
import { cryptoLake } from '../host/lake.ts';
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

/** NYSE 假期（2024–2026；与 fmp / polygon 同一份表）。 */
export const US_MARKET_HOLIDAYS = [
  '2024-01-01', '2024-01-15', '2024-02-19', '2024-03-29', '2024-05-27',
  '2024-06-19', '2024-07-04', '2024-09-02', '2024-11-28', '2024-12-25',
  '2025-01-01', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26',
  '2025-06-19', '2025-07-04', '2025-09-01', '2025-11-27', '2025-12-25',
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
];

const US_STOCK_CLOCK = {
  timezone: 'America/New_York',
  sessions: [{ open: '09:30', close: '16:00' }],
  holidays: US_MARKET_HOLIDAYS,
} as const;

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
  const data = (kind: MassiveInstrumentKind) => ({
    history: massiveHistoryFacet({ ...source, kind }),
    quote: massiveQuoteFacet(source, kind),
    ...(stream === 'off' ? {} : { stream: massiveStreamFacet(auth, kind, stream) }),
    ...(kind === 'stock' || kind === 'fx' || kind === 'crypto' ? { snapshot: massiveSnapshotFacet(source, kind) } : {}),
  });
  const cryptoCatalog = massiveCatalogFacet({
    ...source, bucket: 'currencies', market: 'crypto', rowType: 'crypto', accept: massiveCryptoAccepts,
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
        catalog: massiveCatalogFacet({
          ...source,
          bucket: 'stocks',
          market: 'stocks',
          rowType: 'stock',
          accept: massiveStockAccepts,
        }),
        ...data('stock'),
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
        catalog: massiveCatalogFacet({
          ...source,
          bucket: 'indices',
          market: 'indices',
          rowType: 'index',
          accept: massiveIndexAccepts,
        }),
        ...data('index'),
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
        catalog: massiveCatalogFacet({
          ...source,
          bucket: 'currencies',
          market: 'fx',
          rowType: 'fx',
          accept: massiveFxAccepts,
        }),
        ...data('fx'),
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
        catalog: cryptoCatalog,
        lake: cryptoLake(source, cryptoCatalog, options.paid === true),
        ...data('crypto'),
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
        catalog: massiveFuturesCatalogFacet({
          ...source,
          accept: massiveFuturesAccepts,
        }),
        ...data('futures'),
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
        ...data('option'),
        ...(underlyings.length ? { catalog: massiveOptionsCatalogFacet(source, underlyings) } : {}),
      },
    },
  ];
}
