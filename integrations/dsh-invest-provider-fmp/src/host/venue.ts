/**
 * FMP venue:把核心的「一次 K 线读取」翻译成 FMP 的 EOD / 盘中端点。
 *
 * 走 **SDK 面**(`bars(query, ports)`)而不是 `request`/`parse`,有三个硬理由:
 *
 *  1. **凭据是异步的**:`request()` 是同步函数,而凭据解析要等凭据域 —— 同步面
 *     装不下它;
 *  2. **周/月要由日线聚合**,而 `parse(payload)` 拿不到 timeframe;
 *  3. **402 的含义要就地解释**:同一个状态码在「盘中端点」与「这个标的」上给的
 *     动作完全不同(换周期 / 换标的 / 升级订阅),只有知道 query 的那一层能说清。
 *
 * **周期表恒为全集**(1/5/15/30/60/240/D/W/M)。为什么不按 `intraday` 少声明几档:
 * 源码注册表把 `venue.timeframes` 的投影**冻结在 register 那一刻**(核心的
 * `venueInfoOf` 读一次就存进描述符),而 `intraday` 是 volatile 字段 —— 在线打开它
 * 不会重挂 entry,于是 `/sources` 里的周期表永远停在注册时的那一份。用户打开开关、
 * 刷新页面,菜单里依然没有 5 分钟,只能重启 dsh 才「突然出现」。所以这里恒声明全集,
 * 由 `bars()` 在**请求时**读实时配置:关着就本地拒绝(不打上游,也不烧免费配额),
 * 开着就直接取数。代价是免费用户会看到一档「点了会得到一句说明」的周期 —— 那句
 * 说明比一个重启才会出现的菜单更可查。
 *
 * @module dsh-invest-provider-fmp/host/venue
 */

import type { FeedBar, Venue } from 'dsh-invest';
import {
  ALL_TIMEFRAMES,
  API_BASE,
  DAILY_TIMEFRAMES,
  MAX_LIMIT,
  SOURCE_ID,
} from '../shared/descriptor.ts';
import type { FmpAuth } from './auth.ts';
import { aggregateBars, selectWindow, type BarTimeframe } from './aggregate.ts';
import { loadCatalog, venueSymbolOf } from './catalog.ts';
import { fetchDailyBars } from './daily.ts';
import { classifyFmpError, fmpError, httpStatusError } from './errors.ts';
import { parseIntraday } from './parse.ts';
import { fmpSymbolOf } from './symbol.ts';
import { intradayUrl } from './url.ts';

/**
 * Vela 的分钟周期 → FMP 的路径段。
 *
 * 只有这 6 个:FMP 的 `historical-chart` 没有 2 小时/6 小时/8 小时/12 小时的路径,
 * 也不能用参数拼出来 —— 写进来就是「点了就报错」的档位。
 */
const INTRADAY_SEGMENTS: Readonly<Record<string, string>> = {
  '1': '1min',
  '5': '5min',
  '15': '15min',
  '30': '30min',
  '60': '1hour',
  '240': '4hour',
};

/** 造 venue 的入参。 */
export interface FmpVenueOptions {
  /** 凭据解析器(每次请求解析一次)。 */
  readonly auth: FmpAuth;
  /** 是否声明盘中周期(读实时配置;付费订阅才该打开)。 */
  readonly intraday: () => boolean;
  /** 端点 origin(测试/代理镜像可换)。 */
  readonly base?: string;
}

/** 判断一个周期是不是日线族。 */
function isDaily(timeframe: string): timeframe is BarTimeframe {
  return (DAILY_TIMEFRAMES as readonly string[]).includes(timeframe);
}

/**
 * 造 FMP venue。
 * @param options - 凭据、实时配置与端点。
 * @returns 可注册进 `ctx.invest` 的 venue。
 */
/**
 * 2026 年 NYSE 休市日（周末由 `openWindows` 默认跳过）。
 *
 * 来源：NYSE Holidays & Trading Hours（2025/2026/2027 对照表）。
 * 提早收盘（如 11-27、12-24）不是休市，这里不列。
 */
const US_HOLIDAYS_2026 = [
  '2026-01-01', // New Year's Day
  '2026-01-19', // Martin Luther King, Jr. Day
  '2026-02-16', // Washington's Birthday
  '2026-04-03', // Good Friday
  '2026-05-25', // Memorial Day
  '2026-06-19', // Juneteenth
  '2026-07-03', // Independence Day observed
  '2026-09-07', // Labor Day
  '2026-11-26', // Thanksgiving
  '2026-12-25', // Christmas
] as const;

