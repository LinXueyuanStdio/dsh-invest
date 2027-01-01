/**
 * Binance 响应里的通用读取器。
 *
 * 这些函数在核心里原本与其它 venue 共用；本包不能运行期 import 核心(那会把核心
 * 打进产物，宿主里出现第二份注册表)，所以它们是**契约类型 + 纯函数**的本地副本。
 * 只有 `Venue` / `FeedBar` 这些形状来自 `dsh-invest` 的 `import type` —— 类型在
 * 构建期被擦除，产物仍然是零运行期依赖。
 *
 * @module dsh-invest-provider-binance/host/parse
 */

import type { FeedBar, InstrumentFile, Venue } from 'dsh-invest';

/** 裸 `FeedBar`,不依赖核心的导出面。 */
export type Bar = FeedBar;

/** Binance uses the same perpetual endpoints for crypto and traditional assets. */
export function isUsdmPerpetual(contractType: unknown): boolean {
  return contractType === 'PERPETUAL' || contractType === 'TRADIFI_PERPETUAL';
}

/** 把上游的一个数字字段读成有限数。 */
export function optionalNumberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function numberOf(value: unknown, where: string): number {
  const parsed = optionalNumberOf(value);
  if (parsed !== undefined) return parsed;
  throw new Error(`${where} 不是数字:${String(value)}`);
}

/** 上游响应必须是一个数组(一页 K 线)。 */
export function rowsOf(payload: unknown): unknown[][] {
  if (!Array.isArray(payload)) throw new Error('上游响应不是数组。');
  return payload.map((row) => {
    if (!Array.isArray(row)) throw new Error('上游响应的一行不是数组。');
    return row;
  });
}

/** 读一个对象但不报错:可选元数据读不动时只是缺席。 */
export function softRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

/** 交易所给的 tick 字符串/小数位数 → 有限正数。 */
export function positiveOf(value: unknown): number | undefined {
  const parsed = optionalNumberOf(value);
  return parsed !== undefined && parsed > 0 ? parsed : undefined;
}

/** 普通委托的价格和数量规格。MARKET_LOT_SIZE 单独留在执行面，不能覆盖 LOT_SIZE。 */
export function exchangeIncrements(entry: Record<string, unknown>): Pick<InstrumentFile, 'tickSize' | 'stepSize' | 'minQty' | 'minNotional'> {
  const filters = Array.isArray(entry['filters']) ? entry['filters'].map(softRecord) : [];
  const filter = (type: string) => filters.find(row => row?.['filterType'] === type);
  const price = filter('PRICE_FILTER');
  const lot = filter('LOT_SIZE');
  const minimum = filter('NOTIONAL') ?? filter('MIN_NOTIONAL');
  const tickSize = positiveOf(price ? price['tickSize'] : entry['tickSize']);
  const stepSize = positiveOf(lot ? lot['stepSize'] : entry['stepSize']);
  const minQty = positiveOf(lot ? lot['minQty'] : entry['minQty']);
  const minNotional = positiveOf(minimum ? minimum['minNotional'] ?? minimum['notional'] : entry['minNotional']);
  return {
    ...(tickSize !== undefined && { tickSize }),
    ...(stepSize !== undefined && { stepSize }),
    ...(minQty !== undefined && { minQty }),
    ...(minNotional !== undefined && { minNotional }),
  };
}

/** 标的列表里的必填字符串字段。 */
export function symbolText(value: unknown, where: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${where} 不是非空字符串:${String(value)}`);
  }
  return value;
}

/** 上游响应必须是 `{ symbols: [...] }`(Binance 的 `exchangeInfo`)。 */
export function exchangeEntriesOf(payload: unknown): Record<string, unknown>[] {
  if (typeof payload !== 'object' || payload === null) {
    throw new Error('上游响应不是对象。');
  }
  const symbols = (payload as { symbols?: unknown }).symbols;
  if (!Array.isArray(symbols)) throw new Error('上游响应缺 symbols 数组。');
  return symbols.map((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new Error('上游响应的一条标的不是对象。');
    }
    return item as Record<string, unknown>;
  });
}

/** 按开盘时间升序、同一时间只留最后一条。 */
export function normalizeBars(bars: readonly Bar[]): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const bar of bars) byTime.set(bar.time, bar);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** 一个 Binance venue 的工厂入参。 */
export interface BinanceVenueOptions {
  readonly baseUrl: string;
}

export type BinanceVenue = Venue;
