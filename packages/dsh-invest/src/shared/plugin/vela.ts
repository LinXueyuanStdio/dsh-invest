/**
 * Vela 周期写法与规范 `Resolution` 的唯一转换点。
 *
 * Vela 用分钟数/单字母（`'60'` / `'D'`），契约用 `'1h'` / `'1d'`。两套写法只在
 * **客户端边界**出现；核心与插件描述符里不存 Vela 写法。
 *
 * @module dsh-invest/shared/plugin/vela
 */

import type { Resolution } from '../market/time.ts';
import { normalizeResolution } from '../market/time.ts';

const TO_VELA: Partial<Record<Resolution, string>> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '2h': '120',
  '4h': '240',
  '6h': '360',
  '8h': '480',
  '12h': '720',
  '1d': 'D',
  '1w': 'W',
  '1M': 'M',
};

/**
 * 规范频率 → Vela 写法。
 * @param resolution - 规范频率。
 * @returns Vela 写法；逐笔/季/年没有对应写法时 undefined。
 */
export function toVelaInterval(resolution: Resolution): string | undefined {
  return TO_VELA[resolution];
}

/**
 * Vela 写法 → 规范频率。
 * @param interval - Vela 周期或旧写法。
 * @returns 规范频率；不认识时 undefined。
 */
export function fromVelaInterval(interval: string): Resolution | undefined {
  return normalizeResolution(interval);
}
