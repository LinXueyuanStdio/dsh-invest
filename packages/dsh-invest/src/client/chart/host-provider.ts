/**
 * 客户端 `DataProvider` 适配器:把宿主的 `/dsh-invest/data/:venue/bars` 接成
 * Vela 的数据源。
 *
 * 它只做三件事:拼 URL、把 `{bars, asOf}` 映射成 Vela 的 `OHLCV[]`、把失败码
 * 折成一句可读的 reject。**不实现 `subscribe` / `listSymbols`**:第一版让 Vela
 * 轮询 `getBars`,而枚举符号需要一份宿主侧的标的目录(当前没有,也不该在这里编)。
 *
 * 对 `@luxalgo/vela` 的依赖是**纯类型**的(`import type`),所以这个文件既能被
 * 计划 04 的控制器 value-import,也能在 jsdom 测试里单独跑,而不会把图表库拉进
 * 这条测试路径。
 *
 * `time` 的单位是 epoch **毫秒**,与宿主出站一致 —— 适配器不再换算。Vela 的
 * `OHLCV.time` 本来就是毫秒,而宿主路由已经统一在毫秒上;在两端之间再做一次
 * 秒/毫秒转换只会多出一个「到底谁该乘 1000」的问题。
 *
 * @module dsh-invest/client/chart/host-provider
 */

import type { BarRange, DataProvider, OHLCV, ProviderInfo } from '@luxalgo/vela';
import { withSessionHeader } from '../session.ts';

/** fetch 响应的最小切面。 */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

/** fetch 请求的最小切面。 */
export interface FetchInitLike {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** fetch 的最小面(测试注入替身)。 */
export type FetchLike = (input: string, init?: FetchInitLike) => Promise<FetchResponseLike>;

/** 带 `lastAsOf()` 的 provider。状态行的「宿主缓存 · asOf」读它。 */
export interface HostProvider extends DataProvider {
  /** 元数据恒在(基类里是可选的):本适配器总是知道自己的名字与能力。 */
  info(): ProviderInfo;
  /** 最近一次**成功**响应的 `asOf`;还没成功过时 `undefined`。 */
  lastAsOf(): number | undefined;
}

/** 路由前缀(与 host 半同一个;该文件不 import host 代码)。 */
const ROUTE_PREFIX = '/dsh-invest';
/** 没给 `limit` 时的默认根数;与服务端的默认值一致。 */
const DEFAULT_LIMIT = 300;

/** 各内置 venue 的规范周期。宿主侧是唯一真源,这里只声明「可被 Vela 展示」的那一份。 */
const SUPPORTED_TIMEFRAMES: Record<string, readonly string[]> = {
  binance: ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'],
  // 永续与现货共用 Binance 的 interval 字母表(见 host/feed/venues 的映射表)。
  binancefutures: ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'],
  coinbase: ['1', '5', '15', '60', '360', 'D'],
  hyperliquid: ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'],
};

/**
 * 插件 venue 的周期表(由 `/sources` 的 venue 元数据填)。
 *
 * 内置表优先:一个插件不该覆盖 `binance` 这类核心自己知道能力的源。表是模块级
 * 的,因为 `createHostProvider` 可能在设置/sources 到达之前就被页面造好了 ——
 * `info()` 读的是**当下**的表,不是构造那一刻的快照。
 */
const HOST_TIMEFRAMES = new Map<string, readonly string[]>();

/**
 * 登记一个插件 venue 的周期表。
 * @param venueId - venue id(大小写不敏感)。
 * @param timeframes - 该源支持的 Vela 周期。
 */
export function registerHostTimeframes(venueId: string, timeframes: readonly string[]): void {
  HOST_TIMEFRAMES.set(venueId.toLowerCase(), [...timeframes]);
}

/** 把任意值收成普通对象;不是对象时 null。 */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** 读一个有限数;非数时抛一句指出第几根/哪个字段的话。 */
function numberOf(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`宿主行情响应形状不符:${where} 不是有限数。`);
  }
  return value;
}

