/** 聚合端点：`/v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}`。 */

import { AGG, BASE } from '../shared/descriptor.ts';

export function aggsUrl(input: {
  readonly ticker: string;
  readonly timeframe: string;
  readonly from: number;
  readonly to: number;
  readonly limit: number;
  readonly apiKey: string;
  readonly base?: string;
}): string {
  const agg = AGG[input.timeframe as keyof typeof AGG];
  if (agg === undefined) throw new Error(`polygon 不支持周期 ${input.timeframe}`);
  const bound = (ms: number): string => agg.timespan === 'day' ? new Date(ms).toISOString().slice(0, 10) : String(ms);
  const params = new URLSearchParams({
    adjusted: 'false',
    // 上游先截取基础 K 线。取最新一页后由 barsOf 升序排列。
    sort: 'desc',
    limit: String(input.limit),
    apiKey: input.apiKey,
  });
  return `${input.base ?? BASE}/v2/aggs/ticker/${encodeURIComponent(input.ticker)}`
    + `/range/${agg.multiplier}/${agg.timespan}/${bound(input.from)}/${bound(input.to)}?${params.toString()}`;
}
