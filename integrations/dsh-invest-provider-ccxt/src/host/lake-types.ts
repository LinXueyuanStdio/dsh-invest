/**
 * 行情湖驱动需要的类型与纯函数副本。
 *
 * 核心的 `BarSource` 契约会通过 `import type` 进来(擦除);但 `bar()` /
 * `TF_MS` 是**值**,不能运行期 import 核心 —— 那会把核心
 * 打进本包产物。它们很短、且被测试钉住,所以这里保留一份本地实现。
 *
 * @module dsh-invest-provider-ccxt/host/lake-types
 */

import type { Bar, Timeframe } from 'dsh-invest';

export type { Bar, Timeframe };

/** 周期毫秒数。 */
export const TF_MS: Readonly<Record<string, number>> = {
  '1m': 60_000,
  '3m': 180_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '2h': 7_200_000,
  '4h': 14_400_000,
  '6h': 21_600_000,
  '8h': 28_800_000,
  '12h': 43_200_000,
  '1d': 86_400_000,
};

/** 有限正毫秒时间戳;非正/非数抛错。核心的 `EpochMs` 是 branded number,这里只做一次断言。 */
function epochMs(value: number): Bar['eventTime'] {
  if (!Number.isFinite(value) || value <= 0) throw new TypeError(`不是合法时间戳:${String(value)}`);
  return Math.floor(value) as unknown as Bar['eventTime'];
}

/** 造一根 Bar。 */
export function bar(
  eventTime: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume?: number,
  amount?: number,
  openInterest?: number,
): Bar {
  return {
    eventTime: epochMs(eventTime),
    open,
    high,
    low,
    close,
    ...(volume === undefined ? {} : { volume }),
    ...(amount === undefined ? {} : { amount }),
    ...(openInterest === undefined ? {} : { openInterest }),
  };
}

export function timeframeMs(timeframe: string): number {
  const ms = TF_MS[timeframe];
  if (ms === undefined) throw new TypeError(`未知周期:${timeframe}`);
  return ms;
}
