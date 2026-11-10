/**
 * 东方财富的 manifest：一个身份 + 两个切面。
 *
 * 详情 provider 仍走旧的动态注入（`registerDetails`），不在 M1 的 manifest 里。
 *
 * @module dsh-invest-provider-eastmoney/shared/manifest
 */

import type { VenueManifest } from 'dsh-invest';
import { eastmoneyCatalogFacet, eastmoneyHistoryFacet, eastmoneyMarkets } from '../host/facets.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

/**
 * 东方财富的注册项。
 * @returns 单元素数组（一个 venue 一份 manifest）。
 */
export function eastmoneyManifests(): readonly VenueManifest[] {
  return [{
    id: SOURCE_ID,
    display: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'etf',
    marketType: 'stock',
    order: 20,
    markets: eastmoneyMarkets(),
    facets: { catalog: eastmoneyCatalogFacet(), history: eastmoneyHistoryFacet() },
  }];
}
