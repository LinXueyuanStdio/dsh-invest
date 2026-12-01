/** Finnhub 的 venue：美股目录 / K 线 / 报价 / 详情。 */

import type { VenueManifest } from 'dsh-invest';
import type { FinnhubAuthOptions } from '../host/auth.ts';
import { finnhubCatalogFacet } from '../host/catalog.ts';
import { finnhubDetailFacet } from '../host/detail.ts';
import type { TokenGate } from '../host/gate.ts';
import { finnhubHistoryFacet } from '../host/history.ts';
import { finnhubQuoteFacet } from '../host/quote.ts';
import { finnhubAccepts } from '../host/symbol.ts';
import { US_MARKET_HOLIDAYS } from './calendar.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

/** 造 manifest 的入参。 */
export interface FinnhubManifestOptions {
  readonly auth: FinnhubAuthOptions;
  readonly gate?: TokenGate;
  /** 测试 origin。 */
  readonly base?: string;
  readonly now?: () => number;
}

/**
 * 一份美股 manifest。
 * @param options - 认证面、令牌闸、origin 与时钟。
 * @returns venue 列表（只有一个）。
 */
export function finnhubManifests(options: FinnhubManifestOptions): VenueManifest[] {
  return [{
    id: SOURCE_ID,
    display: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'equity',
    marketType: 'stock',
    requiresApiKey: true,
    markets: [{
      family: 'stock',
      display: { zh: '美股', en: 'US equities' },
      symbols: { matches: finnhubAccepts },
      clock: {
        timezone: 'America/New_York',
        sessions: [{ open: '09:30', close: '16:00' }],
        holidays: US_MARKET_HOLIDAYS,
      },
    }],
    facets: {
      catalog: finnhubCatalogFacet(options),
      history: finnhubHistoryFacet(options),
      quote: finnhubQuoteFacet(options),
      detail: finnhubDetailFacet(options),
    },
  }];
}
