/**
 * 深交所的 manifest：一个身份 + 两个切面。
 *
 * 身份（`szse` / 深市 ETF）只在这里出现一次；核心把 catalog / history 反投影成
 * 旧的 `Venue`，老的 `/data/*`、图表与设置页一行不改。
 *
 * @module dsh-invest-provider-szse/shared/manifest
 */

import type { VenueManifest } from 'dsh-invest';
import { szseCatalogFacet, szseHistoryFacet, szseMarkets } from '../host/facets.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

/**
 * 深交所的注册项。
 * @returns 单元素数组（一个 venue 一份 manifest）。
 */
export function szseManifests(): readonly VenueManifest[] {
  return [{
    id: SOURCE_ID,
    display: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'etf',
    marketType: 'stock',
    // 与东财、上交所等 ETF 源同一族；数字只决定设置页的排列顺序。
    order: 22,
    markets: szseMarkets(),
    facets: { catalog: szseCatalogFacet(), history: szseHistoryFacet() },
  }];
}
