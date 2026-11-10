/**
 * 腾讯的 manifest：一个身份 + 两个切面。
 *
 * 腾讯还有行情湖驱动与详情 provider 两个面；它们不在 M1 的 manifest 里，
 * 仍由 `registerAll` 动态注入（见 `src/index.ts`）。
 *
 * @module dsh-invest-provider-tencent-finance/shared/manifest
 */

import type { VenueManifest } from 'dsh-invest';
import { tencentCatalogFacet, tencentHistoryFacet, tencentMarkets } from '../host/facets.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

/**
 * 腾讯的注册项。
 * @returns 单元素数组（一个 venue 一份 manifest）。
 */
export function tencentManifests(): readonly VenueManifest[] {
  return [{
    id: SOURCE_ID,
    display: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'equity',
    marketType: 'stock',
    order: 10,
    markets: tencentMarkets(),
    facets: { catalog: tencentCatalogFacet(), history: tencentHistoryFacet() },
  }];
}