/** 把宿主的一根 bar 映射成 Vela 的 `OHLCV`。 */
function barOf(value: unknown, index: number): OHLCV {
  const row = asRecord(value);
  if (row === null) {
    throw new Error(`宿主行情响应形状不符:第 ${index} 根不是对象。`);
  }
  const bar: OHLCV = {
    time: numberOf(row['time'], `第 ${index} 根的 time`),
    open: numberOf(row['open'], `第 ${index} 根的 open`),
    high: numberOf(row['high'], `第 ${index} 根的 high`),
    low: numberOf(row['low'], `第 ${index} 根的 low`),
    close: numberOf(row['close'], `第 ${index} 根的 close`),
  };
  const volume = row['volume'];
  // volume 是可选的(Vela 的 OHLCV 同):缺席就保持缺席,不要补 0。
  if (typeof volume === 'number' && Number.isFinite(volume)) bar.volume = volume;
  return bar;
}

/** 读响应体;不是 JSON 对象时 null(由调用方按状态码决定怎么说)。 */
async function bodyOf(response: FetchResponseLike): Promise<Record<string, unknown> | null> {
  try {
    return asRecord(await response.json());
  } catch {
    return null;
  }
}

/** 把失败信封折成 `code: message`;缺字段时用状态码补齐。 */
function errorText(body: Record<string, unknown> | null, status: number): string {
  const code = typeof body?.['code'] === 'string' ? body['code'] : 'upstream-error';
  const message = typeof body?.['message'] === 'string' ? body['message'] : `HTTP ${status}`;
  return `${code}: ${message}`;
}

/**
 * 造一个指向宿主行情路由的 provider。
 * @param venueId - venue id(`binance` / `coinbase` / `hyperliquid`)。
 * @param fetchImpl - 注入的 fetch;缺省用全局 `fetch`。
 * @returns 可注册进 Vela 的 provider。
 */
export function createHostProvider(venueId: string, fetchImpl?: FetchLike): HostProvider {
  const doFetch: FetchLike = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  let last: number | undefined;

  return {
    async getBars(ticker, timeframe, range: BarRange): Promise<OHLCV[]> {
      const params = new URLSearchParams({ ticker, timeframe });
      // 只带真的给了的窗口参数:宿主会据此判定「同一个 key 的哪个窗口」。
      if (range.from !== undefined) params.set('from', String(range.from));
      if (range.to !== undefined) params.set('to', String(range.to));
      params.set('limit', String(range.limit ?? DEFAULT_LIMIT));
      const url = `${ROUTE_PREFIX}/data/${encodeURIComponent(venueId)}/bars?${params.toString()}`;

      // provider 是模块级单例,会话 id 只能在这里(请求时)读;写成构造参数会让
      // 页面切换会话后旧 id 一直用下去。
      const response = await doFetch(url, { method: 'GET', headers: withSessionHeader() });
      const body = await bodyOf(response);
      if (!response.ok) {
        throw new Error(errorText(body, response.status));
      }
      if (body === null) {
        throw new Error('宿主行情响应不是 JSON 对象。');
      }
      const bars = body['bars'];
      if (!Array.isArray(bars)) {
        throw new Error('宿主行情响应形状不符:缺 bars 数组。');
      }
      const asOf = body['asOf'];
      if (typeof asOf !== 'number' || !Number.isFinite(asOf)) {
        throw new Error('宿主行情响应形状不符:asOf 不是有限数。');
      }
      // 先映射再记录 asOf:一根坏 bar 会让整次读取失败,失败的响应不该推进
      // 「宿主缓存 · asOf」—— 否则状态行会把一次坏响应说成新鲜数据。
      const mapped = bars.map((bar, index) => barOf(bar, index));
      last = asOf;
      return mapped;
    },

    info() {
      /*
       * 交易所 Key 派生的源(`binance_spot_*` / `binance_perp_*`)与内置源共用
       * 同一套周期表;派生 id 不在表里,不回落的话 Vela 会认为它不支持任何周期。
       */
      const derived = venueId.startsWith('binance_perp_')
        ? 'binancefutures'
        : venueId.startsWith('binance_spot_') ? 'binance' : undefined;
      return {
        name: venueId,
        displayName: venueId,
        supportedTimeframes: SUPPORTED_TIMEFRAMES[venueId]
          ?? (derived === undefined ? undefined : SUPPORTED_TIMEFRAMES[derived])
          ?? HOST_TIMEFRAMES.get(venueId)
          ?? [],
        capabilities: { enumerate: false, stream: false, symbolInfo: false },
      };
    },

    lastAsOf() {
      return last;
    },
  };
}
