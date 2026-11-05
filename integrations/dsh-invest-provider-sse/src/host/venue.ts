/**
 * 上交所 venue:把核心的「一次 K 线读取」翻译成 `yunhq` 的日线接口。
 *
 * 三条上游事实,每一条都决定了一段代码:
 *
 *  · **列序是 date, open, high, low, close, volume** —— 第 3 列是最高价、第 4 列
 *    是最低价,与东财的 `open, close, high, low` 不同。列序写错时图能画出来、
 *    数字全错,用例钉住它。
 *  · **日期是 `YYYYMMDD` 的整数**(实测 20261030),不是字符串;日线时间戳固定为
 *    该交易日的 `00:00 UTC`(核心的 HostFeed / 自选把日界对齐到 UTC)。
 *  · **`begin` / `end` 是序号,不是日期**:`end=100000` 被夹到 `total`(实测 5271)。
 *    所以「取一段历史」只能先拉全量再按窗口裁;510050 全量实测 258,589 字节,
 *    宿主按 (venue, ticker, timeframe) 缓存,已收盘的窗口不会重拉。
 *
 * K 线走 `bars` 面而不是 `request` / `parse`:周/月要由日线聚合,而 `parse` 拿不到
 * timeframe(核心只把它交给 `request`);`bars` 同时拿到 query 与出站面 —— Referer
 * 也只能从这里带进上游。
 *
 * @module dsh-invest-provider-sse/host/venue
 */

import type { FeedBar, Venue } from 'dsh-invest';
import {
  KLINE_BASE,
  CATALOG_BASE,
  MAX_LIMIT,
  REFERER,
  SOURCE_ID,
  TIMEFRAMES,
} from '../shared/descriptor.ts';
import { aggregateBars, selectWindow } from './aggregate.ts';
import {
  fetchCatalog,
  httpStatusError,
  statusOf,
  venueSymbolOf,
} from './catalog.ts';
import { sseCodeOf } from './symbol.ts';

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 上游把数字给成字符串时也认;空串与占位符必须拒绝(否则会被画成 0)。 */
function numberOf(value: unknown, where: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error(`${where} 不是数字:${String(value)}`);
}

/**
 * `YYYYMMDD`(整数或字符串)折成该日 `00:00 UTC` 的 epoch 毫秒。
 *
 * 校验要过一遍 `Date.UTC` 的往返:`20261340` 这种形状合法的坏日期会被 `Date.UTC`
 * 滚到下一年,不校验就会把一根 K 线画到一个不存在的交易日上。
 * @param raw - 上游的日期字段。
 * @returns epoch 毫秒。
 */
function timeOf(raw: unknown): number {
  const text = typeof raw === 'number' && Number.isInteger(raw) ? String(raw)
    : typeof raw === 'string' ? raw.trim() : '';
  if (!/^\d{8}$/.test(text)) throw new Error(`上交所日 K 线日期形状不符:${String(raw)}`);
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(4, 6));
  const day = Number(text.slice(6, 8));
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`上交所日 K 线日期不合法:${text}`);
  }
  return time;
}

/**
 * 日线端点的 URL。
 *
 * `begin=0&end=100000` 是「全量」的写法:上游把 `end` 夹到 `total`,实测
 * `begin=5000&end=100000` 回 `begin:5000,end:5271` 的 271 根,所以这里的两个数
 * 都不是日期、也不能用来表达时间窗口。
 * @param code - 裸 6 位代码。
 * @param base - 端点 origin(测试/代理镜像可换)。
 * @returns 完整 URL。
 */
/**
 * 2026 年沪深交易所休市日（周末由 `openWindows` 默认跳过）。
 *
 * 来源：沪深交易所 2025-12-22 发布的 2026 年部分节假日休市安排。2027 年的安排
 * 通常要到当年 12 月才公布；每年更新一次。
 */
const A_SHARE_HOLIDAYS_2026 = [
  '2026-01-01', '2026-01-02',
  '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-23',
  '2026-04-06',
  '2026-05-01', '2026-05-04', '2026-05-05',
  '2026-06-19',
  '2026-09-25',
  '2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06', '2026-10-07',
] as const;

