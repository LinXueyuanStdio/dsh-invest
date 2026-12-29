/**
 * 粗市场声明与精确市场键的匹配。
 *
 * 发现阶段读不到市场表，只能声明 `future-usdt` / `option-usdt` / `linear-unknown`
 * 这类粗键；驱动可以把带 margin / settle / expiry 的精确键写进名录（ccxt 当前仍写
 * 粗键，精确键留给核心迁移后的驱动）。核心按粗键读名录时必须认这条映射，否则
 * 「有市场却一条名录都没有」。
 *
 * 规则：精确相等；`spot` 只认自己；族声明服务整族；`<family>-<settle>` 只服务同结算币；
 * `<family>-unknown` 服务水平未知的结算币。带明确结算币的声明不替别的结算币兜底。
 *
 * @module dsh-invest/shared/lake/market-type
 */

import { marketOfKey } from '../invest/identity.ts';

/** 驱动按原有顺序选择落盘键。粗声明只用于覆盖匹配，不可反推合约条款。 */
export function servedMarketTypeOf(actual: string, advertised: readonly string[]): string | undefined {
  if (advertised.includes(actual)) return actual;
  const identity = marketOfKey(actual);
  if (!identity?.contract) {
    // 名录本身可能按发现阶段的粗键落盘。族查询仍能找回这些行。
    const coarse = /^(future|option)-[^-]+$/.exec(actual)?.[1];
    return coarse && advertised.includes(coarse) ? coarse : undefined;
  }
  const family = identity.family === 'perp' ? identity.contract.margin : identity.family;
  if (advertised.includes(family)) return family;
  const settled = family + '-' + identity.contract.settle.toLowerCase();
  if (advertised.includes(settled)) return settled;
  const wildcard = family + '-unknown';
  return advertised.includes(wildcard) ? wildcard : undefined;
}

/**
 * 粗声明 `declared` 是否服务精确实际键 `actual`。
 * @param declared - 发现阶段声明的粗市场键。
 * @param actual - 驱动从真实市场表算出的精确键。
 * @returns 匹配时为 true。
 */
export function marketTypeMatches(declared: string, actual: string): boolean {
  return servedMarketTypeOf(actual, [declared]) !== undefined;
}
