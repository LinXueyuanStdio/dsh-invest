/**
 * 动作代理:把 agent 的一次调用送到正确的一侧。
 *
 * 它只做四件事 —— 合并清单、按 `side` 路由、等结果、把失败翻译成码。**不解析业务**:
 * 不认识 Pine、不认识 K 线、不认识回测。所有真正的能力都在两侧的动作里。
 *
 * @module dsh-invest/host/actions/broker
 */

import {
  failure,
  type ActionResult,
  type InvestAction,
  type InvestActionInfo,
} from '../../shared/actions.ts';
import type { EngineInfo } from '../../shared/engines.ts';
import { validateArgs } from './args.ts';
import type { ActionRegistry } from './registry.ts';

/**
 * 代理眼里的「客户端」。
 *
 * 刻意做成一个薄接口而不是直接依赖通道实现:代理不该知道传输是 WebSocket 还是别的,
 * 而通道那一侧(Task 3)只需要实现这四个方法。
 */
export interface ClientFace {
  /** 现在有没有页面连着。 */
  connected(): boolean;
  /** 客户端 self-report 的可用路径。 */
  paths(): readonly string[];
  /** 发一条命令并等回复。 */
  request(action: string, args: unknown, timeoutMs?: number): Promise<ActionResult>;
  /** 让客户端导航到某个路径;宿主不等待响应,ready 由 `waitReady` 轮询。 */
  navigate(path: string): void;
}

/** 一次调用的清单。 */
export interface ActionManifest {
  readonly actions: readonly InvestActionInfo[];
  readonly client: { readonly connected: boolean; readonly paths: readonly string[] };
  readonly engines: readonly EngineInfo[];
}

/** 代理。 */
export interface Broker {
  /** 合并两侧的清单。 */
  manifest(): ActionManifest;
  /** 按名字执行一次动作。 */
  dispatch(name: string, args: unknown): Promise<ActionResult>;
}

/** 代理的依赖。 */
export interface BrokerDeps {
  /** 宿主侧动作。 */
  readonly hostActions: ActionRegistry;
  /** 客户端侧动作的元数据(执行体在浏览器,这里只有清单)。 */
  readonly clientActions: () => readonly InvestActionInfo[];
  /** 客户端连接面。省略 = 永远没有客户端。 */
  readonly client?: ClientFace;
  /** 已注册引擎。 */
  readonly engines?: () => readonly EngineInfo[];
}

/**
 * 造一个代理。
 * @param deps - 依赖。
 * @returns 代理。
 */
export function createBroker(deps: BrokerDeps): Broker {
  return {
    manifest() {
      return {
        actions: [...deps.hostActions.list(), ...deps.clientActions()],
        // 没有客户端面时如实说「没有」,而不是伪造一个永远连不上的替身 ——
        // 少一个对象就少一段没人走到的代码。
        client: {
          connected: deps.client?.connected() ?? false,
          paths: [...(deps.client?.paths() ?? [])],
        },
        engines: [...(deps.engines?.() ?? [])],
      };
    },

    async dispatch(name, args) {
      const host = deps.hostActions.get(name);
      const remote = host === undefined
        ? deps.clientActions().find((action) => action.name === name)
        : undefined;
      const action = host ?? remote;
      if (action === undefined) {
        return failure('action-unknown', `没有这个动作:${name}`);
      }
      // 预校验在派发**之前**:让 `bad-args` 成为唯一能解释「参数不对」的码,
      // 而不是让两侧各自抛一个形状不同的异常。`undefined` 当作空对象,
      // 因为工具调用里 `args` 本来就是可省的。
      const value = args ?? {};
      const invalid = validateArgs(action.args, value);
      if (invalid !== undefined) {
        return failure('bad-args', `${name}:${invalid}`);
      }
      if (host !== undefined) return runHost(host, value);
      // 客户端动作的路由属于 Task 4;这里先如实说「还没接上」,而不是假装成功。
      return failure('not-implemented', `客户端动作的路由尚未接入:${name}`);
    },
  };
}

/**
 * 执行一个宿主侧动作并把它折叠成结果。
 *
 * 动作的实现允许抛错(它不该被强制认识 `ActionResult`),翻译在这一层做一次。
 * 用 `script-error` 而不是新造一个码:失败码是封闭集合,而宿主侧动作的运行时
 * 失败在这一版里就是脚本/回测执行失败。
 * @param action - 动作。
 * @param args - 参数。
 * @returns 结果。
 */
async function runHost(action: InvestAction, args: unknown): Promise<ActionResult> {
  try {
    return { ok: true, result: await action.run(args) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return failure('script-error', `${action.name} 执行失败:${message}`);
  }
}
