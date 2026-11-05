/**
 * 「标的详情」provider 注册表。
 *
 * 与 `host/sources/registry.ts` 同一条纪律：注册时校验、同 id 拒绝、disposer
 * 身份检查；不同的是这里不暴露 venue（没有 wire 元数据），只暴露按 section
 * 过滤后的候选。
 *
 * @module dsh-invest/host/detail/registry
 */

import { describeError } from '../../shared/errors.ts';
import { createRegistry, type Registry } from '../../shared/registry.ts';
import {
  DETAIL_SECTIONS,
  type DetailProvider,
  type DetailProviderInfo,
  type DetailSection,
  type InvestDetailsRegistry,
} from '../../shared/detail.ts';

/** 构造参数。 */
export interface DetailRegistryOptions {
  readonly warn?: (message: string) => void;
}

/** 一个 provider 有哪些 section。 */
function sectionsOf(provider: DetailProvider): readonly DetailSection[] {
  return DETAIL_SECTIONS.filter((section) => typeof provider[section] === 'function');
}

/** 校验一个 provider；不合格时抛一句能指回字段的话。 */
function validate(provider: DetailProvider): void {
  const id = typeof provider.id === 'string' ? provider.id.trim() : '';
  const colon = id.indexOf(':');
  if (colon <= 0 || colon === id.length - 1) {
    throw new Error(`详情 provider 的 id '${String(provider.id)}' 没有命名空间（应为 <plugin>:<local>）`);
  }
  if (sectionsOf(provider).length === 0) {
    throw new Error(`详情 provider '${id}' 没有实现任何 section（news / profile / depth）`);
  }
  const label = provider.label;
  if (label === undefined || typeof label.zh !== 'string' || typeof label.en !== 'string'
    || label.zh.trim() === '' || label.en.trim() === '') {
    throw new Error(`详情 provider '${id}' 的 label 必须双语且非空`);
  }
  if (typeof provider.accepts !== 'function') {
    throw new TypeError(`详情 provider '${id}' 缺少 accepts()`);
  }
}

/**
 * 造一个详情 provider 注册表。
 * @param options - 诊断出口。
 * @returns 注册面。
 */
export function createDetailRegistry(options: DetailRegistryOptions = {}): InvestDetailsRegistry {
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  const registry: Registry<DetailProvider> = createRegistry('详情 provider', warn);
  let revision = 0;

  return {
    register(provider) {
      validate(provider);
      const dispose = registry.register(provider);
      revision += 1;
      return () => {
        dispose();
        revision += 1;
      };
    },

    list() {
      return registry.list().map((provider): DetailProviderInfo => ({
        id: provider.id,
        label: provider.label,
        sections: sectionsOf(provider),
        priority: provider.priority ?? 100,
      }));
    },

    providers(query) {
      const candidates = registry.list().map((provider, index) => ({ provider, index }));
      const accepted: Array<{ provider: DetailProvider; index: number }> = [];
      for (const candidate of candidates) {
        try {
          if (candidate.provider.accepts(query)) accepted.push(candidate);
        } catch (error) {
          warn(`详情 provider '${candidate.provider.id}' 的 accepts() 抛错，按不认处理：${describeError(error)}`);
        }
      }
      accepted.sort((a, b) => {
        const priority = (a.provider.priority ?? 100) - (b.provider.priority ?? 100);
        return priority !== 0 ? priority : a.index - b.index;
      });
      return accepted.map((candidate) => candidate.provider);
    },

    signature() {
      return String(revision);
    },
  };
}
