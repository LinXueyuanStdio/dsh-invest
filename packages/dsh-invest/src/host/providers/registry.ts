/**
 * provider 注册表。
 *
 * 它只是把通用注册表({@link createRegistry})套上 provider 的语义,但值得单独一层:
 * `plan()` 是**服务层唯一需要的选源动作**,把它放在注册表上,调用方就不需要
 * 自己先 `descriptors()` 再 `planProvider()` —— 那种两步写法会让人有机会只用其中一步。
 *
 * @module dsh-invest/host/providers/registry
 */

import { createRegistry, type Registry } from '../../shared/registry.ts';
import {
  notCoveredError,
  planProvider,
  providerCovers,
  type DataNeed,
  type ProviderDescriptor,
  type ProviderPlan,
} from '../../shared/market/coverage.ts';
import type { DataError } from '../../shared/market/result.ts';
import type { MarketDataProvider } from './types.ts';

/**
 * 注册项。
 *
 * 注册表按 `id` 去重,而 provider 的 id 在 `descriptor` 里 —— 所以这里包一层,
 * 而不是把 id 复制到 provider 上(复制就有两份可能不一致的 id)。
 */
interface ProviderEntry {
  readonly id: string;
  readonly provider: MarketDataProvider;
}

/** provider 注册表。 */
export interface ProviderRegistry {
  /**
   * 注册一个源。
   * @param provider - 源。
   * @returns 撤销函数;同 id 重复注册会**抛**。
   */
  register(provider: MarketDataProvider): () => void;
  /** 全部源(注册顺序 = 选源优先级)。 */
  list(): readonly MarketDataProvider[];
  /** 全部声明(出站给客户端的正是它)。 */
  descriptors(): readonly ProviderDescriptor[];
  /**
   * 为一次需求选源。
   * @param need - 需求。
   * @returns `serve` 或 `missing`(带 `not-covered` 说明)。
   */
  plan(need: DataNeed): ProviderPlan;
  /**
   * 为一次需求选出**可调用的** provider。
   *
   * 与 {@link ProviderRegistry.plan} 的区别只在返回值:`plan` 给的是**声明**
   * (适合出站给客户端看"谁能供数"),`select` 给的是**运行时对象**(适合执行)。
   * 分成两个方法而不是让调用方自己做 id → provider 的二次查找:那次查找要么
   * 引入一个"理论上不可达"的分支,要么把配对关系散到调用方去。
   * @param need - 需求。
   * @returns `serve`(带 provider)或 `missing`(带失败说明)。
   */
  select(need: DataNeed): ProviderSelection;
  /** 订阅注册变化。 */
  subscribe(listener: () => void): () => void;
}

/** `select` 的结论。形状与 `ProviderPlan` 同构,只是 `serve` 带运行时对象。 */
export type ProviderSelection =
  | { readonly kind: 'serve'; readonly provider: MarketDataProvider }
  | { readonly kind: 'missing'; readonly error: DataError };

/**
 * 造一个 provider 注册表。
 * @param warn - 诊断出口(订阅者抛错时走它)。
 * @returns 注册表。
 */
export function createProviderRegistry(warn: (message: string) => void): ProviderRegistry {
  const registry: Registry<ProviderEntry> = createRegistry<ProviderEntry>('provider', warn);
  return {
    register: (provider) => registry.register({ id: provider.descriptor.id, provider }),
    list: () => registry.list().map((entry) => entry.provider),
    descriptors: () => registry.list().map((entry) => entry.provider.descriptor),
    plan: (need) => planProvider(registry.list().map((entry) => entry.provider.descriptor), need),
    select: (need) => {
      // 用 `providerCovers` 直接在"provider 对"上选,而不是先 `plan()` 拿到 id
      // 再回头查一次 —— 后者会多出一个"理论上查不到"的分支,而那种分支要么不可达
      // (覆盖率永远到不了),要么真的可达(那就说明选源与查找用了两份不同的判据)。
      const chosen = registry.list().find((entry) => providerCovers(entry.provider.descriptor, need));
      return chosen === undefined
        ? { kind: 'missing', error: notCoveredError(need) }
        : { kind: 'serve', provider: chosen.provider };
    },
    subscribe: (listener) => registry.subscribe(listener),
  };
}
