/**
 * 上交所的 manifest：一个身份 + 两个切面。
 *
 * 身份（`sse` / 沪市 ETF）只在这里出现一次；`catalog` 与 `history` 是同一份
 * 注册的切面，由核心反投影成旧的 `Venue`。这里不碰注册表、不碰 effect ——
 * 那是 `src/index.ts` 的事。
 *
 * @module dsh-invest-provider-sse/shared/manifest
 */

import type { VenueManifest } from 'dsh-invest';
import { sseCatalogFacet, sseHistoryFacet, sseMarkets } from '../host/facets.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

/**
 * 上交所的注册项。
 * @returns 单元素数组（一个 venue 一份 manifest）。
 */
export function sseManifests(): readonly VenueManifest[] {
  return [{
    id: SOURCE_ID,
    display: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'etf',
    marketType: 'stock',
    // 东财 20、腾讯 10：沪市 ETF 排在它们之后，设置页不抢前面两行。
    order: 30,
    markets: sseMarkets(),
    facets: { catalog: sseCatalogFacet(), history: sseHistoryFacet() },
  }];
}
