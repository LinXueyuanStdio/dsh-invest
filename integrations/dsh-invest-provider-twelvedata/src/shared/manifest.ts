/** Twelve Data 的两个 venue：美股与外汇。 */

import { US_MARKET_HOLIDAYS } from 'dsh-invest-market-calendars';
import { withDailyLake } from 'dsh-invest-history-lake';
import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { VenueManifest } from 'dsh-invest';
import type { TwelveAuth } from '../host/auth.ts';
import type { TokenGate } from '../host/gate.ts';
import { twelveCatalogFacet } from '../host/catalog.ts';
import { twelveFxCatalogFacet } from '../host/fx-catalog.ts';
import { twelveAccepts, twelveSymbolOf } from '../host/symbol.ts';
import { twelveHistoryFacet } from '../host/venue.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';
import {
  FX_DESCRIPTION,
  FX_LABEL,
  FX_VENUE_ID,
  twelveFxAccepts,
  twelveFxTickerOf,
  twelveFxSymbolOf,
} from './fx.ts';

export function twelveManifests(options: {
  readonly auth: TwelveAuth;
  readonly gate: TokenGate;
}): VenueManifest[] {
  return [withDailyLake({
    id: SOURCE_ID,
    display: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'equity',
    marketType: 'stock',
    requiresApiKey: true,
    defaultInstrument: { ticker: 'AAPL', market: 'stock', region: 'us' },
    markets: [{
      family: 'stock',
      display: { zh: '美股', en: 'US equities' },
      symbols: { matches: twelveAccepts },
      clock: {
        timezone: 'America/New_York',
        sessions: [{ open: '09:30', close: '16:00' }],
        holidays: US_MARKET_HOLIDAYS,
      },
    }],
    facets: {
      catalog: twelveCatalogFacet({ auth: options.auth }),
      history: twelveHistoryFacet(options),
      execution: cashPaperExecution(SOURCE_ID, { market: 'stock', currency: 'USD', tickerOf: twelveSymbolOf }),
    },
  }, { weightPerMinute: 8 }), withDailyLake({
    id: FX_VENUE_ID,
    display: FX_LABEL,
    description: FX_DESCRIPTION,
    assetClass: 'fx',
    marketType: 'fx',
    requiresApiKey: true,
    order: 18,
    defaultInstrument: { ticker: 'EURUSD', market: 'fx', region: 'fx' },
    markets: [{
      family: 'fx',
      display: { zh: '外汇', en: 'Foreign exchange' },
      symbols: { matches: twelveFxAccepts },
      clock: {
        timezone: 'UTC',
        sessions: [{ open: '00:00', close: '24:00' }],
      },
    }],
    facets: {
      execution: cashPaperExecution(FX_VENUE_ID, {
        market: 'fx', currency: 'USD',
        tickerOf(raw) {
          const pair = twelveFxTickerOf(raw);
          return pair?.endsWith('USD') && pair !== 'USDUSD' ? pair : undefined;
        },
      }),
      catalog: twelveFxCatalogFacet({ auth: options.auth }),
      history: twelveHistoryFacet({
        ...options,
        symbolOf: twelveFxSymbolOf,
        label: FX_VENUE_ID,
        markets: ['fx'],
        planes: { fx: 'fx:twelvedata' },
      }),
    },
  }, { weightPerMinute: 8 })];
}
