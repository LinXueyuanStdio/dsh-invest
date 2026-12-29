/** Tiingo 的两个 venue：美股与外汇。 */

import { US_MARKET_HOLIDAYS } from 'dsh-invest-market-calendars';
import { withDailyLake } from 'dsh-invest-history-lake';
import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { CredentialSeam, VenueManifest } from 'dsh-invest';
import type { TiingoAuth } from '../host/auth.ts';
import type { TokenGate } from '../host/gate.ts';
import { tiingoCatalogFacet } from '../host/catalog.ts';
import { tiingoFxCatalogFacet } from '../host/fx-catalog.ts';
import { tiingoFxHistoryFacet } from '../host/fx-history.ts';
import { tiingoAccepts, tiingoSymbolOf } from '../host/symbol.ts';
import { tiingoHistoryFacet } from '../host/venue.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';
import { FX_DESCRIPTION, FX_LABEL, FX_VENUE_ID, tiingoFxTickerOf, tiingoFxAccepts } from './fx.ts';

export function tiingoManifests(options: {
  readonly auth: TiingoAuth;
  readonly gate: TokenGate;
  readonly credentials?: () => CredentialSeam | undefined;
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
      symbols: { matches: tiingoAccepts },
      clock: {
        timezone: 'America/New_York',
        sessions: [{ open: '09:30', close: '16:00' }],
        holidays: US_MARKET_HOLIDAYS,
      },
    }],
    facets: {
      catalog: tiingoCatalogFacet(),
      history: tiingoHistoryFacet(options),
      execution: cashPaperExecution(SOURCE_ID, { market: 'stock', currency: 'USD', tickerOf: tiingoSymbolOf }),
    },
  }, { weightPerMinute: 20 }), withDailyLake({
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
      symbols: { matches: tiingoFxAccepts },
      clock: {
        timezone: 'UTC',
        sessions: [{ open: '00:00', close: '24:00' }],
      },
    }],
    facets: {
      execution: cashPaperExecution(FX_VENUE_ID, {
        market: 'fx', currency: 'USD',
        tickerOf(raw) {
          const pair = tiingoFxTickerOf(raw);
          return pair?.endsWith('USD') && pair !== 'USDUSD' ? pair : undefined;
        },
      }),
      catalog: tiingoFxCatalogFacet(options),
      history: tiingoFxHistoryFacet(options),
    },
  }, { weightPerMinute: 20 })];
}
