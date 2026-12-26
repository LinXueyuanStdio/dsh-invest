/** Massive 的五个 venue：美股、指数、外汇、加密与期货。 */

import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { VenueManifest } from 'dsh-invest';
import type { MassiveAuthOptions } from '../host/auth.ts';
import { massiveCatalogFacet, massiveFuturesCatalogFacet } from '../host/catalog.ts';
import { massiveDetailFacet } from '../host/detail.ts';
import type { TokenGate } from '../host/gate.ts';
import { massiveHistoryFacet } from '../host/history.ts';
import { massiveQuoteFacet } from '../host/quote.ts';
import {
  massiveCryptoAccepts,
  massiveCryptoAccepts as massiveCryptoAcceptsOf,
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
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  /** 测试 origin。 */
  readonly base?: string;
  readonly now?: () => number;
}

/**
 * 五个 venue 的 manifest。
 * @param options - 认证面、令牌闸、origin 与时钟。
 * @returns 美股、指数、外汇、加密、期货。
 */
export function massiveManifests(options: MassiveManifestOptions): VenueManifest[] {
  const gate = options.gate === undefined ? {} : { gate: options.gate };
  const base = options.base === undefined ? {} : { base: options.base };
  const now = options.now === undefined ? {} : { now: options.now };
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
          auth: options.auth,
          ...gate,
          ...base,
          bucket: 'stocks',
          market: 'stocks',
          rowType: 'stock',
          accept: massiveStockAccepts,
        }),
        history: massiveHistoryFacet({ auth: options.auth, ...gate, ...base, ...now, kind: 'stock' }),
        quote: massiveQuoteFacet({ auth: options.auth, ...gate, ...base, ...now }),
        detail: massiveDetailFacet({ auth: options.auth, ...gate, ...base, ...now }),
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
          auth: options.auth,
          ...gate,
          ...base,
          bucket: 'indices',
          market: 'indices',
          rowType: 'index',
          accept: massiveIndexAccepts,
        }),
        history: massiveHistoryFacet({ auth: options.auth, ...gate, ...base, ...now, kind: 'index' }),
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
          auth: options.auth,
          ...gate,
          ...base,
          bucket: 'currencies',
          market: 'fx',
          rowType: 'fx',
          accept: massiveFxAccepts,
        }),
        history: massiveHistoryFacet({ auth: options.auth, ...gate, ...base, ...now, kind: 'fx' }),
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
        symbols: { matches: massiveCryptoAcceptsOf },
      }],
      facets: {
        catalog: massiveCatalogFacet({
          auth: options.auth,
          ...gate,
          ...base,
          bucket: 'currencies',
          market: 'crypto',
          rowType: 'crypto',
          accept: massiveCryptoAccepts,
        }),
        history: massiveHistoryFacet({ auth: options.auth, ...gate, ...base, ...now, kind: 'crypto' }),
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
          auth: options.auth,
          ...gate,
          ...base,
          accept: massiveFuturesAccepts,
        }),
        history: massiveHistoryFacet({ auth: options.auth, ...gate, ...base, ...now, kind: 'futures' }),
      },
    },
  ];
}
