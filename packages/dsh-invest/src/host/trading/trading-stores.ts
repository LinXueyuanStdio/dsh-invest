/**
 * 工作区的账户/策略/归因文件存储。
 *
 * 这三种文件只能有**一个**实例：`CollectionStore` 按 revision 做 CAS，并缓存
 * 文件身份；v1 runtime 与 v2 装配各建一份，会让两边看到不同的 revision，
 * 后写的覆盖先写的。
 *
 * @module dsh-invest/host/trading/trading-stores
 */

import { join } from 'node:path';
import {
  allocationKey,
  parseAccount,
  parseAllocation,
  parseStrategy,
  type Allocation,
  type Strategy,
  type TradingAccount,
} from '../../shared/trading/index.ts';
import { createCollectionStore, type CollectionStore } from './collection-store.ts';

/** 一个工作区的三张交易集合表。 */
export interface TradingStores {
  readonly accounts: CollectionStore<TradingAccount>;
  readonly strategies: CollectionStore<Strategy>;
  readonly allocations: CollectionStore<Allocation>;
}

export interface TradingStoresOptions {
  /** 工作区的 `.dsh/invest` 目录，不是工作区根。 */
  readonly root: string;
}

/**
 * 造一个工作区的交易集合存储。
 * @param options - 工作区目录。
 * @returns 三张共享的表。
 */
export function createTradingStores(options: TradingStoresOptions): TradingStores {
  const { root } = options;
  return {
    accounts: createCollectionStore({
      file: join(root, 'accounts.json'),
      key: 'accounts',
      parse: parseAccount,
      idOf: (account) => account.id,
    }),
    strategies: createCollectionStore({
      file: join(root, 'strategies.json'),
      key: 'strategies',
      parse: parseStrategy,
      idOf: (strategy) => strategy.id,
    }),
    allocations: createCollectionStore<Allocation>({
      file: join(root, 'allocations.json'),
      key: 'allocations',
      parse: parseAllocation,
      idOf: allocationKey,
    }),
  };
}
