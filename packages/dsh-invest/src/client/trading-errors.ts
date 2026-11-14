/**
 * 交易错误码 → 界面文案。
 *
 * host 的动作名是稳定的机器契约(`approval-rejected` / `run-active` / `slug-taken`…),
 * 界面不能把它们原样丢给用户。Run 页与运行弹窗都要用同一张表:两处各译一半,同一个
 * 错误就会在两个入口显示成两种东西。
 *
 * @module dsh-invest/client/trading-errors
 */

import type { Translate } from './i18n.ts';

/** host 错误码 → 字典 key。 */
export const ERROR_KEYS: Record<string, string> = {
  'run-active': 'trading.error.runActive',
  'position-open': 'trading.error.positionOpen',
  'attach the strategy to this session first': 'trading.error.strategyUnattached',
  'strategy-unattached': 'trading.error.strategyUnattached',
  'kill switch is latched': 'trading.error.killLatched',
  'run-not-startable': 'trading.error.runTerminal',
  'run-not-running': 'trading.error.runNotRunning',
  'insufficient-position': 'trading.error.insufficientPosition',
  'insufficient-funds': 'trading.error.insufficientFunds',
  'instrument-not-tradable': 'trading.error.instrumentNotTradable',
  'executor-missing': 'trading.error.executorMissing',
  'stale-revision': 'trading.error.staleRevision',
  // 码本身带历史前缀(host 契约),界面文案按通用「未立即成交」翻。
  'binance-order-not-filled': 'trading.error.orderNotFilled',
  'approval-rejected': 'trading.error.approvalRejected',
  'slug-taken': 'trading.error.slugTaken',
  'account-not-in-strategy': 'trading.error.accountNotInStrategy',
  'strategy-has-runs': 'trading.error.strategyHasRuns',
  'max-order-notional': 'trading.error.maxOrder',
  'max-daily-notional': 'trading.error.maxDailyNotional',
  'max-daily-orders': 'trading.error.maxDailyOrders',
  'max-position-notional': 'trading.error.maxPosition',
  'max-daily-loss': 'trading.error.maxDailyLoss',
  'max-drawdown': 'trading.error.maxDrawdown',
  'consecutive-losses': 'trading.error.consecutiveLosses',
  'symbol-not-allowed': 'trading.error.symbolNotAllowed',
  'risk-rule-missing': 'trading.error.riskPolicyMissing',
};

/**
 * 把一次失败折成一句可读的话。
 *
 * 表里没有的错误保留原文:猜一句「操作失败」会把真正的诊断信息埋掉。
 * @param error - 抛出的值(Error 或字符串)。
 * @param t - 翻译函数。
 * @returns 已翻译的错误码,或原文。
 */
export function messageOf(error: unknown, t: Translate): string {
  const raw = error instanceof Error ? error.message : String(error);
  /*
   * 稳定的是 `code`,不是句子:host 可能把 message 写成一句人类可读的话,而 code
   * 仍是 ERROR_KEYS 里的动作名。两者都在时优先 code,否则同一类错误会因为文案
   * 改动而突然不再翻译。
   */
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  /*
   * code 可能是一个**新**动作名(比表更新):此时不能拿「有 code」当「已翻译」,
   * 要继续用 message 走同一张表 —— host 的 kill-switch 码不在表里,但它的 message
   * `kill switch is latched` 在,丢掉这层回退就会把英文原文漏到界面上。
   */
  const coded = typeof code === 'string' && code !== '' ? ERROR_KEYS[code] : undefined;
  const key = coded ?? ERROR_KEYS[raw.trim()];
  return key === undefined ? raw : t(key);
}
