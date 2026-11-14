/**
 * 旧 `/data/:venue/bars` → Router 的 unary 门面。
 *
 * 路径、查询串与响应形状都不变；变的是**选源与错误码**：以前直接问 `HostFeed`，
 * 现在先经 `InvestRouter.history`（同一个 feed、同一份缓存，只是多了一层身份解析
 * 与数据面码表）。这样 `/data` 与 `/router/history` 不可能对同一个查询给出
 * 不同的源或不同的失败含义。
 *
 * 只接管 Router 认识的周期（契约层的 13 档）。`tick` / `1q` / `1y` 这类旧写法
 * 在契约层没有对应档位，原样回落到 `feed.bars` —— 它们不是 Router 的查询。
 *
 * @module dsh-invest/host/invest/feed-facade
 */

import { FeedError, type HostFeed } from '../feed/index.ts';
import { timeframeOfVela } from '../../shared/invest/timeframe.ts';
import type { InvestRouter } from './router.ts';

/**
 * 造一个「bars 走 Router、其余直通」的 HostFeed。
 * @param router - 已接好目录与 feed 的 Router。
 * @param feed - 原 HostFeed（`symbols` / `tickers` / `calendar` 等仍走它）。
 * @returns 可交给 `handleBarsRoute` 的 HostFeed。
 */
export function createRouterBackedFeed(router: InvestRouter, feed: HostFeed): HostFeed {
  return {
    ...feed,
    async bars(query) {
      const timeframe = timeframeOfVela(query.timeframe);
      if (timeframe === undefined) return feed.bars(query);
      const result = await router.history({
        instrument: `${query.venue}:${query.ticker}`,
        timeframe,
        ...(query.from === undefined ? {} : { from: query.from }),
        ...(query.to === undefined ? {} : { to: query.to }),
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.session === undefined ? {} : { session: query.session }),
      });
      if (!result.ok) throw new FeedError(result.code === 'cancelled' ? 'upstream-error' : result.code, result.message);
      return {
        bars: [...result.data.bars],
        asOf: result.asOf,
        ...(result.stale === true ? { stale: true as const } : {}),
      };
    },
  };
}
