/**
 * 内置 paper 执行器：确定性、无 IO、立即成交。
 *
 * 它只做“本地撮合”这一件事：限价单按 `limitPrice` 成交，买卖更新现金与持仓。
 * 重复的 `clientOrderId` 返回第一次的成交，不产生第二笔。
 *
 * @module dsh-invest/host/trading/paper
 */

import type { OrderIntent, TradingAccount } from '../../shared/trading/index.ts';

/** 一笔成交。 */
export interface PaperFill {
  readonly clientOrderId: string;
  readonly accountId: string;
  readonly instrumentId: string;
  readonly side: 'buy' | 'sell';
  readonly qty: number;
  readonly price: number;
  readonly notional: number;
  readonly at: number;
}

/** 持仓。 */
export interface PaperPosition {
  readonly instrumentId: string;
  readonly qty: number;
  readonly avgPrice: number;
}

/** 执行器。 */
export interface PaperExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<PaperFill>;
  cancel(clientOrderId: string): Promise<boolean>;
  positions(accountId: string): readonly PaperPosition[];
  cash(accountId: string): number;
  reset(accountId: string, cash: number): void;
}

/** 构造参数。 */
export interface PaperExecutorOptions {
  readonly now?: () => number;
}

/**
 * 造一个 paper 执行器。
 * @param options - 时钟（测试可注入）。
 * @returns 执行器。
 */
export function createPaperExecutor(options: PaperExecutorOptions = {}): PaperExecutor {
  const now = options.now ?? (() => Date.now());
  const fills = new Map<string, PaperFill>();
  const cash = new Map<string, number>();
  const positions = new Map<string, Map<string, PaperPosition>>();

  const cashOf = (account: TradingAccount): number => {
    const existing = cash.get(account.id);
    if (existing !== undefined) return existing;
    const initial = account.balance ?? 10_000;
    cash.set(account.id, initial);
    return initial;
  };

  const positionsOf = (accountId: string): Map<string, PaperPosition> => {
    let map = positions.get(accountId);
    if (map === undefined) {
      map = new Map();
      positions.set(accountId, map);
    }
    return map;
  };

  return {
    async place(intent, account) {
      const existing = fills.get(intent.clientOrderId);
      if (existing !== undefined) return existing;
      if (!account.limits.symbolAllowlist.includes(intent.instrumentId)) {
        throw new Error('instrument-not-tradable');
      }
      const notional = intent.qty * intent.limitPrice;
      const before = cashOf(account);
      if (intent.side === 'buy' && notional > before) throw new Error('insufficient-funds');
      const map = positionsOf(account.id);
      const current = map.get(intent.instrumentId);
      if (intent.side === 'sell' && (current === undefined || current.qty < intent.qty)) {
        throw new Error('insufficient-position');
      }
      const fill: PaperFill = {
        clientOrderId: intent.clientOrderId,
        accountId: account.id,
        instrumentId: intent.instrumentId,
        side: intent.side,
        qty: intent.qty,
        price: intent.limitPrice,
        notional,
        at: now(),
      };
      fills.set(intent.clientOrderId, fill);
      cash.set(account.id, intent.side === 'buy' ? before - notional : before + notional);
      if (intent.side === 'buy') {
        const qty = (current?.qty ?? 0) + intent.qty;
        const avgPrice = current === undefined
          ? intent.limitPrice
          : (current.qty * current.avgPrice + notional) / qty;
        map.set(intent.instrumentId, { instrumentId: intent.instrumentId, qty, avgPrice });
      } else {
        const qty = (current?.qty ?? 0) - intent.qty;
        if (qty === 0) map.delete(intent.instrumentId);
        else if (current !== undefined) map.set(intent.instrumentId, { ...current, qty });
      }
      return fill;
    },

    async cancel() {
      // paper 立即成交，没有挂单可撤；这里返回 false 而不是假装撤掉一笔成交。
      return false;
    },

    positions(accountId) {
      return [...positionsOf(accountId).values()];
    },

    cash(accountId) {
      const value = cash.get(accountId);
      if (value !== undefined) return value;
      cash.set(accountId, 10_000);
      return 10_000;
    },

    reset(accountId, amount) {
      cash.set(accountId, amount);
      positions.delete(accountId);
      for (const [id, fill] of fills) {
        if (fill.accountId === accountId) fills.delete(id);
      }
    },
  };
}
