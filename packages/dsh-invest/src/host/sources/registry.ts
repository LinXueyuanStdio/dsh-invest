/**
 * 插件数据源注册表(只承载元数据)。
 *
 * 架构位置见 `docs/mvp/phase2-full-duplex.md` 的 `investSources`。这一版先让
 * 设置页**看得见**插件提供的数据源;取数适配器与 capabilities 留给后续阶段,
 * 不在设置页里伪造一个「点了就能取数」的假开关。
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