export function createFmpVenue(options: FmpVenueOptions): Venue {
  const base = options.base ?? API_BASE;

  return {
    id: SOURCE_ID,
    provider: SOURCE_ID,
    timeframes: [...ALL_TIMEFRAMES],
    maxLimit: MAX_LIMIT,
    /*
     * 美股常规时段 09:30–16:00 America/New_York。**不声明 extended**：FMP 的
     * `historical-chart` 是否返回盘前/盘后没有核实过，猜一个会把整圈涂成阴影。
     * 假期留空（v1 已知缺口：假日当天日历仍按工作日回答）。
     */
    clock: {
      timezone: 'America/New_York',
      sessions: [{ open: '09:30', close: '16:00' }],
      holidays: US_HOLIDAYS_2026,
    },
    requiresApiKey: true,
    symbolIcon: 'https://financialmodelingprep.com/image-stock/{ticker}.png',
    /*
     * 状态码的判定全在 `bars` 里:它知道这次请求是日线还是盘中,所以能把 402
     * 说成「换周期 / 换标的 / 升级订阅」。这里留空,免得核心先把 402 折成
     * 一句没有上下文的 not-covered。
     */
    notCoveredStatus: [],
    accepts: (ticker) => fmpSymbolOf(ticker) !== undefined,

    async bars(query, ports): Promise<readonly FeedBar[]> {
      const symbol = fmpSymbolOf(query.ticker);
      if (symbol === undefined) {
        throw fmpError('not-covered', `${query.ticker} 不是 FMP 代码(字母/数字/./-)。`);
      }
      const timeframe = query.timeframe;

      if (isDaily(timeframe)) {
        /*
         * 日线走**分块**读取(见 host/daily.ts):一次 1000 根的大响应会贴到核心
         * 10s 的单请求超时上,拆成 ≤500 天的小块之后每块都远在超时之内。
         */
        const daily = await fetchDailyBars({
          http: ports.fetchJson,
          apiKey: await options.auth.resolve(),
          symbol,
          from: query.from,
          to: query.to,
          base,
        });
        const series = timeframe === 'D' ? daily : aggregateBars(daily, timeframe);
        return selectWindow(series, timeframe, query.from, query.to, query.limit);
      }

      const segment = INTRADAY_SEGMENTS[timeframe];
      if (segment === undefined) {
        throw fmpError('upstream-error', `fmp 不支持周期 ${String(timeframe)}。`);
      }
      if (!options.intraday()) {
        /*
         * 本地拒绝:免费订阅的配额是 250 次/天,而自选每几秒就会问一次分钟线 ——
         * 让这些请求打到上游再收 402,既烧配额又只能得到同一个状态码。所以关着的时候
         * 连一个字节都不发。
         */
        // 这是「这个部署没有覆盖该周期」，不是上游故障：not-covered 让图表
        // 回退到日线并给出一句可操作的话，而不是把整块涂成 502。
        throw fmpError(
          'not-covered',
          `FMP 盘中 K 线(周期 ${timeframe})未启用:免费订阅没有这个端点,付费订阅请在插件配置里设 intraday: true;`
          + '否则把图表周期切到 1D/1W/1M。',
        );
      }
      const apiKey = await options.auth.resolve();
      const response = await ports.fetchJson(
        intradayUrl(segment, symbol, query.from, query.to, base),
        { headers: { apikey: apiKey } },
      );
      if (response.status === 402) {
        throw fmpError(
          'upstream-error',
          'FMP 盘中 K 线需要付费订阅(HTTP 402):把图表周期切到 1D/1W/1M,或升级订阅后重试。',
          402,
        );
      }
      if (response.status < 200 || response.status >= 300) {
        throw httpStatusError(response.status, 'FMP 盘中 K 线');
      }
      const bars = parseIntraday(response.body);
      const inside = bars.filter((bar) => bar.time >= query.from && bar.time <= query.to);
      return inside.length > query.limit ? inside.slice(inside.length - query.limit) : inside;
    },

    async symbols(ports) {
      const apiKey = await options.auth.resolve();
      const entries = await loadCatalog({ http: ports.fetchJson, apiKey, base });
      return entries.map(venueSymbolOf);
    },

    classifyError: classifyFmpError,
  } satisfies Venue;
}
