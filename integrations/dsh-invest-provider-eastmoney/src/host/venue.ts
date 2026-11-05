/**
 * 东方财富 venue:把核心的「一次 K 线读取」翻译成东财的 `kline/get`。
 *
 * 上游的列序**不是** OHLC:`f51..f57` 是 `date, open, close, high, low, volume,
 * amount` —— 第 3 列是收盘。这种错误最贵:图能画出来、数字全错,而且要到某根
 * 收盘与下一根开盘对不上时才会被发现。列序写在这里,用例钉住它。
 *
 * 时间约定与其它 A 股源一致:日线固定为该交易日的 `00:00 UTC`(核心的 HostFeed /
 * 自选把日界对齐到 UTC,用上海零点会让每个交易日都被判成「缺少今日」);分钟线按
 * 上海时区换算成 epoch 毫秒。
 *
 * @module dsh-invest-provider-eastmoney/host/venue
 */

import type { FeedBar, Venue } from 'dsh-invest';
import {
  CATALOG_BASE,
  CATALOG_HOSTS,
  KLINE_BASE,
  KLINE_UT,
  MAX_LIMIT,
  SOURCE_ID,
  TIMEFRAMES,
} from '../shared/descriptor.ts';
import { fetchCatalog, venueSymbolOf } from './catalog.ts';
import { eastmoneySymbolOf } from './symbol.ts';

/** Vela 周期 → 东财的 `klt`。 */
const KLT: Readonly<Record<string, number>> = {
  '1': 1,
  '5': 5,
  '15': 15,
  '30': 30,
  '60': 60,
  'D': 101,
  'W': 102,
  'M': 103,
};

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 上游把数字给成字符串;空串与占位符必须拒绝(否则会被画成 0)。 */
function numberOf(value: unknown, where: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error(`${where} 不是数字:${String(value)}`);
}

/**
 * 把 `YYYY-MM-DD` 或 `YYYY-MM-DD HH:mm` 折成 epoch 毫秒。
 *
 * 日线用 UTC 零点(与核心的日界一致);分钟线按上海时间。`Date.parse` 对没有
 * 时区的字符串会按**本机**时区解释,所以这里显式拼 `+08:00`。
 *
 * 形状**由这一行自己决定**,不靠调用方传「这次是不是分钟请求」:同一次响应里
 * 两种时间格式不会混,但 `Venue.parse` 拿不到 query,传标志就只能靠猜。
 * @param raw - 上游的时间字段。
 * @returns epoch 毫秒。
 */
function timeOf(raw: string): number {
  const text = raw.trim();
  const daily = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (daily !== null) {
    const time = Date.UTC(Number(daily[1]!), Number(daily[2]!) - 1, Number(daily[3]!));
    /*
     * `Date.UTC` 会把 2 月 30 日滚到 3 月,滚动后的那根 K 线在交易日历上不存在。
     * 形状对、日期不对时按坏行抛错,与缺列/非数同一个口径 —— 静默画一根
     * 「邻日的」蜡烛比少一根更难发现。
     */
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== text) {
      throw new Error(`东方财富 K 线日期不存在:${text}`);
    }
    return time;
  }
  const intraday = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(text);
  if (intraday === null) throw new Error(`东方财富 K 线时间形状不符:${text}`);
  const time = Date.parse(
    `${intraday[1]}-${intraday[2]}-${intraday[3]}T${intraday[4]}:${intraday[5]}:00+08:00`,
  );
  if (!Number.isFinite(time)) throw new Error(`东方财富 K 线时间不合法:${text}`);
  /*
   * `Date.parse` 对 2 月 30 日同样会滚到 3 月(只有小时溢出才回 NaN),所以回读
   * 上海墙钟比对。形状对、时刻不对时抛错,与日线同一个口径。
   */
  const wall = new Date(time + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
  if (wall !== `${intraday[1]}-${intraday[2]}-${intraday[3]} ${intraday[4]}:${intraday[5]}`) {
    throw new Error(`东方财富 K 线时间不合法:${text}`);
  }
  return time;
}

/**
 * 把 epoch 毫秒折成东财要的 `YYYYMMDD`(上海时区)。
 * @param value - epoch 毫秒。
 * @returns `YYYYMMDD`。
 */
