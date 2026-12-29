/** Polygon 的 venue：只做美股 history。 */

import { US_MARKET_HOLIDAYS } from 'dsh-invest-market-calendars';
import { withDailyLake } from 'dsh-invest-history-lake';
import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { VenueManifest } from 'dsh-invest';
import type { PolygonAuth } from '../host/auth.ts';
import type { TokenGate } from '../host/gate.ts';
import { polygonCatalogFacet } from '../host/catalog.ts';
import { polygonHistoryFacet } from '../host/venue.ts';
import { polygonAccepts, polygonSymbolOf } from '../host/symbol.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

export function polygonManifests(options: {
  readonly auth: PolygonAuth;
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
      symbols: { matches: polygonAccepts },
      clock: {
        timezone: 'America/New_York',
        sessions: [{ open: '09:30', close: '16:00' }],
        holidays: US_MARKET_HOLIDAYS,
      },
    }],
    facets: {
      catalog: polygonCatalogFacet(options),
      history: polygonHistoryFacet(options),
      execution: cashPaperExecution(SOURCE_ID, { market: 'stock', currency: 'USD', tickerOf: polygonSymbolOf }),
    },
  }, { weightPerMinute: 5 })];
}
