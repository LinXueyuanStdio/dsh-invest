/**
 * 把这条源接进核心的 `investSources` 注册表。
 *
 * 四条纪律,少一条都会变成静默失效:
 *
 * 1. **动态 `ctx.inject`**:服务到位时机不确定,静态 inject 会挡住整条启动链。
 * 2. **回调里再证一次形状**:`get()` 返回 `unknown`,证不过就当没有这个能力。
 * 3. **注册包在 `effect` 里**:卸载插件时必须撤掉注册表里的条目,否则旧 venue
 *    会挡住同 id 的新注册(重装插件就成了「什么都没发生」)。
 * 4. **失败只告警**:装错 profile 的症状应该是一行日志,而不是让宿主起不来;
 *    `apply` 绝不抛出去。
 *
 * @module dsh-invest-provider-szse/shared/register
 */

import type { PluginSourceInfo, Venue } from 'dsh-invest';

/** 注册一条源的形状(与核心 `SourceRegistration` 结构一致)。 */
export interface SourceRegistrationLike {
  readonly descriptor: Omit<PluginSourceInfo, 'venue'>;
  readonly venue: Venue;
}

/** 注册表里我们真正用到的那一面。 */
export interface DisposableRegistry<T> {
  register(entry: T): () => void;
}

/** 注入回调收到的 context(只用 `get`/`effect`)。 */
export interface InjectedCtxLike {
  get(name: string): unknown;
  effect?(fn: () => (() => void) | void, label?: string): unknown;
}

/** 宿主 context 的最小结构切面;三项都可能缺失。 */
export interface CtxLike {
  get?(name: string): unknown;
  inject?(
    deps: readonly string[],
    fn: (injected: InjectedCtxLike) => void,
  ): unknown;
  effect?(fn: () => (() => void) | void, label?: string): unknown;
}

const PREFIX = '[dsh-invest-provider-szse]';

/** 服务对象的形状再证一次(cordis 的 get 返回 unknown)。 */
function isRegistry<T>(value: unknown): value is DisposableRegistry<T> {
  return typeof value === 'object'
    && value !== null
    && typeof (value as { register?: unknown }).register === 'function';
}

/** 诊断里只放一行人类可读的消息。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 注册数据源。
 * @param ctx - 宿主 context。
 * @param source - 要注册的这一条。
 */
export function registerSource(ctx: CtxLike, source: SourceRegistrationLike): void {
  if (typeof ctx.inject !== 'function') {
    console.warn(`${PREFIX} ctx.inject 不可用,数据源未注册`);
    return;
  }

  ctx.inject(['investSources'], (injected) => {
    const registry = injected.get('investSources');
    if (!isRegistry<SourceRegistrationLike>(registry)) {
      console.warn(`${PREFIX} investSources 形状不认识,数据源未注册`);
      return;
    }

    // 注入作用域的 effect 优先:它跟着这个服务的作用域销毁。
    const effect = typeof injected.effect === 'function' ? injected.effect : ctx.effect;

    /** 注册表对重复 id 会抛;那是一次可解释的拒绝,不是本插件的崩溃。 */
    const register = (): (() => void) | undefined => {
      try {
        return registry.register(source);
      } catch (error) {
        console.warn(`${PREFIX} 数据源注册失败(可能同 id 已注册):${describeError(error)}`);
        return undefined;
      }
    };

    if (typeof effect !== 'function') {
      // 没有 effect 就没有卸载钩子。注册仍然比不注册好,但必须把话说出来。
      console.warn(`${PREFIX} ctx.effect 不可用,数据源注册不会随卸载撤销`);
      register();
      return;
    }
    try {
      effect(() => register(), '数据源:szse');
    } catch (error) {
      console.warn(`${PREFIX} 数据源注册失败(可能同 id 已注册):${describeError(error)}`);
    }
  });
}
