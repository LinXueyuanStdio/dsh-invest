/**
 * The Block 的 manifest:只有 detail 切面,`markets` 为空。
 *
 * 同一份全站 RSS 服务所有加密 venue,资讯源没有自己的市场轴;假市场会把「不知道」
 * 写成「知道」,所以用核心允许的 detail-only manifest 形态。切面的 `accepts`
 * 收到的是**目标标的** `{ venue, symbol }`,不是这份 manifest 自己的 id。
 *
 * @module dsh-invest-provider-theblock/shared/manifest
 */

import type { DetailFacet, VenueManifest } from 'dsh-invest';
import { theBlockNewsProvider, type TheBlockDetailOptions } from '../host/detail.ts';
import { DETAIL_LABEL, PRIORITY, VENUE_DESCRIPTION, VENUE_ID } from './descriptor.ts';

/**
 * 造 The Block 的详情切面。
 *
 * 取数/过滤/失败分类全部留在 `host/detail.ts`;这里只做 manifest 要求的形状转换。
 * @param options - RSS 地址覆盖(测试/镜像)。
 * @returns 只声明 `news` 的详情切面。
 */
export function theblockDetailFacet(options: TheBlockDetailOptions = {}): DetailFacet {
  const provider = theBlockNewsProvider(options);
  return {
    caps: { sections: ['news'], planes: ['crypto:spot', 'crypto:perp'] },
    priority: provider.priority ?? PRIORITY,
    planeOf: (ref) => (ref.family === 'perp' || ref.market?.includes('perp') === true ? 'crypto:perp' : 'crypto:spot'),
    accepts: (ref) => provider.accepts({ venue: ref.venue, ticker: ref.symbol }),
    news: (query, ports) => provider.news!(query, ports),
  };
}

/**
 * 造 The Block 的 manifest。
 * @param options - RSS 地址覆盖(测试/镜像)。
 * @returns `markets: []` 的单切面 manifest。
 */
export function theblockManifest(options: TheBlockDetailOptions = {}): VenueManifest {
  return {
    id: VENUE_ID,
    display: DETAIL_LABEL,
    description: VENUE_DESCRIPTION,
    markets: [],
    facets: { detail: theblockDetailFacet(options) },
  };
}