function dateStampOf(value: number): string {
  const date = new Date(value + 8 * 3600 * 1000);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/**
 * 解析 K 线响应。
 * @param payload - `kline/get` 的响应。
 * @returns 升序 K 线。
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

export function parseEastmoneyKline(payload: unknown): FeedBar[] {
  const record = recordOf(payload);
  if (record === undefined) throw new Error('东方财富 K 线响应不是对象。');
  const rc = record['rc'];
  if (rc !== undefined && rc !== 0 && rc !== '0') {
    throw new Error(`东方财富 K 线返回 rc=${String(rc)}`);
  }
  const data = recordOf(record['data']);
  if (data === undefined) throw new Error('东方财富 K 线没有 data(代码不存在或上游拒绝)。');
  const rows = data['klines'];
  if (!Array.isArray(rows)) throw new Error('东方财富 K 线缺 data.klines 数组。');

  const bars: FeedBar[] = [];
  for (const raw of rows) {
    if (typeof raw !== 'string') throw new Error('东方财富 K 线行不是字符串。');
    // 列序:date, open, close, high, low, volume, amount。
    const cells = raw.split(',');
    if (cells.length < 6) throw new Error(`东方财富 K 线行少列:${raw}`);
    bars.push({
      time: timeOf(cells[0]!),
      open: numberOf(cells[1], 'open'),
      close: numberOf(cells[2], 'close'),
      high: numberOf(cells[3], 'high'),
      low: numberOf(cells[4], 'low'),
      volume: numberOf(cells[5], 'volume'),
      ...(cells[6] === undefined ? {} : { quoteVolume: numberOf(cells[6], 'amount') }),
    });
  }
  return bars.sort((a, b) => a.time - b.time);
}

/**
 * 造东财 venue。
 * @param baseUrl - K 线端点 origin(测试/代理镜像可换)。
 * @param catalogBase - 目录端点 origin(测试可换)。
 * @returns 可注册进 `investSources` 的 venue。
 */
export function eastmoneyVenue(baseUrl: string = KLINE_BASE, catalogBase: string = CATALOG_BASE): Venue {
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
     * 没有可映射的 4xx:不存在的代码回 HTTP 200 + `{ rc: 100, data: null }`
     * (实测 2026-11-02,`secid=1.999999`)。`accepts` 只挡形状,挡不住「形状对
     * 但代码不存在」—— 那一种会以 `rc` 折成 upstream-error(核心对 REST 源的约定)。
     */
    notCoveredStatus: [],
    accepts: (ticker) => eastmoneySymbolOf(ticker) !== undefined,

    request(query) {
      const symbol = eastmoneySymbolOf(query.ticker);
      if (symbol === undefined) throw new Error(`${query.ticker} 不是场内基金代码。`);
      const klt = KLT[query.timeframe];
      if (klt === undefined) throw new Error(`eastmoney 不支持周期 ${query.timeframe}。`);
      const limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(query.limit)));
      const beg = query.from > 0 ? dateStampOf(query.from) : '0';
      const end = query.to > 0 ? dateStampOf(query.to) : '20500101';
      const params = new URLSearchParams({
        secid: `${symbol.market}.${symbol.code}`,
        ut: KLINE_UT,
        fields1: 'f1,f2,f3,f4,f5,f6',
        fields2: 'f51,f52,f53,f54,f55,f56,f57',
        klt: String(klt),
        // 前复权:与腾讯源同一口径,否则同一只 ETF 在两个源上画出的历史不重合。
        fqt: '1',
        beg,
        end,
        /*
         * `lmt` 实测不生效(2026-11-02:`lmt=1` 仍回全量 5271 根),真正的边界是
         * `beg`/`end`。仍带着它:它是这个端点的标准参数,镜像/未来的上游可能认;
         * 但**不能**把「单次最多 limit 根」寄托在它上面 —— `from` 的窗口才是那只手。
         */
        lmt: String(limit),
      });
      return { url: `${baseUrl}/api/qt/stock/kline/get?${params.toString()}` };
    },

    parse: parseEastmoneyKline,

    /*
     * 目录走 SDK 面而不是 `symbolsRequest`:列表是多页的,单页拿不完整。
     */
    /*
     * 主机回退交给 `fetchCatalog`:只把「用哪一组主机」传进去。传 `base` 会把它
     * 钉成单主机(那是测试/代理镜像的语义),主站一挂就整份目录为空。
     */
    symbols: (ports) => fetchCatalog(ports.fetchJson, {
      hosts: catalogBase === CATALOG_BASE ? CATALOG_HOSTS : [catalogBase],
    }).then((instruments) => instruments.map(venueSymbolOf)),

    classifyError(error) {
      if (error instanceof Error && /HTTP 429/.test(error.message)) return 'rate-limited';
      return undefined;
    },
  } satisfies Venue;
}
