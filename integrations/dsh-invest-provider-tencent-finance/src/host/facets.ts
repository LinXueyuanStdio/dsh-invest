/**
 * 腾讯 facets:把核心的 catalog / history 翻译成腾讯的两个公开端点。
 *
 * 日/周/月走 `fqkline/get`(前复权),分钟走 `mkline`。两个端点的主机**不同**
 * (`web.ifzq` 的日线 200、`ifzq` 的分钟 200,反过来分别 501 / 301);见
 * `shared/descriptor` 里两个 origin 的实测说明。
 *
 * 分钟端点没有 `from/to`:它只给最近 N 根。所以分钟周期上 `query.from/to` 被忽略,
 * 这是已知限制,不是漏写 —— 假装支持历史分钟窗口会让图表在平移时显示错误的一段。
 *
 * @module dsh-invest-provider-tencent-finance/host/facets
 */

import type { Bar, CatalogFacet, FeedBar, HistoryCaps, HistoryFacet, MarketDecl, SymbolRow } from 'dsh-invest';
import { DAILY_BASE_URL, MAX_LIMIT, MINUTE_BASE_URL } from '../shared/descriptor.ts';
import { fetchWithHostFallback } from './kline-hosts.ts';
import {
  CATALOG_BASE,
  classifyTencentError,
  fetchCatalog,
  httpStatusError,
  venueSymbolOf,
} from './catalog.ts';
import { parseTencent, utcDateOfTime, type TencentAdjust, type TencentMinute, type TencentPeriod } from './parse.ts';
import { tencentSymbolOf } from './symbol.ts';

/** Vela 分钟数 → 腾讯的分钟周期。 */
const MINUTE_PERIODS: Readonly<Record<string, TencentMinute>> = {
  '1m': 'm1',
  '5m': 'm5',
  '15m': 'm15',
  '30m': 'm30',
  '60m': 'm60',
};

/** Vela 的 D/W/M → 腾讯的日线周期。 */
const DAILY_PERIODS: Readonly<Record<string, TencentPeriod>> = {
  '1d': 'day',
  '1w': 'week',
  '1M': 'month',
};

/**
 * 造腾讯 venue。
 * @param dailyBaseUrl - 日/周/月 K 线 origin(测试/代理镜像可换)。
 * @param minuteBaseUrl - 分钟 K 线 origin(测试/代理镜像可换)。
 * @param catalogBase - 标的目录 origin(与 K 线不同主机;测试可换)。
 * @returns 可注册进 `ctx.invest` 的 venue。
 */
/**
 * 2024–2026 年沪深交易所休市日（周末由 `openWindows` 默认跳过）。
 *
 * 来源：沪深交易所 2025-12-22 发布的 2026 年部分节假日休市安排。2027 年的安排
 * 通常要到当年 12 月才公布；每年更新一次。
 */
export const A_SHARE_HOLIDAYS = [
  // 2025（沪深交易所 2024-12 公布的安排）
  '2025-01-01',
  '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31', '2025-02-03', '2025-02-04',
  '2025-04-04',
  '2025-05-01', '2025-05-02', '2025-05-05',
  '2025-06-02',
  '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-06', '2025-10-07', '2025-10-08',
  // 2024
  '2024-01-01',
  '2024-02-09', '2024-02-12', '2024-02-13', '2024-02-14', '2024-02-15', '2024-02-16',
  '2024-04-04', '2024-04-05',
  '2024-05-01', '2024-05-02', '2024-05-03',
  '2024-06-10',
  '2024-09-16', '2024-09-17',
  '2024-10-01', '2024-10-02', '2024-10-03', '2024-10-04', '2024-10-07',
  '2026-01-01', '2026-01-02',
  '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-23',
  '2026-04-06',
  '2026-05-01', '2026-05-04', '2026-05-05',
  '2026-06-19',
  '2026-09-25',
  '2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06', '2026-10-07',
] as const;

/** 腾讯 A 股的标的判定；manifest 的符号语法与 `accepts` 共用。 */
export function tencentAccepts(ticker: string): boolean {
  return tencentSymbolOf(ticker) !== undefined;
}

/**
 * 腾讯的市场声明。
 * @returns 单市场（A 股 / 指数）+ 交易时钟。
 */
export function tencentMarkets(): readonly MarketDecl[] {
  return [{
    family: 'stock',
    display: { zh: 'A 股', en: 'A-shares' },
    symbols: { matches: tencentAccepts },
    clock: {
      timezone: 'Asia/Shanghai',
      sessions: [
        { open: '09:30', close: '11:30' },
        { open: '13:00', close: '15:00' },
      ],
      holidays: A_SHARE_HOLIDAYS,
    },
  }];
}

