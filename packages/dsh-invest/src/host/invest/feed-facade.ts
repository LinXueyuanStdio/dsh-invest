/**
 * 旧 `/data/:venue/bars` → Router 的 unary 门面。
 *
 * 路径、查询串与**顶层**响应形状（`bars` / `asOf` / `stale`）都不变；变的是
 * 选源、错误码与数据来源：以前直接问 `HostFeed`，现在经 `InvestRouter.query`
 * （同一份 feed、同一份缓存，但多了身份解析、数据面码表、来源与缺口）。
 *
 * 门面同时写一份 `{ ok, data: { venue, bars }, asOf }` 信封：这是新的消费面，
 * 而旧客户端仍读顶层字段 —— 两条形状并存一个版本周期，好过让已装页面在升级
 * 宿主时静默断图。
 *
 * 只接管 Router 认识的周期（契约层的 13 档）。`tick` / `1q` / `1y` 这类旧写法
 * 在契约层没有对应档位，原样回落到 `feed.bars` —— 它们不是 Router 的查询。
 *
 * @module dsh-invest/host/invest/feed-facade
 */

import { FeedError, type FeedResult, type HostFeed } from '../feed/index.ts';
import { timeframeOfVela } from '../../shared/invest/timeframe.ts';
import type { InvestRouter } from './router.ts';

/** 新信封 + 旧顶层字段的兼容响应。 */
interface BarsEnvelope extends FeedResult {
  readonly ok: true;
  readonly data: { readonly venue: string; readonly bars: FeedResult['bars'] };
}

/**
 * 造一个「bars 走 Router、其余直通」的 HostFeed。
 * @param router - 已接好目录、feed 与 Hub 的 Router。
 * @param feed - 原 HostFeed（`symbols` / `tickers` / `calendar` 等仍走它）。
 * @returns 可交给 `handleBarsRoute` 的 HostFeed。
 */
export function createRouterQueryFacade(router: InvestRouter, feed: HostFeed): HostFeed {
  return {
    ...feed,
    async bars(query) {
      const timeframe = timeframeOfVela(query.timeframe);
      if (timeframe === undefined) return feed.bars(query);
      const result = await router.query({
        instrument: `${query.venue}:${query.ticker}`,
        timeframe,
        ...(query.from === undefined ? {} : { from: query.from }),
        ...(query.to === undefined ? {} : { to: query.to }),
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.session === undefined ? {} : { session: query.session }),
      });
      if (!result.ok) {
        // `cancelled` 不是 FeedError 的码（那是数据面给请求取消用的），路由层
        // 只能把它落成一次上游失败 —— 与旧门面同一个映射。
        throw new FeedError(
          result.code === 'cancelled' ? 'upstream-error' : result.code,
          result.message,
        );
      }
      const bars = [...result.data.bars];
      const stale = result.stale === true || result.data.stale === true;
      const envelope: BarsEnvelope = {
        ok: true,
        data: { venue: result.data.venue, bars },
        ...(stale ? { stale: true as const } : {}),
        // 旧客户端（回测、非契约周期的图表回退）只读这两项；信封是新消费面。
        bars,
        asOf: result.asOf,
      };
      return envelope;
    },
  };
}
