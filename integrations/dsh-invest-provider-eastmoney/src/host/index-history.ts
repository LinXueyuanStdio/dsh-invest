/**
 * 指数/板块的 `push2his` K 线切面。
 *
 * 市场页的指数卡与板块热点不再走腾讯（当前网络 501 WAF）；`push2his` 的
 * `secid=1.<code>` / `90.<BK>` 实测可用。
 *
 * @module dsh-invest-provider-eastmoney/host/index-history
 */

import type { Bar, EgressPort, HistoryFacet, HistoryQuery } from 'dsh-invest';
import { KLINE_BASE, KLINE_UT } from '../shared/descriptor.ts';
import { parseEastmoneyKline } from './facets.ts';

/** 周期 → 东财 `klt`。只做日/周/月：分钟线对指数/板块没有稳定需求。 */
const KLT: Readonly<Record<string, number>> = { '1d': 101, '1w': 102, '1M': 103 };

/** 日期戳（东财 `beg/end` 用 `YYYYMMDD`）。 */
function stampOf(value: number): string {
  const date = new Date(value);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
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
 * 造指数/板块 history。
 * @param kind - `index` 用 `1.`，`board` 用 `90.`。
 * @param baseUrl - 端点 origin（测试可换）。
 * @returns history 切面。
 */
export function eastmoneyIndexHistoryFacet(
  kind: 'index' | 'board',
  baseUrl: string = KLINE_BASE,
): HistoryFacet {
  return {
    caps: {
      markets: ['stock'],
      timeframes: ['1d', '1w', '1M'],
      pageSize: 1000,
      adjust: ['none'],
      notCoveredStatus: [],
    },
    async fetch(q: HistoryQuery, port: EgressPort) {
      const symbol = q.series.symbol.trim().toUpperCase();
      const valid = kind === 'index' ? /^\d{6}$/.test(symbol) : /^BK\d{4}$/.test(symbol);
      if (!valid) throw new Error(`${symbol} 不是合法的${kind === 'index' ? '指数' : '板块'}代码。`);
      const klt = KLT[q.series.timeframe];
      if (klt === undefined) throw new Error(`eastmoney 不支持周期 ${String(q.series.timeframe)}。`);
      const limit = Math.max(1, Math.min(1000, Math.floor(q.limit ?? 1000)));
      const from = q.from ?? 0;
      const to = q.to ?? Date.now();
      const secid = kind === 'index' ? `1.${symbol}` : `90.${symbol}`;
      const params = new URLSearchParams({
        secid,
        ut: KLINE_UT,
        fields1: 'f1,f2,f3,f4,f5,f6',
        fields2: 'f51,f52,f53,f54,f55,f56,f57',
        klt: String(klt),
        fqt: '0',
        beg: from > 0 ? stampOf(from) : '0',
        end: to > 0 ? stampOf(to) : '20500101',
        lmt: String(limit),
      });
      const response = await port.fetchJson(`${baseUrl}/api/qt/stock/kline/get?${params.toString()}`);
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`东方财富${kind === 'index' ? '指数' : '板块'} K 线返回 HTTP ${response.status}。`);
      }
      const inside = parseEastmoneyKline(response.body).filter((bar) => bar.time >= from && bar.time <= to);
      const sliced = inside.length > limit ? inside.slice(inside.length - limit) : inside;
      return { bars: sliced.map(toBar) };
    },
    classifyError(error) {
      if (error instanceof Error && /HTTP 429/.test(error.message)) return 'rate-limited';
      return undefined;
    },
  };
}
