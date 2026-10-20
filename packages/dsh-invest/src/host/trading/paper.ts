/**
 * 内置 paper 执行器：确定性、无 IO、立即成交。
 *
 * 它只做“本地撮合”这一件事：限价单按 `limitPrice` 成交，买卖更新现金与持仓。
 * 重复的 `clientOrderId` 返回第一次的成交，不产生第二笔。
 *
 * @module dsh-invest/host/trading/paper
 */

import { orderPrice } from '../../shared/trading/index.ts';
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

/** 账户的 paper 状态（现金、持仓、成交）。 */
export interface PaperAccountSnapshot {
  readonly accountId: string;
  readonly cash: number;
  readonly positions: readonly PaperPosition[];
  readonly fills: readonly PaperFill[];
}

/** paper 全量快照。 */
export interface PaperSnapshot {
  readonly schemaVersion: 1;
  readonly accounts: readonly PaperAccountSnapshot[];
}

/** 执行器。 */
export interface PaperExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<PaperFill>;
  cancel(clientOrderId: string): Promise<boolean>;
  positions(accountId: string): readonly PaperPosition[];
  cash(accountId: string, initial?: number): number;
  reset(accountId: string, cash: number): void;
  forget(accountId: string): void;
  snapshot(): PaperSnapshot;
  restore(value: unknown): void;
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

  const accountsOf = (): string[] => {
    const ids = new Set<string>([...cash.keys(), ...positions.keys()]);
    for (const fill of fills.values()) ids.add(fill.accountId);
    return [...ids];
  };

  const assertSnapshot = (value: unknown): PaperSnapshot => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('paper snapshot corrupt');
    const record = value as Record<string, unknown>;
    if (record['schemaVersion'] !== 1 || !Array.isArray(record['accounts'])) throw new Error('paper snapshot corrupt');
    const accounts: PaperAccountSnapshot[] = [];
    for (const item of record['accounts']) {
      if (typeof item !== 'object' || item === null) throw new Error('paper snapshot corrupt');
      const entry = item as Record<string, unknown>;
      if (typeof entry['accountId'] !== 'string' || typeof entry['cash'] !== 'number' || !Number.isFinite(entry['cash'])) {
        throw new Error('paper snapshot corrupt');
      }
      if (!Array.isArray(entry['positions']) || !Array.isArray(entry['fills'])) throw new Error('paper snapshot corrupt');
      const positions: PaperPosition[] = [];
      for (const position of entry['positions']) {
        if (typeof position !== 'object' || position === null) throw new Error('paper snapshot corrupt');
        const p = position as Record<string, unknown>;
        if (typeof p['instrumentId'] !== 'string' || typeof p['qty'] !== 'number' || typeof p['avgPrice'] !== 'number'
          || !Number.isFinite(p['qty']) || !Number.isFinite(p['avgPrice']) || p['qty'] < 0) throw new Error('paper snapshot corrupt');
        positions.push({ instrumentId: p['instrumentId'], qty: p['qty'], avgPrice: p['avgPrice'] });
      }
      const entryFills: PaperFill[] = [];
      for (const fill of entry['fills']) {
        if (typeof fill !== 'object' || fill === null) throw new Error('paper snapshot corrupt');
        const f = fill as Record<string, unknown>;
        if (typeof f['clientOrderId'] !== 'string' || typeof f['accountId'] !== 'string' || typeof f['instrumentId'] !== 'string'
          || (f['side'] !== 'buy' && f['side'] !== 'sell') || typeof f['qty'] !== 'number' || typeof f['price'] !== 'number'
          || typeof f['notional'] !== 'number' || typeof f['at'] !== 'number') throw new Error('paper snapshot corrupt');
        entryFills.push({ clientOrderId: f['clientOrderId'], accountId: f['accountId'], instrumentId: f['instrumentId'], side: f['side'], qty: f['qty'], price: f['price'], notional: f['notional'], at: f['at'] });
      }
      accounts.push({ accountId: entry['accountId'], cash: entry['cash'], positions, fills: entryFills });
    }
    return { schemaVersion: 1, accounts };
  };

  return {
    async place(intent, account) {
      const existing = fills.get(intent.clientOrderId);
      if (existing !== undefined) return existing;
      if (!account.limits.symbolAllowlist.includes(intent.instrumentId)) {
        throw new Error('instrument-not-tradable');
      }
      const price = orderPrice(intent);
      const notional = intent.qty * price;
      const before = cashOf(account);
      if (intent.side === 'buy' && notional > before) throw new Error('insufficient-funds');
      const map = positionsOf(account.id);
      const current = map.get(intent.instrumentId);
      if (intent.reduceOnly === true && intent.side === 'buy') throw new Error('reduce-only-no-short');
      if (intent.side === 'sell' && (current === undefined || current.qty < intent.qty)) {
        throw new Error('insufficient-position');
      }
      const fill: PaperFill = {
        clientOrderId: intent.clientOrderId,
        accountId: account.id,
        instrumentId: intent.instrumentId,
        side: intent.side,
        qty: intent.qty,
        price,
        notional,
        at: now(),
      };
      fills.set(intent.clientOrderId, fill);
      cash.set(account.id, intent.side === 'buy' ? before - notional : before + notional);
      if (intent.side === 'buy') {
        const qty = (current?.qty ?? 0) + intent.qty;
        const avgPrice = current === undefined
          ? price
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

    cash(accountId, initial = 10_000) {
      const value = cash.get(accountId);
      if (value !== undefined) return value;
      cash.set(accountId, initial);
      return initial;
    },

    forget(accountId) {
      cash.delete(accountId);
      positions.delete(accountId);
      for (const [id, fill] of fills) {
        if (fill.accountId === accountId) fills.delete(id);
      }
    },

    snapshot() {
      return {
        schemaVersion: 1,
        accounts: accountsOf().map((accountId) => ({
          accountId,
          cash: cash.get(accountId) ?? 0,
          positions: [...(positions.get(accountId)?.values() ?? [])],
          fills: [...fills.values()].filter((fill) => fill.accountId === accountId),
        })),
      };
    },

    restore(value) {
      const next = assertSnapshot(value);
      cash.clear();
      positions.clear();
      fills.clear();
      for (const account of next.accounts) {
        cash.set(account.accountId, account.cash);
        if (account.positions.length > 0) {
          positions.set(account.accountId, new Map(account.positions.map((position) => [position.instrumentId, position])));
        }
        for (const fill of account.fills) {
          if (fills.has(fill.clientOrderId)) throw new Error('paper snapshot corrupt');
          fills.set(fill.clientOrderId, fill);
        }
      }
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
