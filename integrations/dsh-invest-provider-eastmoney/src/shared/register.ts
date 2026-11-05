/**
 * 把数据面接进核心的注册表。
 *
 * 三条纪律,少一条都会变成静默失效:
 *
 * 1. **服务单独 `ctx.inject`**:服务到位时机不确定,合成一次会让晚到的那个把
 *    另一个也挡住。
 * 2. **服务缺席/形状不符只告警**:装错 profile 的症状应该是一行日志,而不是让
 *    宿主起不来。
 * 3. **注册包在 `effect` 里**:卸载插件时必须撤掉注册表里的条目,否则旧 venue
 *    会挡住同 id 的新注册。
 *
 * 这一层是装配期代码:任何一步失败都只告警,`apply` 绝不抛出去。
 *
 * @module dsh-invest-provider-eastmoney/shared/register
 */

import type { DetailProvider, PluginSourceInfo, Venue } from 'dsh-invest';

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

const PREFIX = '[dsh-invest-provider-eastmoney]';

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
 * 注册详情 provider。
 * @param ctx - 宿主 context。
 * @param providers - 详情 provider。
 */
export function registerDetails(ctx: CtxLike, providers: readonly DetailProvider[]): void {
  if (providers.length === 0) return;
  if (typeof ctx.inject !== 'function') {
    console.warn(`${PREFIX} ctx.inject 不可用,详情 provider 未注册`);
    return;
  }
  ctx.inject(['investDetails'], (injected) => {
    const registry = injected.get('investDetails');
    if (!isRegistry<DetailProvider>(registry)) {
      console.warn(`${PREFIX} investDetails 形状不认识,详情 provider 未注册`);
      return;
    }
    const effect = typeof injected.effect === 'function' ? injected.effect : ctx.effect;
    const register = (): (() => void) | undefined => {
      try {
        const disposers = providers.map((entry) => registry.register(entry));
        return () => { for (const dispose of disposers) dispose(); };
      } catch (error) {
        console.warn(`${PREFIX} 详情 provider 注册失败(可能同 id 已注册):${describeError(error)}`);
        return undefined;
      }
    };
    if (typeof effect !== 'function') {
      console.warn(`${PREFIX} ctx.effect 不可用,详情 provider 注册不会随卸载撤销`);
      register();
      return;
    }
    try {
      effect(() => register(), '详情 provider:host');
    } catch (error) {
      console.warn(`${PREFIX} 详情 provider 注册失败(可能同 id 已注册):${describeError(error)}`);
    }
  });
}

/**
 * 注册数据源。
 * @param ctx - 宿主 context。
 * @param sources - 要注册的源。
 */
export function registerSources(ctx: CtxLike, sources: readonly SourceRegistrationLike[]): void {
  if (sources.length === 0) return;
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
        const disposers = sources.map((entry) => registry.register(entry));
        return () => { for (const dispose of disposers) dispose(); };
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
      effect(() => register(), '数据源:host');
    } catch (error) {
      console.warn(`${PREFIX} 数据源注册失败(可能同 id 已注册):${describeError(error)}`);
    }
  });
}
