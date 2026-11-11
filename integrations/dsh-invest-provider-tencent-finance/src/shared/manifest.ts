/**
 * 腾讯的 manifest：一个身份 + 两个切面。
 *
 * 腾讯还有行情湖驱动与详情 provider 两个面；它们不在 M1 的 manifest 里，
 * 仍由 `registerAll` 动态注入（见 `src/index.ts`）。
 *
 * @module dsh-invest-provider-tencent-finance/shared/manifest
 */

import type { LakeFacet, VenueManifest } from 'dsh-invest';
import { tencentCatalogFacet, tencentHistoryFacet, tencentMarkets } from '../host/facets.ts';
import { createTencentStockDriver, LAKE_CALENDAR } from '../host/lake.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

/** 湖切面：A 股交易时段日历 + 1 请求/秒的保守权重。 */
function tencentLakeFacet(): LakeFacet {
  return {
    caps: { markets: ['stock'], kinds: ['trade'], weightPerMinute: 60, calendars: { stock: LAKE_CALENDAR } },
    create(port) {
      const bars = createTencentStockDriver(port.fetchJson as never);
      return { id: bars.id, marketTypes: bars.marketTypes, kinds: bars.kinds, bars };
    },
  };
}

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
    facets: {
      catalog: tencentCatalogFacet(),
      history: tencentHistoryFacet(),
      lake: tencentLakeFacet(),
    },
  }];
}