/**
 * 标的目录切面。
 * @param catalogBase - 目录端点 origin（测试可换）。
 * @returns 腾讯的 A 股列表，折成 `SymbolRow`。
 */
export function tencentCatalogFacet(catalogBase: string = CATALOG_BASE): CatalogFacet {
  return {
    // 排行榜的每一行都有中文简称;湖里只有代码,声明它才能让选标列表显示名字。
    caps: { names: true },
    async list(_market, port): Promise<readonly SymbolRow[]> {
      const instruments = await fetchCatalog(port.fetchJson, { base: catalogBase });
      return instruments.map((instrument) => {
        const row = venueSymbolOf(instrument);
        return {
          ticker: row.ticker,
          ...(row.description === undefined ? {} : { description: row.description }),
          ...(row.type === undefined ? {} : { type: row.type }),
          ...(row.mintick === undefined ? {} : { mintick: row.mintick }),
        };
      });
    },
  };
}

/** 旧 `FeedBar` → 契约层 `Bar`（`time` → `eventTime`，`quoteVolume` → `amount`）。 */
function toBar(bar: FeedBar): Bar {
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
 * 历史 K 线切面。
 *
 * 分钟端点只给最近 N 根（没有 from/to），这是上游限制：窗口仍按 `from/to` 过滤
 * 一次，能拿到的部分给出诚实结果；日/周/月的 URL 带真实日期区间。
 * @param dailyBaseUrl - 日/周/月 K 线 origin（测试/代理镜像可换）。
 * @param minuteBaseUrl - 分钟 K 线 origin（测试/代理镜像可换）。
 * @returns 日/周/月与分钟的统一读取面。
 */
export function tencentHistoryFacet(
  dailyBaseUrl: string = DAILY_BASE_URL,
  minuteBaseUrl: string = MINUTE_BASE_URL,
): HistoryFacet {
  const caps: HistoryCaps = {
    timeframes: ['1m', '5m', '15m', '30m', '60m', '1d', '1w', '1M'],
    pageSize: MAX_LIMIT,
    // `qfq` 放第一：核心按「有 none 就先取 none，否则取第 0 个」挑默认值
    // （`host/invest/project.ts`），所以顺序决定图表默认画哪种价。
    adjust: ['qfq', 'hfq'],
    notCoveredStatus: [],
  };
  return {
    caps,
    async fetch(q, port) {
      const symbol = tencentSymbolOf(q.series.symbol);
      if (symbol === undefined) throw new Error(`${q.series.symbol} 不是 A 股代码。`);
      const timeframe = q.series.timeframe;
      const limit = q.limit ?? MAX_LIMIT;
      const from = q.from ?? 0;
      // 缺 `to` 表示「到此刻为止」。用 MAX_SAFE_INTEGER 会让日期格式化成
      // `+275760-09-13`(甚至 RangeError),上游直接拒。
      const to = q.to ?? Date.now();

      const minute = MINUTE_PERIODS[timeframe];
      let response: { status: number; body: unknown };
      // 分钟线没有复权参数（上游给的就是不复权价），所以只有日线分支换解析口径。
      let parsed: FeedBar[];
      if (minute !== undefined) {
        response = await fetchWithHostFallback(port.fetchJson, minuteBaseUrl, 'minute',
          (host) => `${host}/appstock/app/kline/mkline?param=${symbol},${minute},,${limit}`);
        if (response.status < 200 || response.status >= 300) {
          throw httpStatusError(response.status, '腾讯 K 线');
        }
        parsed = parseTencent(response.body);
      } else {
        const period = DAILY_PERIODS[timeframe];
        if (period === undefined) throw new Error(`tencent 不支持周期 ${timeframe}。`);
        // 复权方式由查询决定，缺省前复权（caps 的第 0 项）。
        const asked = q.series.adjust ?? 'qfq';
        if (!caps.adjust.includes(asked)) {
          throw new Error(`tencent 不支持复权方式 ${asked}。`);
        }
        const adjust: TencentAdjust = asked;
        // `none` 在腾讯 URL 里是**空串**，不是字符串 'none'。
        const upstream = adjust === 'none' ? '' : adjust;
        response = await fetchWithHostFallback(port.fetchJson, dailyBaseUrl, 'daily',
          (host) => `${host}/appstock/app/fqkline/get?param=${symbol},${period},${utcDateOfTime(from)},${utcDateOfTime(to)},${limit},${upstream}`);
        if (response.status < 200 || response.status >= 300) {
          throw httpStatusError(response.status, '腾讯 K 线');
        }
        parsed = parseTencent(response.body, adjust);
      }
      const inside = parsed.filter((bar) => bar.time >= from && bar.time <= to);
      const sliced = inside.length > limit ? inside.slice(inside.length - limit) : inside;
      return { bars: sliced.map(toBar) };
    },
    classifyError: classifyTencentError,
  };
}
