/**
 * Yahoo 的 history 切面：各市场共用一套请求与解析，只有符号写法不同。
 *
 * 分页由核心驱动（`to = 上一页最旧的一根 - 1`），这里只负责：夹进保留期、
 * 裁窗口、去重、留尾部。
 *
 * @module dsh-invest-provider-yahoo/host/venue
 */

import type { HistoryFacet, HistoryQuery } from 'dsh-invest';
import { TIMEFRAMES, type YahooMarket } from '../shared/descriptor.ts';
import { YahooError, barsOf, classifyYahooError, QUOTE_HEADERS, readYahoo } from './parse.ts';
import { yahooSymbolOf } from './symbol.ts';
import { TASI, tasiDays } from './tasi.ts';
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
    case '1h': return 60 * MINUTE;
    case '1w': return 7 * DAY;
    case '1M': return 31 * DAY;
    default: return DAY;
  }
}

/**
 * 造 history 切面。
 * @param market - 这个 venue 的市场。
 * @param options - 源站与时钟（测试注入）。
 * @returns `HistoryFacet`。
 */
export interface YahooHistoryOptions {
  readonly base?: string;
  readonly now?: () => number;
  /** 平面映射；缺省 `{ stock: 'stock:<market>' }`。 */
  readonly planes?: Readonly<Record<string, string>>;
}

export function yahooHistoryFacet(
  market: YahooMarket,
  options: YahooHistoryOptions = {},
): HistoryFacet {
  return chartHistory(market, (raw) => yahooSymbolOf(market, raw), options);
}

export function chartHistory(
  market: string,
  symbolOf: (raw: string) => string | undefined,
  options: YahooHistoryOptions,
): HistoryFacet {
  const now = options.now ?? Date.now;

  return {
    caps: {
      timeframes: [...TIMEFRAMES],
      pageSize: 2000,
      adjust: ['none'],
      planes: options.planes ?? { stock: `stock:${market}` },
    },

    async fetch(q: HistoryQuery, port) {
      const symbol = symbolOf(q.series.symbol);
      if (symbol === undefined) {
        throw new YahooError(`${q.series.symbol} 不是 ${market} 市场的 Yahoo 代码`, 'not-covered');
      }
      const timeframe = q.series.timeframe;
      if (!(TIMEFRAMES as readonly string[]).includes(timeframe)) {
        throw new YahooError(`yahoo 不支持周期 ${timeframe}`, 'not-covered');
      }

      const nowMs = now();
      const to = Number.isFinite(q.to) ? (q.to as number) : nowMs;
      const limit = q.limit ?? 300;
      const asked = Number.isFinite(q.from) ? (q.from as number) : to - limit * barMsOf(timeframe);

      /*
       * 保留期是相对 **now** 的限制：`to - retention` 会随 `to` 一起往后挪，
       * 翻到边界时就会请求一段上游根本没有的区间（上游回错误而不是空页）。
       */
      const retention = retentionMsOf(timeframe);
      const from = retention === undefined ? asked : Math.max(asked, nowMs - retention);
      if (from > to || from > nowMs || limit <= 0) return { bars: [] };

      // 东半球的开盘时间可能在前一 UTC 日，西半球则可能晚于窗口末日的 UTC 零点。
      const calendar = timeframe === '1d' || timeframe === '1w' || timeframe === '1M';
      const body = await readYahoo(port, chartUrl({
        symbol, timeframe, base: options.base,
        extended: !calendar && q.session === 'extended',
        from: calendar ? from - DAY : from,
        to: calendar ? Math.min(nowMs, to + DAY) : to,
      }), QUOTE_HEADERS);
      let bars = barsOf(body, timeframe);
      if (symbol === TASI && timeframe === '1d' && bars.length < 2 && to >= nowMs - 730 * DAY) {
        const days = await tasiDays(port, options.base);
        // 原生日线的单点优先于同日聚合值。
        const daily = new Map(days.map(bar => [bar.eventTime, bar]));
        for (const bar of bars) daily.set(bar.eventTime, bar);
        bars = [...daily.values()].sort((a, b) => a.eventTime - b.eventTime);
      }
      const inside = bars.filter((bar) => bar.eventTime >= from && bar.eventTime <= to);
      return { bars: inside.slice(-limit) };
    },
    classifyError: classifyYahooError,
  };
}
