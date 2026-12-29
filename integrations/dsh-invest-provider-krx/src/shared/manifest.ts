/**
 * `krx` venue 的 manifest。
 *
 * 一个身份、一个市场(`stock`)、目录(KIND 상장법인목록,免 Key)与
 * 日线(公共数据门户「주식시세정보」,需要 `DATA_GO_KR_KEY`)，附日线模拟盘。
 *
 * @module dsh-invest-provider-krx/shared/manifest
 */

import { KRX_HOLIDAYS } from 'dsh-invest-market-calendars';
import { withDailyLake } from 'dsh-invest-history-lake';
import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { CredentialSeam, VenueManifest } from 'dsh-invest';
import { PLUGIN_NAME, VENUE_ID, krxAccepts, krxCodeOf } from './descriptor.ts';
import { krxCatalogFacet } from '../host/catalog.ts';
import { krxHistoryFacet } from '../host/history.ts';

/**
 * KRX 的 manifest。
 * @returns 单元素数组。
 */
export interface KrxManifestOptions {
  /** 宿主的凭据缝；日线 Key 从它读（写进官方凭据域的 Key 才能在数据面生效）。 */
  readonly credentials?: () => CredentialSeam | undefined;
}

export function krxManifests(options: KrxManifestOptions = {}): VenueManifest[] {
  return [withDailyLake({
    id: VENUE_ID,
    plugin: PLUGIN_NAME,
    display: { zh: '韩国交易所', en: 'Korea Exchange' },
    description: {
      zh: '韩国交易所上市名录(유가/코스닥/코넥스,免 Key)与日线(公共数据门户「주식시세정보」,需 DATA_GO_KR_KEY)',
      en: 'Korea Exchange listed companies (KOSPI/KOSDAQ/KONEX, no key) and daily candles from the public data portal (DATA_GO_KR_KEY required)',
    },
    assetClass: 'equity',
    marketType: 'stock',
    order: 27,
    requiresApiKey: true,
    defaultInstrument: { ticker: '005930', market: 'stock', region: 'kr' },
    markets: [{
      family: 'stock',
      display: { zh: '韩股', en: 'Korea stocks' },
      symbols: { matches: krxAccepts },
      clock: {
        holidays: KRX_HOLIDAYS,
        timezone: 'Asia/Seoul',
        sessions: [{ open: '09:00', close: '15:30' }],
      },
    }],
    facets: {
      catalog: krxCatalogFacet(),
      history: krxHistoryFacet({
        ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
      }),
      execution: cashPaperExecution(VENUE_ID, {
        market: 'stock', currency: 'KRW', tickerOf: krxCodeOf, daily: true,
      }),
    },
  }, { weightPerMinute: 20, emptyIsVerified: true })];
}
