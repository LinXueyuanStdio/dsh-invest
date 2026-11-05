/**
 * 深交所 venue:把核心的「一次 K 线读取」翻译成深交所的历史行情接口。
 *
 * 上游的列序**不是** OHLC:`picupdata` 的每一行是
 * `[date, open, close, low, high, change, pct, volume, amount]` ——
 * 第 3 列是收盘、第 4 列是**最低**、第 5 列是**最高**。这种错误最贵:图能画出来、
 * 数字全错,而且要等某根的高低价看起来"反了"才会被发现。列序写在这里,用例钉住它。
 *
 * 时间约定:日线固定为该交易日的 `00:00 UTC`(核心的 HostFeed / 自选把日界对齐到
 * UTC,用上海零点会让每个交易日都被判成「缺少今日」);周/月的桶也落在 UTC 零点。
 *
 * 为什么走 `Venue.bars` 而不是 `request`/`parse`:请求里只有固定参数与代码,回的
 * 是一段固定深度的历史 —— 窗口只能在本地裁;而**周/月聚合需要知道 timeframe**,
 * `parse(payload)` 拿不到 query。用 `bars(query, ports)` 从核心的出站面自己取一次
 * 日线,再按周期聚合、按窗口裁剪,全程只有一条路径。
 *
 * @module dsh-invest-provider-szse/host/venue
 */

import type { FeedBar, FetchJson, Venue } from 'dsh-invest';
import {
  KLINE_CYCLE_DAILY,
  KLINE_MARKET_ID,
  MAX_LIMIT,
  REFERER,
  SITE_BASE,
  SOURCE_ID,
  TIMEFRAMES,
} from '../shared/descriptor.ts';
import { aggregateBars, type AggregateTimeframe } from './aggregate.ts';
import { fetchCatalog, venueSymbolOf } from './catalog.ts';
import { szseCodeOf } from './symbol.ts';

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/**
 * 上游把价格给成字符串;空串与占位符必须拒绝(否则会被画成 0)。
 * @param value - 上游字段。
 * @param where - 出错时指回哪一列。
 * @returns 有限数。
 */
function numberOf(value: unknown, where: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error(`${where} 不是数字:${String(value)}`);
}

/**
 * 把 `YYYY-MM-DD` 折成该交易日 `00:00 UTC` 的 epoch 毫秒。
 *
 * 不把字符串交给 `Date.parse` 的隐式时区规则:这里拆出年月日再交给 `Date.UTC`,
 * 「日线时间戳 = 交易日 00:00 UTC」这条约定就只有一处实现。
 * @param raw - 上游的日期字段。
 * @returns epoch 毫秒。
 */
