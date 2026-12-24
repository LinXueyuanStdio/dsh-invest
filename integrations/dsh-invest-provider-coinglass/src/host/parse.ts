/**
 * CoinGlass 响应 → 四个 dataset 的载荷。
 *
 * 上游把多数数值写成字符串，`data` 可以合法为空；非空但一行都认不出说明接口形状
 * 变了，返回 `undefined` 让读取层报 `upstream-error`。
 *
 * @module dsh-invest-provider-coinglass/host/parse
 */

import type {
  EtfFlowBreakdown,
  EtfFlowPoint,
  FundingRatePoint,
  LiquidationPoint,
  OpenInterestPoint,
} from '../shared/datasets.ts';

/** 普通对象（不含数组）。 */
export function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 有限数；上游把数值给成字符串。 */
export function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 上游业务码（字符串，也容忍数字 0）。 */
function codeText(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

/** 毫秒时间戳（正整数）。 */
export function timeOf(value: unknown): number | undefined {
  const parsed = numberOf(value);
  return parsed !== undefined && Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * 业务码与消息。
 * @param body - 上游 JSON。
 * @returns `{ code, message }`；响应不是对象或缺 `code` 时 undefined。
 */
export function businessCodeOf(body: unknown): { readonly code: string; readonly message: string } | undefined {
  const envelope = recordOf(body);
  if (envelope === undefined) return undefined;
  const code = codeText(envelope['code']);
  if (code === undefined) return undefined;
  const msg = envelope['msg'];
  return { code, message: typeof msg === 'string' ? msg : '' };
}

/**
 * 响应里的 `data` 数组。
 * @param body - 上游 JSON。
 * @returns 数组；不是数组时 undefined。
 */
export function dataArrayOf(body: unknown): readonly unknown[] | undefined {
  const envelope = recordOf(body);
  if (envelope === undefined) return undefined;
  const data = envelope['data'];
  return Array.isArray(data) ? data as readonly unknown[] : undefined;
}

/**
 * 把行解析成按 time 升序、去重的点。
 *
 * 混入的坏行直接丢掉；如果 `rows` 非空却一行都认不出，返回 undefined（形状可能变了）。
 */
export function parsePoints<T extends { readonly time: number }>(
  rows: readonly unknown[],
  parse: (record: Record<string, unknown>) => T | undefined,
): T[] | undefined {
  const byTime = new Map<number, T>();
  let recognised = 0;
  for (const raw of rows) {
    const record = recordOf(raw);
    if (record === undefined) continue;
    const point = parse(record);
    if (point === undefined) continue;
    recognised += 1;
    byTime.set(point.time, point);
  }
  if (rows.length > 0 && recognised === 0) return undefined;
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * 解析按币聚合的清算历史行。
 * @param rows - 上游 `data` 数组。
 * @returns 点（升序）或 undefined。
 */
export function parseLiquidationPoints(rows: readonly unknown[]): LiquidationPoint[] | undefined {
  return parsePoints(rows, (record) => {
    const time = timeOf(record['time']);
    const longUsd = numberOf(record['aggregated_long_liquidation_usd']);
    const shortUsd = numberOf(record['aggregated_short_liquidation_usd']);
    if (time === undefined || longUsd === undefined || shortUsd === undefined) return undefined;
    if (longUsd < 0 || shortUsd < 0) return undefined;
    return { time, longUsd, shortUsd };
  });
}

/** 开高低收共同字段。 */
function ohlcOf(record: Record<string, unknown>): { open: number; high: number; low: number; close: number } | undefined {
  const open = numberOf(record['open']);
  const high = numberOf(record['high']);
  const low = numberOf(record['low']);
  const close = numberOf(record['close']);
  if (open === undefined || high === undefined || low === undefined || close === undefined) return undefined;
  return { open, high, low, close };
}

/**
 * 解析按币聚合的未平仓合约行。
 * @param rows - 上游 `data` 数组。
 * @returns 点（升序）或 undefined。
 */
export function parseOpenInterestPoints(rows: readonly unknown[]): OpenInterestPoint[] | undefined {
  return parsePoints(rows, (record) => {
    const time = timeOf(record['time']);
    const ohlc = ohlcOf(record);
    if (time === undefined || ohlc === undefined) return undefined;
    if (ohlc.open < 0 || ohlc.high < 0 || ohlc.low < 0 || ohlc.close < 0) return undefined;
    return { time, ...ohlc };
  });
}

/**
 * 解析资金费率行；数值是百分数，原样保留。
 * @param rows - 上游 `data` 数组。
 * @returns 点（升序）或 undefined。
 */
export function parseFundingRatePoints(rows: readonly unknown[]): FundingRatePoint[] | undefined {
  return parsePoints(rows, (record) => {
    const time = timeOf(record['time']);
    const ohlc = ohlcOf(record);
    if (time === undefined || ohlc === undefined) return undefined;
    return { time, ...ohlc };
  });
}

/**
 * 解析 ETF 流量行，并只留最近 `days` 天。
 *
 * `etf_flows[].flow_usd` 缺失是上游真实情况，保留为 `null`（不能当 0 用）。
 * @param rows - 上游 `data` 数组。
 * @param days - 最多保留最近多少天。
 * @returns 点（升序）或 undefined。
 */
export function parseEtfFlowPoints(rows: readonly unknown[], days: number): EtfFlowPoint[] | undefined {
  const points = parsePoints(rows, (record) => {
    const time = timeOf(record['timestamp']);
    const flowUsd = numberOf(record['flow_usd']);
    const priceUsd = numberOf(record['price_usd']);
    if (time === undefined || flowUsd === undefined || priceUsd === undefined) return undefined;
    const rawFlows = record['etf_flows'];
    if (!Array.isArray(rawFlows)) return undefined;
    const etfFlows: EtfFlowBreakdown[] = [];
    for (const raw of rawFlows) {
      const entry = recordOf(raw);
      if (entry === undefined) continue;
      const ticker = entry['etf_ticker'];
      if (typeof ticker !== 'string' || ticker.trim() === '') continue;
      const value = numberOf(entry['flow_usd']);
      etfFlows.push({ ticker: ticker.trim(), flowUsd: value ?? null });
    }
    return { time, flowUsd, priceUsd, etfFlows };
  });
  return points === undefined ? undefined : points.slice(-days);
}
