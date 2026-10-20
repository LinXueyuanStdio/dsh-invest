/**
 * 硬上限的合并规则。
 *
 * 同一个 Run 身上有两套上限:账户自己的(设置 → 交易账户)和策略级的(向导第 ④ 步,
 * 创建 Run 时冻结成 `riskLimitsSnapshot`)。它们是**不同人设的约束** —— 账户级是
 * 「这个账户最多允许多大」,策略级是「这个策略最多做多大」—— 所以谁都不能放宽对方,
 * 生效的是两者里更严的那个。
 *
 * 白名单的空数组含义是「谁也不许」(core:limits 的判定),因此交集就是正确语义;
 * 策略级「留空 = 不额外限制」由调用方先处理(空策略白名单直接沿用账户的那份),
 * 不能塞进这个函数 —— 同一个空数组在两边的意思不一样。
 *
 * @module dsh-invest/shared/trading/limits
 */

import type { RiskLimits } from './types.ts';

/** 两个可选上限取更严的一个;只有一个时就是它。 */
function stricterOptional(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return Math.min(left, right);
}

/**
 * 账户上限 + 策略上限 → 这个 Run 生效的上限。
 *
 * 策略上限是**可选的收紧**：没写就是账户那份；写了但白名单为空表示「不额外限制」，
 * 也沿用账户那份（空数组在账户侧的含义是「谁也不许」，两边语义不同，不能只用一个
 * 空判断了事）。其余字段全部交给 {@link stricterLimits} 取更严的。
 * @param account - 账户硬上限（外包络）。
 * @param strategy - 策略声明的上限；缺省或白名单为空时只收账户那份。
 * @returns 生效上限。
 */
export function applyStrategyLimits(account: RiskLimits, strategy: RiskLimits | undefined): RiskLimits {
  if (strategy === undefined) return account;
  const tightened = strategy.symbolAllowlist.length === 0
    ? { ...strategy, symbolAllowlist: account.symbolAllowlist }
    : strategy;
  return stricterLimits(account, tightened);
}

/**
 * 取两个硬上限里更严的那一份。
 *
 * 数值取 min;`reduceOnlyWhenStale` 取或(任一方要求就要求);白名单取交集。
 * @param left - 一方上限。
 * @param right - 另一方上限。
 * @returns 合并后的新对象(不修改入参)。
 */
export function stricterLimits(left: RiskLimits, right: RiskLimits): RiskLimits {
  const maxLeverage = stricterOptional(left.maxLeverage, right.maxLeverage);
  return {
    maxOrderNotional: Math.min(left.maxOrderNotional, right.maxOrderNotional),
    maxDailyNotional: Math.min(left.maxDailyNotional, right.maxDailyNotional),
    maxDailyOrders: Math.min(left.maxDailyOrders, right.maxDailyOrders),
    maxPositionNotional: Math.min(left.maxPositionNotional, right.maxPositionNotional),
    symbolAllowlist: left.symbolAllowlist.filter((symbol) => right.symbolAllowlist.includes(symbol)),
    ...(maxLeverage === undefined ? {} : { maxLeverage }),
    reduceOnlyWhenStale: left.reduceOnlyWhenStale || right.reduceOnlyWhenStale,
    maxDailyLoss: Math.min(left.maxDailyLoss, right.maxDailyLoss),
    maxDrawdownPct: Math.min(left.maxDrawdownPct, right.maxDrawdownPct),
    pauseAfterConsecutiveLosses: Math.min(left.pauseAfterConsecutiveLosses, right.pauseAfterConsecutiveLosses),
    maxSlippageBps: Math.min(left.maxSlippageBps, right.maxSlippageBps),
  };
}
