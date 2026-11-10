/**
 * manifest 的只读投影：Router / UI / health 共用同一份判据。
 *
 * 这一层是**纯数据**（没有函数、没有连接状态），所以可以放心给浏览器、给诊断、
 * 给测试。`caps.markets` 在 manifest 里可省略；投影时补成 manifest 声明的全部
 * 市场，于是 `supports()` 永远不可能把查询放到未声明的市场上。
 *
 * @module dsh-invest/shared/invest/projection
 */

import type { LocalizedText } from '../locale.ts';
import type { VenueClock } from '../venue-clock.ts';
import {
  marketKey,
  type ContractSpec,
  type MarketFamily,
  type MarketKey,
  type VenueId,
} from './identity.ts';
import type { CatalogCaps, HistoryCaps, VenueManifest } from './manifest.ts';
import type { Timeframe } from './timeframe.ts';

/** 一个市场的只读投影。 */
export interface MarketInfo {
  readonly market: MarketKey;
  readonly family: MarketFamily;
  readonly contract?: ContractSpec;
  readonly display: LocalizedText;
  readonly clock?: VenueClock;
}

/** 能力投影。 */
export interface VenueCaps {
  readonly catalog?: CatalogCaps;
  readonly history?: HistoryCaps;
}

/** 一份 venue 的只读投影。 */
export interface VenueInfo {
  readonly id: VenueId;
  readonly display: LocalizedText;
  readonly description?: LocalizedText;
  readonly markets: readonly MarketInfo[];
  readonly caps: VenueCaps;
}

/** 一次能力查询。 */
export type CapabilityQuery =
  | { readonly kind: 'history'; readonly market: MarketKey; readonly timeframe: Timeframe }
  | { readonly kind: 'catalog'; readonly market?: MarketKey };

/** 补全省略的 `caps.markets`。 */
function withMarkets<T extends { readonly markets?: readonly MarketKey[] }>(
  caps: T,
  markets: readonly MarketKey[],
): T {
  return { ...caps, markets: caps.markets ?? markets };
}

/**
 * 把 manifest 折成只读投影。
 * @param manifest - 一份已注册（或待注册）的 manifest。
 * @returns 纯数据；函数与时钟仍在 manifest 里，投影只带描述。
 */
export function projectVenueInfo(manifest: VenueManifest): VenueInfo {
  const markets: MarketInfo[] = manifest.markets.map((decl) => ({
    market: marketKey(decl.family, decl.contract),
    family: decl.family,
    ...(decl.contract === undefined ? {} : { contract: decl.contract }),
    display: decl.display,
    ...(decl.clock === undefined ? {} : { clock: decl.clock }),
  }));
  const marketKeys = markets.map((one) => one.market);
  const caps: VenueCaps = {
    ...(manifest.facets.catalog === undefined
      ? {}
      : { catalog: withMarkets(manifest.facets.catalog.caps, marketKeys) }),
    ...(manifest.facets.history === undefined
      ? {}
      : { history: withMarkets(manifest.facets.history.caps, marketKeys) }),
  };
  return {
    id: manifest.id,
    display: manifest.display,
    ...(manifest.description === undefined ? {} : { description: manifest.description }),
    markets,
    caps,
  };
}

/**
 * 这个能力投影支不支持一次查询。
 *
 * 不调用 provider、不打网络：Router 与 UI 靠它回答「能不能」。
 * @param caps - 投影出来的能力。
 * @param q - 查询。
 * @returns 支持为 true。
 */
export function supports(caps: VenueCaps, q: CapabilityQuery): boolean {
  if (q.kind === 'history') {
    const history = caps.history;
    if (history === undefined) return false;
    if (!history.timeframes.includes(q.timeframe)) return false;
    return (history.markets ?? []).includes(q.market);
  }
  const catalog = caps.catalog;
  if (catalog === undefined) return false;
  return q.market === undefined || (catalog.markets ?? []).includes(q.market);
}
