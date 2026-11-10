/**
 * 注册运行时：`ctx.invest` 的实现。
 *
 * 一次注册是一个**事务**：整批 manifest 先校验、再投影，最后才逐条写进目标注册表；
 * 任何一步失败都回滚已经写入的条目。这样 provider 不会留下「半残源」。
 *
 * `replace` 在 `investSources` 上没有原子 API，所以顺序是「先校验 + 投影、再撤旧、
 * 再写新」；写新失败时把旧投影写回去。非法候选根本走不到撤旧那一步。
 *
 * 运行时是普通对象（不是 Cordis `Service`）：核心用 `ctx.provide('invest', runtime)`
 * 提供它，provider 的 `ctx.inject(['invest'])` 等待它。provider 侧的 `InvestSeam`
 * 刻意去掉 `stats` / `dispose`，注册面不该暴露「关掉自己」的能力。
 *
 * @module dsh-invest/host/invest/runtime
 */

import { InvestError } from '../../shared/invest/errors.ts';
import type { MarketKey } from '../../shared/invest/identity.ts';
import type { VenueManifest } from '../../shared/invest/manifest.ts';
import { projectVenueInfo, type VenueInfo } from '../../shared/invest/projection.ts';
import { validateManifest, type ValidatedManifest } from '../../shared/invest/validation.ts';
import type { SourceRegistration } from '../sources/registry.ts';
import { projectSource } from './project.ts';

/** 每个切面已注册的数量。 */
export interface InvestStats {
  readonly venues: number;
  readonly facets: {
    readonly catalog: number;
    readonly history: number;
  };
}

/** 一条注册的句柄：调用即撤销；`replace` 原子换一份 manifest。 */
export interface VenueHandle {
  (): void;
  replace(manifest: VenueManifest): void;
}

/** 注册运行时。 */
export interface InvestRuntime {
  /** 注册一份 manifest。 */
  provideVenue(manifest: VenueManifest): VenueHandle;
  /** 注册一批；整批成功或整批失败。 */
  provideVenues(manifests: readonly VenueManifest[]): () => void;
  /** 当前注册的只读投影。 */
  venues(): readonly VenueInfo[];
  /** 诊断计数。 */
  stats(): InvestStats;
  /** 单调不减的能力清单；provider 用 `includes()` 探测。 */
  readonly features: readonly string[];
  /** 撤销全部注册（核心 fiber 卸载时调用）。 */
  dispose(): void;
}

/** provider 能看到的注册面。 */
export type InvestSeam = Pick<InvestRuntime, 'provideVenue' | 'provideVenues' | 'venues' | 'features'>;

/** provider 的上下文切面（静态 `inject = ['invest']`）。 */
export interface InvestHostCtx {
  readonly invest: InvestSeam;
  effect(fn: () => (() => void) | void, label?: string): unknown;
}

/** 目标注册表：只需 `register`。 */
export interface InvestTargets {
  register(source: SourceRegistration): () => void;
}

/** 构造参数。 */
export interface InvestRuntimeOptions {
  readonly targets: InvestTargets;
  /** 诊断出口；清理失败走它，绝不从清理里抛。 */
  readonly warn: (message: string) => void;
}

/** 一条已注册的条目。 */
interface Entry {
  readonly manifest: VenueManifest;
  readonly marketKeys: readonly MarketKey[];
  readonly source: SourceRegistration;
  readonly dispose: () => void;
}

const FEATURES = Object.freeze([
  'manifest',
  'provideVenue',
  'provideVenues',
  'catalog',
  'history',
] as const);

/** 把错误消息统一成一行。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 造一个注册运行时。
 * @param options - 目标注册表与诊断出口。
 * @returns 运行时。
 */
