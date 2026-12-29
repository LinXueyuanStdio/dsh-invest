/** Alpaca 的 venue：美股 history。 */

import { US_MARKET_HOLIDAYS } from 'dsh-invest-market-calendars';
import { withDailyLake } from 'dsh-invest-history-lake';
import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { ExecutionFacet, VenueManifest } from 'dsh-invest';
import type { AlpacaAuth } from '../host/auth.ts';
import { alpacaCatalogFacet } from '../host/catalog.ts';
import { alpacaAccepts, alpacaSymbolOf } from '../host/symbol.ts';
import { alpacaHistoryFacet } from '../host/venue.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

export function alpacaManifests(options: {
  readonly auth: AlpacaAuth;
  /** 传入合并后的 paper/testnet/live 执行切面；不传时与历史行为一样只注册本地 paper。 */
  readonly execution?: ExecutionFacet;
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
      symbols: { matches: alpacaAccepts },
      clock: {
        timezone: 'America/New_York',
        sessions: [{ open: '09:30', close: '16:00' }],
        holidays: US_MARKET_HOLIDAYS,
      },
    }],
    facets: {
      catalog: alpacaCatalogFacet({ auth: options.auth }),
      history: alpacaHistoryFacet(options),
      execution: options.execution
        ?? cashPaperExecution(SOURCE_ID, { market: 'stock', currency: 'USD', tickerOf: alpacaSymbolOf }),
    },
  }, { weightPerMinute: 20 })];
}
