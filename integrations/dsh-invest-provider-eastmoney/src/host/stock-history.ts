/**
 * 港股 / 美股个股的 `push2his` 日线。
 *
 * 行情页的港美股报价来自新浪（`sina:hk` / `sina:us`），但新浪没有个股 K 线；
 * 东财的 `push2his` 有，且免 Key：
 *
 *  · 港股：`116.<5 位代码>`（`116.00700`）；
 *  · 美股：按交易所分三个市场号 —— `105` NASDAQ、`106` NYSE、`107` AMEX，
 *    `105.AAPL` / `106.BABA`。**一只票属于哪个市场，只有上游知道**，所以美股
 *    依次试三个；命中的那个结果会被本模块记住，后续同一标的只打一次。
 *
 * 只做日/周/月：分钟线对港美个股没有稳定需求，而且三个市场号试错会放大请求量。
 *
 * @module dsh-invest-provider-eastmoney/host/stock-history
 */

import type { Bar, EgressPort, FeedBar, HistoryFacet, HistoryQuery } from 'dsh-invest';
import { KLINE_BASE, KLINE_UT } from '../shared/descriptor.ts';
import { parseEastmoneyKline } from './facets.ts';

/** 周期 → 东财 `klt`。 */
const KLT: Readonly<Record<string, number>> = { '1d': 101, '1w': 102, '1M': 103 };

/** 两套上游市场号。 */
const MARKETS = {
  hk: { codes: [116], label: '港股', valid: /^\d{5}$/ },
  us: { codes: [105, 106, 107], label: '美股', valid: /^[A-Z][A-Z0-9.-]{0,9}$/ },
} as const;

/** 这个 history 供哪个市场用。 */
export type EastmoneyOverseasKind = keyof typeof MARKETS;

/** 日期戳（东财 `beg/end` 用 `YYYYMMDD`）。 */
function stampOf(value: number): string {
  const date = new Date(value);
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** 旧 `FeedBar` → 契约 `Bar`。 */
function toBar(bar: { time: number; open: number; high: number; low: number; close: number; volume?: number; quoteVolume?: number }): Bar {
  return {
    eventTime: bar.time as Bar['eventTime'],
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    ...(bar.volume === undefined ? {} : { volume: bar.volume }),
    ...(bar.quoteVolume === undefined ? {} : { amount: bar.quoteVolume }),
  };
}

/**
 * 美股代码 → 市场号的小缓存。
 *
 * 只记「已经探测成功的那个」，上限 512 条：一只票只试错一次，之后每次 K 线读取
 * 都直接命中。进程级、不落盘 —— 探测结果随上游变动重新学一次即可。
 */
const US_MARKET_OF = new Map<string, number>();
const US_CACHE_LIMIT = 512;

/** 记一条美股市场号；满了先清最旧的一半（Map 的插入序就是 FIFO）。 */
function rememberUsMarket(symbol: string, market: number): void {
  if (US_MARKET_OF.size >= US_CACHE_LIMIT) {
    const drop = Math.ceil(US_CACHE_LIMIT / 2);
    let removed = 0;
    for (const key of US_MARKET_OF.keys()) {
      US_MARKET_OF.delete(key);
      if (++removed >= drop) break;
    }
  }
  US_MARKET_OF.set(symbol, market);
}

/**
 * 造港美股个股的 history 切面。
 * @param kind - `hk` 用 `116.`，`us` 依次试 `105/106/107`。
 * @param baseUrl - 端点 origin（测试可换）。
 * @returns history 切面。
 */
export function eastmoneyOverseasHistoryFacet(
  kind: EastmoneyOverseasKind,
  baseUrl: string = KLINE_BASE,
): HistoryFacet {
  const meta = MARKETS[kind];
  return {
    caps: {
      markets: ['stock'],
      timeframes: ['1d', '1w', '1M'],
      pageSize: 1000,
      adjust: ['none'],
      notCoveredStatus: [],
    },
    async fetch(q: HistoryQuery, port: EgressPort) {
      const symbol = kind === 'us'
        ? q.series.symbol.trim().toUpperCase()
        : q.series.symbol.trim();
      if (!meta.valid.test(symbol)) throw new Error(`${symbol} 不是合法的${meta.label}代码。`);
      const klt = KLT[q.series.timeframe];
      if (klt === undefined) throw new Error(`eastmoney 不支持周期 ${String(q.series.timeframe)}。`);
      const limit = Math.max(1, Math.min(1000, Math.floor(q.limit ?? 1000)));
      const from = q.from ?? 0;
      const to = q.to ?? Date.now();

      const cached = kind === 'us' ? US_MARKET_OF.get(symbol) : undefined;
      const codes = cached === undefined ? meta.codes : [cached, ...meta.codes.filter((one) => one !== cached)];
      let lastError: unknown;
      for (const market of codes) {
        const params = new URLSearchParams({
          secid: `${market}.${symbol}`,
          ut: KLINE_UT,
          fields1: 'f1,f2,f3,f4,f5,f6',
          fields2: 'f51,f52,f53,f54,f55,f56,f57',
          klt: String(klt),
          fqt: '0',
          beg: from > 0 ? stampOf(from) : '0',
          end: to > 0 ? stampOf(to) : '20500101',
          lmt: String(limit),
        });
        let response: { readonly status: number; readonly body: unknown };
        try {
          response = await port.fetchJson(`${baseUrl}/api/qt/stock/kline/get?${params.toString()}`);
        } catch (error) {
          lastError = error;
          continue;
        }
        if (response.status < 200 || response.status >= 300) {
          lastError = new Error(`东方财富${meta.label} K 线返回 HTTP ${response.status}。`);
          // 429 与 5xx 不是「换一个市场号就好了」；直接抛，让 Router 退避。
          if (response.status === 429 || response.status >= 500) throw lastError;
          continue;
        }
        let parsed: FeedBar[];
        try {
          parsed = parseEastmoneyKline(response.body);
        } catch (error) {
          lastError = error;
          continue;
        }
        if (parsed.length === 0) {
          lastError = new Error(`东方财富${meta.label} K 线没有数据：${symbol}。`);
          continue;
        }
        if (kind === 'us') rememberUsMarket(symbol, market);
        const inside = parsed.filter((bar) => bar.time >= from && bar.time <= to);
        const sliced = inside.length > limit ? inside.slice(inside.length - limit) : inside;
        return { bars: sliced.map(toBar) };
      }
      throw lastError instanceof Error
        ? lastError
        : new Error(`东方财富${meta.label} K 线取不到：${symbol}。`);
    },
    classifyError(error) {
      if (error instanceof Error && /HTTP 429/.test(error.message)) return 'rate-limited';
      return undefined;
    },
  };
}

/** 测试用：清掉美股市场号缓存（模块级状态不能在用例之间串）。 */
export function resetOverseasMarketCache(): void {
  US_MARKET_OF.clear();
}