export function createInvestRuntime(options: InvestRuntimeOptions): InvestRuntime {
  const { targets, warn } = options;
  const entries = new Map<string, Entry>();
  let disposed = false;

  const assertActive = (): void => {
    if (disposed) throw new InvestError('invest 注册面已经释放', 'registration-disposed');
  };

  const removeEntry = (entry: Entry): void => {
    if (entries.get(entry.manifest.id) === entry) entries.delete(entry.manifest.id);
    try {
      entry.dispose();
    } catch (error) {
      warn(`[invest] 撤销 venue ${entry.manifest.id} 的注册失败(已忽略):${describeError(error)}`);
    }
  };

  const commit = (manifests: readonly VenueManifest[]): Entry[] => {
    assertActive();
    const known = [...entries.values()].map((entry) => ({
      id: entry.manifest.id,
      markets: entry.marketKeys,
    }));
    const validated: ValidatedManifest[] = [];
    for (const manifest of manifests) {
      const one = validateManifest(manifest, known);
      known.push({ id: one.manifest.id, markets: one.marketKeys });
      validated.push(one);
    }
    // 校验与投影都在写入之前：任何一步抛错都不会留下半批。
    const projected = validated.map((one) => projectSource(one.manifest));

    const created: Entry[] = [];
    try {
      for (let i = 0; i < validated.length; i += 1) {
        const one = validated[i]!;
        const source = projected[i]!;
        const dispose = targets.register(source);
        created.push({ manifest: one.manifest, marketKeys: one.marketKeys, source, dispose });
      }
    } catch (error) {
      for (const entry of created.reverse()) {
        try {
          entry.dispose();
        } catch (cleanup) {
          warn(`[invest] 回滚 venue ${entry.manifest.id} 失败(已忽略):${describeError(cleanup)}`);
        }
      }
      throw error;
    }
    for (const entry of created) entries.set(entry.manifest.id, entry);
    return created;
  };

  const batchDisposer = (created: readonly Entry[]): (() => void) => {
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      for (const entry of [...created].reverse()) removeEntry(entry);
    };
  };

  return {
    provideVenues(manifests) {
      if (manifests.length === 0) return () => {};
      return batchDisposer(commit(manifests));
    },

    provideVenue(manifest) {
      const [entry] = commit([manifest]);
      if (entry === undefined) throw new InvestError('未注册任何 venue', 'invalid-manifest');
      let current = entry;

      const handle = ((): void => {
        removeEntry(current);
      }) as VenueHandle;

      handle.replace = (next) => {
        assertActive();
        if (entries.get(current.manifest.id) !== current) {
          throw new InvestError(`venue ${current.manifest.id} 的注册已经撤销`, 'registration-disposed');
        }
        if (next.id !== current.manifest.id) {
          throw new InvestError(
            `replace 不允许改 venue id（${current.manifest.id} → ${next.id}）`,
            'invalid-manifest',
          );
        }
        const known = [...entries.values()]
          .filter((one) => one !== current)
          .map((one) => ({ id: one.manifest.id, markets: one.marketKeys }));
        const validated = validateManifest(next, known);
        const source = projectSource(validated.manifest);

        // 旧条目先撤销，再写新的；写新失败则把旧投影写回去。
        const previous = current;
        entries.delete(previous.manifest.id);
        try {
          previous.dispose();
        } catch (error) {
          warn(`[invest] replace 撤销旧 venue ${previous.manifest.id} 失败(已忽略):${describeError(error)}`);
        }
        let dispose: () => void;
        try {
          dispose = targets.register(source);
        } catch (error) {
          const restored = projectSource(previous.manifest);
          try {
            const restoredDispose = targets.register(restored);
            current = {
              manifest: previous.manifest,
              marketKeys: previous.marketKeys,
              source: restored,
              dispose: restoredDispose,
            };
            entries.set(current.manifest.id, current);
          } catch (restoreError) {
            warn(`[invest] replace 回滚 venue ${previous.manifest.id} 失败(该 venue 已缺席):${describeError(restoreError)}`);
          }
          throw error;
        }
        current = {
          manifest: validated.manifest,
          marketKeys: validated.marketKeys,
          source,
          dispose,
        };
        entries.set(current.manifest.id, current);
      };

      return handle;
    },

    venues() {
      return [...entries.values()].map((entry) => projectVenueInfo(entry.manifest));
    },

    stats() {
      let catalog = 0;
      let history = 0;
      for (const entry of entries.values()) {
        if (entry.manifest.facets.catalog !== undefined) catalog += 1;
        if (entry.manifest.facets.history !== undefined) history += 1;
      }
      return { venues: entries.size, facets: { catalog, history } };
    },

    features: FEATURES,

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of [...entries.values()].reverse()) {
        try {
          entry.dispose();
        } catch (error) {
          warn(`[invest] 释放 venue ${entry.manifest.id} 失败(已忽略):${describeError(error)}`);
        }
      }
      entries.clear();
    },
  };
}
