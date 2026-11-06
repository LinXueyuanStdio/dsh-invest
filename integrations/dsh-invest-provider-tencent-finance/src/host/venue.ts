/**
 * 腾讯 venue:把核心的「一次 K 线读取」翻译成腾讯的两个公开端点。
 *
 * 日/周/月走 `fqkline/get`(前复权),分钟走 `mkline`。两者共用
 * `https://ifzq.gtimg.cn`(见 `shared/descriptor` 的 301 说明)。
 *
 * 分钟端点没有 `from/to`:它只给最近 N 根。所以分钟周期上 `query.from/to` 被忽略,
 * 这是已知限制,不是漏写 —— 假装支持历史分钟窗口会让图表在平移时显示错误的一段。
 *
 * @module dsh-invest-provider-tencent-finance/host/venue
 */

import type { Venue } from 'dsh-invest';
import { BASE_URL, MAX_LIMIT, SOURCE_ID, TIMEFRAMES } from '../shared/descriptor.ts';
import {
  CATALOG_BASE,
  classifyTencentError,
  fetchCatalog,
  venueSymbolOf,
} from './catalog.ts';
import { parseTencent, utcDateOfTime, type TencentMinute, type TencentPeriod } from './parse.ts';
import { tencentSymbolOf } from './symbol.ts';

/** Vela 分钟数 → 腾讯的分钟周期。 */
const MINUTE_PERIODS: Readonly<Record<string, TencentMinute>> = {
  '1': 'm1',
  '5': 'm5',
  '15': 'm15',
  '30': 'm30',
  '60': 'm60',
};

/** Vela 的 D/W/M → 腾讯的日线周期。 */
const DAILY_PERIODS: Readonly<Record<string, TencentPeriod>> = {
  D: 'day',
  W: 'week',
  M: 'month',
};

/**
 * 造腾讯 venue。
 * @param baseUrl - K 线端点 origin(测试/代理镜像可换)。
 * @param catalogBase - 标的目录 origin(与 K 线不同主机;测试可换)。
 * @returns 可注册进 `investSources` 的 venue。
 */
/**
 * 2026 年沪深交易所休市日（周末由 `openWindows` 默认跳过）。
 *
 * 来源：沪深交易所 2025-12-22 发布的 2026 年部分节假日休市安排。2027 年的安排
 * 通常要到当年 12 月才公布；每年更新一次。
 */
export const A_SHARE_HOLIDAYS_2026 = [
  '2026-01-01', '2026-01-02',
  '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-23',
  '2026-04-06',
  '2026-05-01', '2026-05-04', '2026-05-05',
  '2026-06-19',
  '2026-09-25',
  '2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06', '2026-10-07',
] as const;

export function tencentVenue(baseUrl: string = BASE_URL, catalogBase: string = CATALOG_BASE): Venue {
  return {
    id: SOURCE_ID,
    provider: SOURCE_ID,
    timeframes: [...TIMEFRAMES],
    maxLimit: MAX_LIMIT,
    /*
     * 连续竞价 09:30–11:30 / 13:00–15:00（不含 09:15–09:25 的集合竞价与 14:57
     * 之后的收盘集合竞价）。两段都写进 sessions：午休必须被 `getCalendar` 判成
     * 闭市，而 Vela 的时段阴影仍只能表达成 0930-1500 一整段。
     */
    clock: {
      timezone: 'Asia/Shanghai',
      sessions: [
        { open: '09:30', close: '11:30' },
        { open: '13:00', close: '15:00' },
      ],
      holidays: A_SHARE_HOLIDAYS_2026,
    },
    // 未知代码是 200 + 空数组,没有可判定的 4xx;形状由 accepts 先挡。
    notCoveredStatus: [],
    accepts: (ticker) => tencentSymbolOf(ticker) !== undefined,

    request(query) {
      const symbol = tencentSymbolOf(query.ticker);
      if (symbol === undefined) throw new Error(`${query.ticker} 不是 A 股代码。`);

      const minute = MINUTE_PERIODS[query.timeframe];
      if (minute !== undefined) {
        return { url: `${baseUrl}/appstock/app/kline/mkline?param=${symbol},${minute},,${query.limit}` };
      }

      const period = DAILY_PERIODS[query.timeframe];
      if (period === undefined) throw new Error(`tencent 不支持周期 ${query.timeframe}。`);
      const start = utcDateOfTime(query.from);
      const end = utcDateOfTime(query.to);
      return {
        url: `${baseUrl}/appstock/app/fqkline/get?param=${symbol},${period},${start},${end},${query.limit},qfq`,
      };
    },

    parse: parseTencent,

    /*
     * 目录走 SDK 面而不是 `symbolsRequest`:上游一页最多 200 条,而 A 股有
     * 5000+ 只 —— 单次请求只能拿到一小截,搜不到其余标的。
     */
    symbols: (ports) => fetchCatalog(ports.fetchJson, { base: catalogBase }).then((instruments) => (
      instruments.map(venueSymbolOf)
    )),

    classifyError: classifyTencentError,
  };
}
