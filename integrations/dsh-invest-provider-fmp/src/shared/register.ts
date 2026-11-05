/**
 * 把 FMP 的数据面接进核心的注册表。
 *
 * 本包注册三个面:
 *
 *  · `investSources`    —— 美股 EOD venue(图表 / 自选 / 目录)
 *  · `investLakeVenues` —— 行情湖驱动(日线历史采集)
 *  · `investDetails`    —— 标的详情的简况 / 资讯 provider
 *
 * 三条纪律,少一条都会变成静默失效:
 *
 * 1. **每条服务单独 `ctx.inject`**:三个服务到位时机不同,合成一次会让「晚到的
 *    那一个」把另一个也一起挡住。
 * 2. **服务缺席/形状不符只告警**:装错 profile 的症状应该是一行日志,而不是让宿主
 *    起不来。
 * 3. **注册包在 `effect` 里**:卸载插件时必须撤掉注册表里的条目,否则旧 venue 会挡住
 *    同 id 的新注册。
 *
 * 这一层是装配期代码:任何一步失败都只告警,`apply` 绝不抛出去。
 *
 * @module dsh-invest-provider-fmp/shared/register
 */

import type { DetailProvider, LakeDriverFactory, PluginSourceInfo, Venue } from 'dsh-invest';
import { LOG_PREFIX } from './descriptor.ts';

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
  effect?(fn: (() => (() => void) | void), label?: string): unknown;
}

/** 一次 `apply` 要注册的全部东西。 */
export interface Registrations {
  readonly sources?: readonly SourceRegistrationLike[];
  readonly lakeDrivers?: readonly LakeDriverFactory[];
  readonly details?: readonly DetailProvider[];
}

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
 * 一条服务的接线:动态注入 → 形状再证 → 在 effect 里注册。
 * @param ctx - 宿主 context。
 * @param service - 服务名。
 * @param label - 诊断用的短名。
 * @param entries - 要注册的条目(每条一个 disposer)。
 * @param probe - 是否在注入前采样一次做诊断(只给 sources 用)。
 */
function wire<T>(
  ctx: CtxLike,
  service: string,
  label: string,
  entries: readonly T[],
  probe = false,
): void {
  if (entries.length === 0) return;
  // 一次采样只用于诊断:服务还没到位是正常时序。
  if (probe && typeof ctx.get === 'function' && ctx.get(service) === undefined) {
    console.warn(`${LOG_PREFIX} ${service} 服务尚未就绪,等待注入`);
  }
  if (typeof ctx.inject !== 'function') {
    console.warn(`${LOG_PREFIX} ctx.inject 不可用,${label}未注册`);
    return;
  }

  ctx.inject([service], (injected) => {
    const registry = injected.get(service);
    if (!isRegistry<T>(registry)) {
      console.warn(`${LOG_PREFIX} ${service} 形状不认识,${label}未注册`);
      return;
    }

    // 注入作用域的 effect 优先:它跟着这个服务的作用域销毁。
    const effect = typeof injected.effect === 'function' ? injected.effect : ctx.effect;

    /** 注册表对重复 id 会抛;那是一次可解释的拒绝,不是本插件的崩溃。 */
    const register = (): (() => void) | undefined => {
      try {
        const disposers = entries.map((entry) => registry.register(entry));
        return () => { for (const dispose of disposers) dispose(); };
      } catch (error) {
        console.warn(`${LOG_PREFIX} ${label}注册失败(可能同 id 已注册):${describeError(error)}`);
        return undefined;
      }
    };

    if (typeof effect !== 'function') {
      // 没有 effect 就没有卸载钩子。注册仍然比不注册好,但必须把话说出来。
      console.warn(`${LOG_PREFIX} ctx.effect 不可用,${label}注册不会随卸载撤销`);
      register();
      return;
    }
    try {
      effect(() => register(), `${label}:host`);
    } catch (error) {
      console.warn(`${LOG_PREFIX} ${label}注册失败(可能同 id 已注册):${describeError(error)}`);
    }
  });
}

/**
 * 注册全部数据面。
 * @param ctx - 宿主 context。
 * @param registrations - 各面的条目。
 */
export function registerAll(ctx: CtxLike, registrations: Registrations): void {
  wire(ctx, 'investSources', '数据源', registrations.sources ?? [], true);
  wire(ctx, 'investLakeVenues', '行情湖驱动', registrations.lakeDrivers ?? []);
  wire(ctx, 'investDetails', '详情 provider', registrations.details ?? []);
}

/**
 * 只注册一条数据源(保留的单面入口;内部走 {@link registerAll})。
 * @param ctx - 宿主 context。
 * @param source - 展示信息 + venue。
 */
export function registerSource(ctx: CtxLike, source: SourceRegistrationLike): void {
  registerAll(ctx, { sources: [source] });
}
