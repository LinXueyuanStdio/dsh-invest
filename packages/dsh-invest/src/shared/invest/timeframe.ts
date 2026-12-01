/**
 * 周期翻译：契约层 `Resolution` ⇄ Vela 写法。
 *
 * 内部只有一个周期词汇 —— 契约层的 {@link Resolution}（`'1m'` / `'60m'` /
 * `'1d'` / `'1w'` / `'1M'`）。Vela 的写法（分钟数 `'60'`、`'D'` / `'W'` / `'M'`）
 * 只存在于图表边界；这份映射是唯一的翻译处，不做后缀解析、不猜近似档位。
 *
 * `'1m'` 与 `'1M'` 的大小写是刻意的：把它们归一化会让「一个月」和「一分钟」
 * 在某个忘记转换的地方互换（见 `shared/market/time.ts` 的注释）。
 *
 * @module dsh-invest/shared/invest/timeframe
 */

import type { Resolution } from '../market/time.ts';

/** 契约层周期。`Timeframe` 只是 `Resolution` 的本模块别名。 */
export type Timeframe = Resolution;

/** 契约层 → Vela。只列两边都确有的档位。 */
const TO_VELA: Readonly<Record<string, string>> = Object.freeze({
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '60m': '60',
  '2h': '120',
  '4h': '240',
  '6h': '360',
  '8h': '480',
  '12h': '720',
  '1d': 'D',
  '1w': 'W',
  '1M': 'M',
});

/** Vela → 契约层（{@link TO_VELA} 的反表）。 */
const FROM_VELA: Readonly<Record<string, Timeframe>> = Object.freeze(
  Object.fromEntries(Object.entries(TO_VELA).map(([timeframe, vela]) => [vela, timeframe as Timeframe])),
);

/** 全部 Vela 周期写法，从细到粗（与 {@link TO_VELA} 同一份真源）。 */
export const VELA_TIMEFRAMES: readonly string[] = Object.freeze(Object.values(TO_VELA));

/**
 * 契约层周期 → Vela 写法。
 * @param tf - 契约层周期。
 * @returns Vela 写法；没有对应档位时 undefined（调用方回退/报 not-covered）。
 */
export function velaTimeframe(tf: Timeframe): string | undefined {
  return TO_VELA[tf];
}

/**
 * Vela 写法 → 契约层周期。
 * @param vela - Vela 的周期写法（大小写敏感）。
 * @returns 契约层周期；不认识时 undefined。
 */
export function timeframeOfVela(vela: string): Timeframe | undefined {
  return FROM_VELA[vela];
}
