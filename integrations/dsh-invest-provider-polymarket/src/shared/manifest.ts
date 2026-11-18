/**
 * Polymarket 的 manifest:一个身份 + 四个切面。
 *
 * 身份(`polymarket` / 预测市场)只在这里出现一次;核心把 catalog / history /
 * snapshot / detail 投影成旧的 `Venue` 与详情面,图表、自选与设置页一行不改。
 *
 * 四个切面**共用同一个 token 回查器**:目录读到的 token id 直接喂给历史,
 * 于是「从目录点开一张图」不会再多打一次 Gamma。
 *
 * @module dsh-invest-provider-polymarket/shared/manifest
 */

import type { VenueManifest } from 'dsh-invest';
import { createPolymarketCatalog } from '../host/catalog.ts';
import { createPolymarketDetail } from '../host/detail.ts';
import { createPolymarketHistory } from '../host/history.ts';
import { createPolymarketSnapshot } from '../host/snapshot.ts';
import { acceptsPolymarketTicker } from '../host/symbol.ts';
import { createTokenResolver } from '../host/tokens.ts';
import {
  ASSET_CLASS,
  MARKET_DISPLAY,
  MARKET_KEY,
  MARKET_TYPE,
  VENUE_DESCRIPTION,
  VENUE_ID,
  VENUE_LABEL,
  VENUE_LINKS,
  VENUE_ORDER,
} from './descriptor.ts';

/** manifest 工厂的可注入面(测试与代理镜像用)。 */
export interface PolymarketManifestOptions {
  /** Gamma origin。 */
  readonly gammaBase?: string;
  /** CLOB origin。 */
  readonly clobBase?: string;
  /** 目录读几页。 */
  readonly pages?: number;
  /** 时钟;测试注入固定值。 */
  readonly now?: () => number;
  /** 诊断出口(目录提前结束时说明一次)。 */
  readonly warn?: (message: string) => void;
}

/**
 * Polymarket 的注册项。
 * @param options - origin、页数、时钟与诊断出口。
 * @returns 单元素数组(一个 venue 一份 manifest)。
 */
export function polymarketManifests(options: PolymarketManifestOptions = {}): readonly VenueManifest[] {
  const resolver = createTokenResolver({
    ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
  });
  const pages = options.pages;
  const warn = options.warn;
  const now = options.now;

  return [{
    id: VENUE_ID,
    display: VENUE_LABEL,
    description: VENUE_DESCRIPTION,
    assetClass: ASSET_CLASS,
    marketType: MARKET_TYPE,
    order: VENUE_ORDER,
    defaultMarket: MARKET_KEY,
    links: VENUE_LINKS,
    markets: [{
      // 预测市场是核心的独立家族(事件合约),不是伪装的现货:
      // `marketKey('prediction')` 让身份、筛选与自选分组都不再把它当币价。
      family: 'prediction',
      display: MARKET_DISPLAY,
      // 24/7 连续市场:没有收盘时刻,所以不声明 clock。
      symbols: { matches: acceptsPolymarketTicker },
    }],
    facets: {
      catalog: createPolymarketCatalog({
        ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
        ...(pages === undefined ? {} : { pages }),
        ...(warn === undefined ? {} : { warn }),
        resolver,
      }),
      history: createPolymarketHistory({
        ...(options.gammaBase === undefined ? {} : { gammaBase: options.gammaBase }),
        ...(options.clobBase === undefined ? {} : { base: options.clobBase }),
        ...(now === undefined ? {} : { now }),
        resolver,
      }),
      snapshot: createPolymarketSnapshot({
        ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
        ...(pages === undefined ? {} : { pages }),
        ...(now === undefined ? {} : { now }),
        resolver,
      }),
      detail: createPolymarketDetail({
        ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
        ...(now === undefined ? {} : { now }),
      }),
    },
  }];
}
