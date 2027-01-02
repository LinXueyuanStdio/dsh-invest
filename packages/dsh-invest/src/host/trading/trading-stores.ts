/**
 * 交易集合文件存储：账户全机共享，策略按工作区。
 *
 * 每个文件只能有**一个**实例：`CollectionStore` 按 revision 做 CAS，并缓存
 * 文件身份；同一个路径建两份，会让两边看到不同的 revision，
 * 后写的覆盖先写的。
 *
 * @module dsh-invest/host/trading/trading-stores
 */

import { join } from 'node:path';
import {
  parseAccount,
  parseStrategy,
  type Strategy,
  type TradingAccount,
} from '../../shared/trading/index.ts';
import { createCollectionStore, type CollectionStore } from './collection-store.ts';

/** 工作区可用的账户和策略表。 */
export interface TradingStores {
  readonly accounts: CollectionStore<TradingAccount>;
  readonly strategies: CollectionStore<Strategy>;
}

export interface TradingStoresOptions {
  /** 工作区的 `.dsh/invest` 目录，不是工作区根。 */
  readonly root: string;
  /**
   * 账户集合。账户是全机共享的，由调用方给一份**单例** store；
   * 缺省时才退回工作区 `accounts.json`（测试/独立 runtime）。
   */
  readonly accounts?: CollectionStore<TradingAccount>;
}

/**
 * 造账户集合的单例 store；全局 accounts.json 与测试都走它。
 * @param file - `accounts.json` 的完整路径。
 * @returns 账户集合。
 */
export function createAccountsStore(file: string): CollectionStore<TradingAccount> {
  return createCollectionStore({
    file,
    key: 'accounts',
    parse: parseAccount,
    idOf: (account) => account.id,
  });
}

/**
 * 造一个工作区的交易集合存储。
 * @param options - 工作区目录。
 * @returns 共享的账户和策略表。
 */
export function createTradingStores(options: TradingStoresOptions): TradingStores {
  const { root } = options;
  return {
    accounts: options.accounts ?? createCollectionStore({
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
  };
}