function timeOf(raw: unknown): number {
  if (typeof raw !== 'string') throw new Error(`深交所 K 线日期不是字符串:${String(raw)}`);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (match === null) throw new Error(`深交所 K 线日期形状不符:${raw}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/**
 * 解析日线响应。
 *
 * `code !== '0'` 是上游自己的失败码(实测未知代码与沪市代码都是
 * `{"code":"-1","message":"历史K线数据获取失败"}`),折成可读错误而不是空数组:
 * 核心按契约把解析失败映射成 `upstream-error`,而空数组会被当成「这只票这段没有
 * K 线」—— 前者可重试,后者会让图永远空白。
 * @param payload - `getHistoryData` 的响应。
 * @returns 升序日线。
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

export function parseSzseDaily(payload: unknown): FeedBar[] {
  const record = recordOf(payload);
  if (record === undefined) throw new Error('深交所 K 线响应不是对象。');
  const code = record['code'];
  if (code !== '0' && code !== 0) {
    const message = typeof record['message'] === 'string' && record['message'] !== ''
      ? `:${record['message']}`
      : '';
    throw new Error(`深交所 K 线返回 code=${String(code)}${message}`);
  }
  const data = recordOf(record['data']);
  if (data === undefined) throw new Error('深交所 K 线没有 data(代码不存在或上游拒绝)。');
  const rows = data['picupdata'];
  if (rows === null || rows === undefined) {
    throw new Error('深交所 K 线没有 picupdata(代码不存在或没有历史)。');
  }
  if (!Array.isArray(rows)) throw new Error('深交所 K 线的 picupdata 不是数组。');

  const bars: FeedBar[] = [];
  for (const raw of rows) {
    if (!Array.isArray(raw)) throw new Error('深交所 K 线的一行不是数组。');
    // 列序:date, open, close, low, high, change, pct, volume, amount。
    if (raw.length < 5) throw new Error(`深交所 K 线的一行少列:${JSON.stringify(raw)}`);
    const volume = raw[7];
    const amount = raw[8];
    bars.push({
      time: timeOf(raw[0]),
      open: numberOf(raw[1], 'open'),
      close: numberOf(raw[2], 'close'),
      low: numberOf(raw[3], 'low'),
      high: numberOf(raw[4], 'high'),
      ...(volume === undefined || volume === null ? {} : { volume: numberOf(volume, 'volume') }),
      ...(amount === undefined || amount === null ? {} : { quoteVolume: numberOf(amount, 'amount') }),
    });
  }
  return bars.sort((a, b) => a.time - b.time);
}

/**
 * 一次日线请求。
 *
 * 请求只带周期、市场号与代码;上游回的是一段固定深度(实测约 201 个交易日)的
 * 历史,所以 `from/to/limit` 只在本地裁剪(见 {@link sliceBars}),不进 URL。
 * @param code - 裸 6 位代码。
 * @param base - 端点 origin(测试/代理镜像可换)。
 * @returns URL 与请求头。
 */
export function klineRequestOf(
  code: string,
  base = SITE_BASE,
): { url: string; init: { headers: Record<string, string> } } {
  const params = new URLSearchParams({
    cycleType: String(KLINE_CYCLE_DAILY),
    marketId: String(KLINE_MARKET_ID),
    code,
  });
  return {
    url: `${base}/api/market/ssjjhq/getHistoryData?${params.toString()}`,
    init: { headers: { Referer: REFERER } },
  };
}

/**
 * 把序列裁到调用方要的窗口。
 *
 * 规则与核心 HostFeed 的 `windowOf` 一致(先按 from/to 过滤,再取最后 limit 根):
 * 两层用不同规则会让「缓存命中」与「刚拉到的」给出不同长度的序列。上游不支持
 * 窗口,所以裁剪只能在这里做。
 * @param bars - 已按时间升序的 K 线。
 * @param window - `from`/`to`/`limit`(核心已校验)。
 * @returns 裁剪后的副本。
 */
export function sliceBars(
  bars: readonly FeedBar[],
  window: { readonly from: number; readonly to: number; readonly limit: number },
): FeedBar[] {
  const inside = bars.filter((bar) => bar.time >= window.from && bar.time <= window.to);
  const limit = Math.max(1, Math.floor(window.limit));
  const sliced = inside.length > limit ? inside.slice(inside.length - limit) : inside;
  return sliced.map((bar) => ({ ...bar }));
}

/**
 * 周期 → 聚合规则。
 * @param timeframe - 核心已校验过在 `TIMEFRAMES` 里的周期。
 * @returns 聚合周期;`D` 不走这里。
 */
function aggregateTimeframeOf(timeframe: string): AggregateTimeframe {
  if (timeframe === 'W' || timeframe === 'M') return timeframe;
  throw new Error(`深交所源没有 ${timeframe} 周期的聚合规则。`);
}

/**
 * 打一次上游,读回全部日线。
 * @param code - 裸 6 位代码。
 * @param http - 核心的出站面。
 * @param base - 端点 origin。
 * @returns 升序日线。
 */
async function fetchDaily(code: string, http: FetchJson, base: string): Promise<FeedBar[]> {
  const request = klineRequestOf(code, base);
  const response = await http(request.url, request.init);
  if (response.status === 429) throw new Error('深交所 K 线接口限速(HTTP 429)。');
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`深交所 K 线接口返回 HTTP ${response.status}。`);
  }
  return parseSzseDaily(response.body);
}

/**
 * 造深交所 venue。
 * @param base - K 线端点 origin(测试/镜像可换)。
 * @param catalogBase - 目录端点 origin(测试可换;生产与 K 线同一台主机)。
 * @returns 可注册进 `investSources` 的 venue。
 */
export function szseVenue(base: string = SITE_BASE, catalogBase: string = SITE_BASE): Venue {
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
    // 未知代码回 200 + code:-1,没有 4xx 语义;形状由 accepts 先挡。
    notCoveredStatus: [],
    accepts: (ticker) => szseCodeOf(ticker) !== undefined,

    async bars(query, ports) {
      const code = szseCodeOf(query.ticker);
      if (code === undefined) throw new Error(`${query.ticker} 不是深市 ETF 代码。`);
      const daily = await fetchDaily(code, ports.fetchJson, base);
      const series = query.timeframe === 'D' ? daily : aggregateBars(daily, aggregateTimeframeOf(query.timeframe));
      return sliceBars(series, query);
    },

    /*
     * 目录走 SDK 面而不是 `symbolsRequest`:列表是 77 页的,单页拿不完整。
     */
    symbols: (ports) => fetchCatalog(ports.fetchJson, { base: catalogBase })
      .then((instruments) => instruments.map(venueSymbolOf)),

    classifyError(error) {
      if (error instanceof Error && /HTTP 429/.test(error.message)) return 'rate-limited';
      return undefined;
    },
  } satisfies Venue;
}
