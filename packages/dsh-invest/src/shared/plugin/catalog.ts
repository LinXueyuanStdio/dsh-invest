/**
 * 目录：六个面按 `VenueId` join 成一份快照。
 *
 * 客户端不再自己拼「设置里的源 + `/sources` 的源 + 交易所派生源」；所有消费者
 * 读同一份 `PluginCatalog`。wire 就是这个形状，没有第二份投影。
 *
 * @module dsh-invest/shared/plugin/catalog
 */

import type { EngineDescriptor } from './engine.ts';
import type { ExchangeDescriptor } from './exchange.ts';
import type { ExecutorDescriptor } from './executor.ts';
import type { LakeDescriptor } from './lake.ts';
import type { Facet } from './atom.ts';
import type { SourceDescriptor } from './source.ts';

/** 目录条目的来源。 */
export type OriginKind = 'builtin' | 'plugin' | 'user';

/** 一条目录条目。 */
export interface CatalogEntry<D extends { readonly id: string }> {
  readonly descriptor: D;
  readonly origin: OriginKind;
  readonly enabled: boolean;
}

/** 一份完整的插件目录。派生源不在这里：它们是设置里的 `SourceConfig`。 */
export interface PluginCatalog {
  readonly revision: number;
  readonly sources: readonly CatalogEntry<SourceDescriptor>[];
  readonly lake: readonly CatalogEntry<LakeDescriptor>[];
  readonly exchanges: readonly CatalogEntry<ExchangeDescriptor>[];
  readonly executors: readonly CatalogEntry<ExecutorDescriptor>[];
  readonly engines: readonly CatalogEntry<EngineDescriptor>[];
}

/** 注册表的 disposer。 */
export type Disposer = () => void;

/**
 * 六个面共用的注册表原语。
 *
 * 实现复用 `shared/registry.ts` 的三条纪律：同 id 拒绝、disposer 身份检查、
 * 通知逐 listener 隔离；再加一个 `revision()` 供缓存签名。
 */
/** 六个面共用的注册表：存 `Facet`，wire 只取 `descriptor`。 */
export interface FacetRegistry<F extends Facet<{ readonly id: string }, unknown>> {
  register(facet: F): Disposer;
  get(id: F['descriptor']['id']): F | undefined;
  list(): readonly F[];
  descriptors(): readonly F['descriptor'][];
  subscribe(listener: () => void): Disposer;
  revision(): number;
}
