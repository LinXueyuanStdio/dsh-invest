/**
 * 动作注册表(双半共享)。
 *
 * 复用 `shared/registry` 而不是另造一个 `Map`:同 id 抛错、disposer 身份检查、
 * 订阅者隔离这三条纪律在那边已经固化成原语了,复制一份就会有一份先腐烂。
 *
 * 放在 shared 而不是 host:客户端也要注册自己的动作(执行体在浏览器),两边用
 * 同一个工厂,「清单怎么投影」才不会出现两份答案。
 *
 * @module dsh-invest/shared/actions/registry
 */

import { actionInfo, type InvestAction, type InvestActionInfo } from '../actions.ts';
import { createRegistry, type Registry } from '../registry.ts';

/** 动作注册表的读侧 —— 代理与诊断只读这里。 */
export interface ActionRegistry {
  /**
   * 注册一个动作。
   * @param action - 动作。
   * @returns 幂等 disposer。
   */
  register(action: InvestAction): () => void;
  /** 按名字取动作(含执行体;比 `list()` 多一个 `run`)。 */
  get(name: string): InvestAction | undefined;
  /** 全部动作的元数据,注册顺序。 */
  list(): readonly InvestActionInfo[];
  /** 订阅注册/注销。 */
  subscribe(listener: () => void): () => void;
}

/** 注册表的内部键:通用注册表要求带稳定 `id`。 */
interface Entry {
  readonly id: string;
  readonly action: InvestAction;
}

/**
 * 造一个动作注册表。
 * @param warn - 诊断出口(订阅者抛错时用)。
 * @returns 注册表。
 */
export function createActionRegistry(warn: (message: string) => void = () => {}): ActionRegistry {
  const registry: Registry<Entry> = createRegistry<Entry>('动作', warn);
  return {
    register(action) {
      return registry.register({ id: action.name, action });
    },
    get(name) {
      return registry.get(name)?.action;
    },
    list() {
      return registry.list().map((entry) => actionInfo(entry.action));
    },
    subscribe: registry.subscribe,
  };
}
