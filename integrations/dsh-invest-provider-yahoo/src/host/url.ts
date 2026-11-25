/**
 * 图表请求的 URL 与保留期。
 *
 * 上游对每个 interval 只保留一段时间（`1m` 7 天、`5m–60m` 60 天），而核心的分页会一直
 * 往更早的 `to` 走。把起点夹进保留期有两个作用：早于保留期的请求不发（省一次往返），
 * 以及窗口永远不会超出上游能给的区间 —— 超出时上游会回错误而不是空页。
 *
 * @module dsh-invest-provider-yahoo/host/url
 */

import { CHART_BASE, CHART_PATH } from '../shared/descriptor.ts';

const DAY = 86_400_000;

/**
 * 一个周期能回溯多远。
 * @param timeframe - 契约周期。
 * @returns 毫秒；日线及以上没有限制。
 */
export function retentionMsOf(timeframe: string): number | undefined {
  if (timeframe === '1m') return 7 * DAY;
  if (timeframe === '5m' || timeframe === '15m' || timeframe === '30m' || timeframe === '60m') return 60 * DAY;
  return undefined;
}

/**
 * 造图表请求 URL。
 * @param input - 符号、周期、窗口与可选源站。
 * @returns 完整 URL。
 */
export function chartUrl(input: {
  readonly symbol: string;
  readonly timeframe: string;
  readonly from: number;
  readonly to: number;
  readonly base?: string;
}): string {
  const retention = retentionMsOf(input.timeframe);
  const start = retention === undefined ? input.from : Math.max(input.from, input.to - retention);
  const params = new URLSearchParams({
    interval: input.timeframe,
    period1: String(Math.floor(start / 1000)),
    // 上游的 period2 是右开区间：不 +1s，`to` 正好落在边界时最后一根会消失。
    period2: String(Math.floor((input.to + 1000) / 1000)),
    includePrePost: 'false',
    events: 'div,splits',
  });
  return `${input.base ?? CHART_BASE}${CHART_PATH}${encodeURIComponent(input.symbol)}?${params.toString()}`;
}