export function klineUrl(code: string, base: string = KLINE_BASE): string {
  const params = new URLSearchParams({
    begin: '0',
    end: '100000',
    select: 'date,open,high,low,close,volume',
  });
  return `${base}/v1/sh1/dayk/${code}?${params.toString()}`;
}

/**
 * 解析日 K 线响应。
 *
 * 一行坏掉就整份作废(与目录相反):目录少一只只是搜不到,序列里少一根或错一根
 * 会让指标与回测全部偏掉,而「悄悄跳过一行」不会被任何人发现。
 * @param payload - `dayk` 的响应。
 * @param expectedCode - 请求的裸 6 位代码(给了就核对响应里的 `code`)。
 * @returns 升序日线。
 */
export function parseDailyKline(payload: unknown, expectedCode?: string): FeedBar[] {
  const record = recordOf(payload);
  if (record === undefined) throw new Error('上交所日 K 线响应不是对象。');
  const code = record['code'];
  if (expectedCode !== undefined && code !== undefined && String(code) !== expectedCode) {
    throw new Error(`上交所日 K 线返回了 ${String(code)},不是请求的 ${expectedCode}。`);
  }
  const rows = record['kline'];
  if (!Array.isArray(rows)) throw new Error('上交所日 K 线缺 kline 数组。');

  const bars: FeedBar[] = [];
  for (const raw of rows) {
    if (!Array.isArray(raw) || raw.length < 6) {
      throw new Error(`上交所日 K 线行不是 6 列数组:${JSON.stringify(raw)}`);
    }
    // 列序:date, open, high, low, close, volume。
    bars.push({
      time: timeOf(raw[0]),
      open: numberOf(raw[1], 'open'),
      high: numberOf(raw[2], 'high'),
      low: numberOf(raw[3], 'low'),
      close: numberOf(raw[4], 'close'),
      volume: numberOf(raw[5], 'volume'),
    });
  }
  return bars.sort((a, b) => a.time - b.time);
}

/**
 * 造上交所 venue。
 * @param baseUrl - K 线端点 origin(测试/代理镜像可换)。
 * @param catalogBase - 目录端点 origin(测试可换)。
 * @returns 可注册进 `investSources` 的 venue。
 */
export function sseVenue(baseUrl: string = KLINE_BASE, catalogBase: string = CATALOG_BASE): Venue {
  return {
    id: SOURCE_ID,
    provider: SOURCE_ID,
    timeframes: [...TIMEFRAMES],
    maxLimit: MAX_LIMIT,
    clock: {
      timezone: 'Asia/Shanghai',
      sessions: [
        { open: '09:30', close: '11:30' },
        { open: '13:00', close: '15:00' },
      ],
      holidays: A_SHARE_HOLIDAYS_2026,
    },
    /*
     * K 线走 SDK 面:状态码由 `classifyError` 分,`notCoveredStatus` 只作用于
     * `request`/`parse` 那条路。代码段先由 `accepts` 挡掉,所以这里的 404 是
     * 「上游没有这只 ETF」(退市/停牌),按 not-covered 回答。
     */
    notCoveredStatus: [],
    accepts: (ticker) => sseCodeOf(ticker) !== undefined,

    async bars(query, ports) {
      const code = sseCodeOf(query.ticker);
      if (code === undefined) throw new Error(`${query.ticker} 不是上交所 ETF 代码。`);
      const timeframe = query.timeframe;
      if (timeframe !== 'D' && timeframe !== 'W' && timeframe !== 'M') {
        throw new Error(`sse 不支持周期 ${String(timeframe)}。`);
      }
      const response = await ports.fetchJson(klineUrl(code, baseUrl), {
        headers: { Referer: REFERER },
      });
      if (response.status < 200 || response.status >= 300) {
        throw httpStatusError(response.status, '上交所日 K 线');
      }
      const daily = parseDailyKline(response.body, code);
      const series = timeframe === 'D' ? daily : aggregateBars(daily, timeframe);
      return selectWindow(series, timeframe, query.from, query.to, query.limit);
    },

    async symbols(ports) {
      const instruments = await fetchCatalog(ports.fetchJson, { base: catalogBase });
      return instruments.map(venueSymbolOf);
    },

    classifyError(error) {
      const status = statusOf(error);
      if (status === 429) return 'rate-limited';
      if (status === 404) return 'not-covered';
      return undefined;
    },
  } satisfies Venue;
}
