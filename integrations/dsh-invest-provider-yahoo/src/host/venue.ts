/**
 * Yahoo 的 history 切面：三个市场共用一套请求与解析，只有符号写法不同。
 *
 * 分页由核心驱动（`to = 上一页最旧的一根 - 1`），这里只负责：夹进保留期、
 * 裁窗口、去重、留尾部。
 *
 * @module dsh-invest-provider-yahoo/host/venue
 */

import type { Bar, HistoryFacet, HistoryQuery } from 'dsh-invest';
import { TIMEFRAMES, USER_AGENT, type YahooMarket } from '../shared/descriptor.ts';
import { YahooError, barsOf } from './parse.ts';
import { yahooSymbolOf } from './symbol.ts';
import { chartUrl, retentionMsOf } from './url.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;

/** 一个周期一根 bar 的跨度（只在 `from` 缺失时用来倒推窗口）。 */
function barMsOf(timeframe: string): number {
  switch (timeframe) {
    case '1m': return MINUTE;
    case '5m': return 5 * MINUTE;
    case '15m': return 15 * MINUTE;
    case '30m': return 30 * MINUTE;
    case '60m': return 60 * MINUTE;
    default: return DAY;
  }
}

/**
 * 造 history 切面。
 * @param market - 这个 venue 的市场。
 * @param options - 源站与时钟（测试注入）。
 * @returns `HistoryFacet`。
 */
export function yahooHistoryFacet(
  market: YahooMarket,
  options: { readonly base?: string; readonly now?: () => number } = {},
): HistoryFacet {
  const now = options.now ?? (() => Date.now());

  return {
    caps: {
      timeframes: [...TIMEFRAMES],
      pageSize: 5000,
      adjust: ['none'],
    },

    async fetch(q: HistoryQuery, port) {
      const symbol = yahooSymbolOf(market, q.series.symbol);
      if (symbol === undefined) {
        throw new YahooError(`${q.series.symbol} 不是 ${market} 市场的 Yahoo 代码`, 'not-covered');
      }
      const timeframe = q.series.timeframe;
      if (!(TIMEFRAMES as readonly string[]).includes(timeframe)) {
        throw new YahooError(`yahoo 不支持周期 ${timeframe}`, 'not-covered');
      }

      const to = Number.isFinite(q.to) ? (q.to as number) : now();
      const limit = q.limit ?? 300;
      const from = Number.isFinite(q.from) ? (q.from as number) : to - limit * barMsOf(timeframe);

      // 整段窗口都早于保留期：上游给不了，也不必打一次注定失败的请求。
      const retention = retentionMsOf(timeframe);
      if (retention !== undefined && to < now() - retention) return { bars: [] };

      const response = await port.fetchJson(
        chartUrl({ symbol, timeframe, from, to, ...(options.base === undefined ? {} : { base: options.base }) }),
        { headers: { 'User-Agent': USER_AGENT } },
      );
      if (response.status === 429) throw new Error('HTTP 429');
      if (response.status === 404) throw new YahooError('Yahoo 不认识这个标的', 'not-covered');
      if (response.status < 200 || response.status >= 300) throw new Error(`Yahoo 返回 HTTP ${response.status}`);

      const bars = barsOf(response.body, timeframe);
      const inside = bars.filter((bar) => bar.eventTime >= from && bar.eventTime <= to);
      const tail = inside.length > limit ? inside.slice(inside.length - limit) : inside;
      return { bars: tail as Bar[] };
    },

    classifyError(error) {
      if (error instanceof YahooError) return error.kind;
      if (error instanceof Error && /HTTP 429|rate.?limit/i.test(error.message)) return 'rate-limited';
      return undefined;
    },
  };
}
