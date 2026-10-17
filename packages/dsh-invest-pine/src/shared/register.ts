/**
 * 把引擎接进核心的 `investEngines` 服务(两半共用)。
 *
 * 三条纪律,少一条都会变成静默失效:
 *
 * 1. **动态 `ctx.inject`**:核心的 host/client 半各自 `provide` 这个服务,但到位
 *    时机不由本包决定。静态 inject 会挡住整条启动链,`ctx.get` 采样一次又会永远
 *    错过晚到的服务。`inject` 回调是唯一「到了就接、不来就什么都不做」的写法。
 * 2. **服务缺席/形状不符只告警**:装错 profile 的症状应该是一行日志,而不是让
 *    宿主页面起不来。
 * 3. **注册包在 `ctx.effect` 里**:卸载插件(或重载页面)时必须撤掉注册表里的
 *    条目,否则旧的引擎会挡住同语言的新注册。
 *
 * @module dsh-invest-pine/shared/register
 */

import type { InvestEngine } from 'dsh-invest';

/** 注册表里我们真正用到的那一面。 */
export interface EngineRegistryLike {
  register(engine: InvestEngine): () => void;
}

/** 注入回调收到的 context(只用到 `get`)。 */
export interface InjectedCtxLike {
  get(name: string): unknown;
}

/**
 * 宿主/客户端 context 的最小结构切面。
 *
 * 三项都可能是可选的:老载体、受限部署、替身宿主都可能缺一项。缺了只少一条能力,
 * 不该抛错。
 */
export interface CtxLike {
  /** 可选服务访问。cordis 拒绝直接读未 inject 的服务,所以服务一律走 `get`。 */
  get?(name: string): unknown;
  inject?(
    deps: readonly string[],
    fn: (injected: InjectedCtxLike) => void,
  ): unknown;
  effect?(fn: () => () => void, label?: string): unknown;
}

export interface RegisterEngineOptions {
  /** `ctx.effect` 的 label(诊断用),例如 `pine:host`。 */
  label: string;
  /** 服务到位时才造引擎:服务不来就不构造(Worker 也不要白起)。 */
  create: () => InvestEngine;
}

const PREFIX = '[dsh-invest-pine]';

/** 服务对象的形状再证一次(cordis 的 get 返回 unknown)。 */
function isRegistry(value: unknown): value is EngineRegistryLike {
  return typeof value === 'object'
    && value !== null
    && typeof (value as { register?: unknown }).register === 'function';
}

/**
 * 注册引擎。
 * @param ctx - 宿主或客户端 context。
 * @param options - label 与引擎工厂。
 */
export function registerEngine(ctx: CtxLike, options: RegisterEngineOptions): void {
  // 一次采样只用于诊断:服务还没到位是正常时序(核心半可能比本包晚挂载)。
  if (typeof ctx.get === 'function' && ctx.get('investEngines') === undefined) {
    console.warn(`${PREFIX} investEngines 服务尚未就绪,等待注入`);
  }
  if (typeof ctx.inject !== 'function') {
    console.warn(`${PREFIX} ctx.inject 不可用,引擎未注册`);
    return;
  }

  ctx.inject(['investEngines'], (injected) => {
    const registry = injected.get('investEngines');
    if (!isRegistry(registry)) {
      console.warn(`${PREFIX} investEngines 形状不认识,引擎未注册`);
      return;
    }

    const engine = options.create();
    if (typeof ctx.effect !== 'function') {
      // 没有 effect 就没有卸载钩子。注册仍然比不注册好:引擎能用,只是留到下次
      // 重挂载 —— 那种场景下同语言重复注册会抛错,所以必须把话说出来。
      console.warn(`${PREFIX} ctx.effect 不可用,引擎注册不会随卸载撤销`);
      registry.register(engine);
      return;
    }
    ctx.effect(() => registry.register(engine), options.label);
  });
}
