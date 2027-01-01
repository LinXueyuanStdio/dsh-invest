import type { ComposedAccount } from 'dsh-invest-executor-session-format';
import type { TradingAccount } from '../../shared/trading/index.ts';

/** 没写起始现金时沿用 paper 的纸面默认值；live/testnet 的现金读交易所账户。 */
export const PAPER_DEFAULT_INITIAL_CASH = 10_000;

/**
 * header 的 account → paper 账户卡。
 *
 * 出生事实只有 header 里有：`initialCash`/`leverage` 挂在 account 上。缺省起始现金是
 * 10_000（与纸面默认值一致），而杠杆**不编**：
 * 现货账户没有杠杆这回事，写一个默认倍数会让界面与下单行为都假装它是衍生品。
 */
export function paperTradingAccountOf(entry: ComposedAccount): TradingAccount {
  // 账户设置只决定新开仓，已有仓位从各自的账本恢复。
  return {
    id: entry.accountId,
    label: `${entry.pluginId}/${entry.kind} paper`,
    executorId: entry.executorId,
    mode: 'paper',
    defaultRiskRuleId: 'full-access',
    createdAt: 0,
    updatedAt: 0,
    balance: entry.initialCash ?? PAPER_DEFAULT_INITIAL_CASH,
    ...(entry.marginMode === undefined ? {} : { marginMode: entry.marginMode }),
    ...(entry.leverage === undefined ? {} : { leverage: entry.leverage }),
  };
}

/** 重启后用最后一次明确的账户设置覆盖初值；其他账户和持仓模式事件不改保证金模式。 */
export function paperMarginModes(events: readonly { type: string; data: unknown }[]) {
  const modes = new Map<string, 'cross' | 'isolated'>();
  for (const event of events) {
    if (event.type !== 'account/config' || !event.data || typeof event.data !== 'object') continue;
    const data = event.data as Record<string, unknown>;
    const id = data['accountId'];
    const mode = data['marginMode'];
    if (typeof id === 'string' && (mode === 'cross' || mode === 'isolated')) modes.set(id, mode);
  }
  return modes;
}
