/**
 * 数据源注册表(内置源 + 插件源,只承载元数据)。
 *
 * 架构位置见 `docs/mvp/phase2-full-duplex.md` 的 `investSources`。这一版先让
 * 设置页与动态分组**看得见**有哪些源、哪些源可动态选股;取数适配器由各源
 * 自己实现,注册表里不伪造一个「点了就能取数」的假开关。
 *
 * @module dsh-invest/host/sources/registry
 */

import type { PluginSourceInfo } from '../../shared/sources.ts';

/** 注册表面;插件通过 `ctx.investSources` 拿到它。 */
export interface InvestSourcesRegistry {
  /**
   * 注册一个数据源元数据;返回幂等 disposer。
   * @param source - 展示信息。
   * @returns 撤销注册。
   */
  register(source: PluginSourceInfo): () => void;
  /** 当前注册的条目(快照)。 */
  list(): readonly PluginSourceInfo[];
}

/** 造一个注册表。 */
export function createSourceRegistry(): InvestSourcesRegistry {
  const entries = new Map<string, PluginSourceInfo>();
  return {
    register(source) {
      if (source.id.trim() === '') throw new Error('数据源 id 不能为空');
      if (entries.has(source.id)) throw new Error(`数据源 ${source.id} 已经注册`);
      const entry: PluginSourceInfo = {
        id: source.id,
        label: source.label.trim() === '' ? source.id : source.label,
        ...(source.description === undefined || source.description.trim() === ''
          ? {}
          : { description: source.description }),
        ...(source.builtin === true ? { builtin: true } : {}),
        ...(source.dynamicScreen === true ? { dynamicScreen: true } : {}),
        ...(source.assetClass === undefined ? {} : { assetClass: source.assetClass }),
        ...(source.marketType === undefined ? {} : { marketType: source.marketType }),
        ...(source.order === undefined ? {} : { order: source.order }),
      };
      entries.set(source.id, entry);
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (entries.get(source.id) === entry) entries.delete(source.id);
      };
    },
    list() {
      return [...entries.values()];
    },
  };
}
