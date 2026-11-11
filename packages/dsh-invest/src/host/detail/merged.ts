/**
 * 详情 provider 的合并视图：直接注册表 + manifest 投影。
 *
 * 迁移期两条路并存：旧插件仍 `register()` 进直接表，迁移后的 manifest 由
 * `investRuntime.detailProviders()` 投影出来。消费者只读合并视图，所以「新注册」
 * 与「旧注册」不会各说各话。
 *
 * @module dsh-invest/host/detail/merged
 */

import {
  DETAIL_SECTIONS,
  type DetailProvider,
  type DetailProviderInfo,
  type DetailQuery,
  type InvestDetailsRegistry,
} from '../../shared/detail.ts';

/** 构造参数。 */
export interface MergedDetailOptions {
  /** 旧插件直接注册的表。 */
  readonly direct: InvestDetailsRegistry;
  /** manifest 投影出来的 provider（每次读时现取）。 */
  readonly extra: () => readonly DetailProvider[];
  /** manifest 侧的版本号；replace 同 id 时签名也要变。 */
  readonly extraRevision?: () => number;
}

/** 一个 provider 的 wire 投影。 */
function infoOf(provider: DetailProvider): DetailProviderInfo {
  return {
    id: provider.id,
    label: provider.label,
    sections: DETAIL_SECTIONS.filter((section) => typeof provider[section] === 'function'),
    priority: provider.priority ?? 100,
  };
}

/**
 * 造合并详情注册表。
 * @param options - 直接表与 manifest 投影。
 * @returns 与原注册表同形的接口。
 */
export function createMergedDetailRegistry(options: MergedDetailOptions): InvestDetailsRegistry {
  const { direct, extra, extraRevision } = options;

  /** manifest 侧的 provider；同 id 直接报错，避免静默覆盖。 */
  const extras = (): readonly DetailProvider[] => {
    const list = extra();
    const seen = new Set<string>();
    for (const provider of list) {
      if (seen.has(provider.id)) {
        throw new Error(`详情 provider id '${provider.id}' 在 manifest 投影里重复`);
      }
      seen.add(provider.id);
    }
    return list;
  };

  return {
    register(provider) {
      return direct.register(provider);
    },

    list() {
      const merged = new Map<string, DetailProviderInfo>();
      for (const info of direct.list()) merged.set(info.id, info);
      for (const provider of extras()) {
        const info = infoOf(provider);
        if (merged.has(info.id)) {
          throw new Error(`详情 provider id '${info.id}' 同时来自直接注册与 manifest`);
        }
        merged.set(info.id, info);
      }
      return [...merged.values()];
    },

    providers(query) {
      const candidates = [
        ...direct.providers(query),
        ...extras().filter((provider) => {
          try {
            return provider.accepts(query);
          } catch {
            return false;
          }
        }),
      ];
      const seen = new Set<string>();
      for (const provider of candidates) {
        if (seen.has(provider.id)) {
          throw new Error(`详情 provider id '${provider.id}' 同时匹配多个来源`);
        }
        seen.add(provider.id);
      }
      // 稳定排序：priority 小的先；同 priority 保持来源顺序。
      return candidates
        .map((provider, index) => ({ provider, index }))
        .sort((left, right) => (left.provider.priority ?? 100) - (right.provider.priority ?? 100)
          || left.index - right.index)
        .map((one) => one.provider);
    },

    signature() {
      const revision = extraRevision === undefined ? '' : `|${extraRevision()}`;
      return `${direct.signature()}${revision}`;
    },
  };
}
