/**
 * 把 CCXT 的数据面接进核心的注册表。
 *
 * 与 binance 包同一条纪律:动态注入、形状再证、注册包在 effect 里。本包用到的
 * 每一张表各走一次 `wire`,所以某个服务晚到/缺席不会挡住其它表。
 *
 * @module dsh-invest-provider-ccxt/shared/register
 */

import type { DetailProvider, ExchangeAdapter, ExecutorFactory, LakeDriverFactory, PluginSourceInfo, Venue, VenueStream } from 'dsh-invest';

/** 一条数据源(描述符 + host-only venue)。 */
export interface SourceRegistration {
  readonly descriptor: Omit<PluginSourceInfo, 'venue'>;
  readonly venue?: Venue;
  readonly stream?: VenueStream;
}

/** 注入回调里的 context。 */
export interface InjectedCtxLike {
  get(name: string): unknown;
  effect?(fn: () => (() => void) | void, label?: string): unknown;
}

/** 宿主 context 的最小切面。 */
export interface CtxLike {
  get?(name: string): unknown;
  inject?(deps: readonly string[], fn: (injected: InjectedCtxLike) => void): unknown;
  effect?(fn: () => (() => void) | void, label?: string): unknown;
}

const PREFIX = '[dsh-invest-provider-ccxt]';

/** 诊断里只放一行人类可读的消息。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface DisposableRegistry<T> {
  register(entry: T): () => void;
}

/** 诊断里能指认是哪一条注册失败。 */
function idOf(entry: unknown): string {
  const record = typeof entry === 'object' && entry !== null ? entry as Record<string, unknown> : undefined;
  const descriptor = typeof record?.['descriptor'] === 'object' && record['descriptor'] !== null
    ? record['descriptor'] as Record<string, unknown>
    : undefined;
  const id = descriptor?.['id'] ?? record?.['id'];
  return typeof id === 'string' && id !== '' ? id : '(unknown)';
}

function isRegistry<T>(value: unknown): value is DisposableRegistry<T> {
  return typeof value === 'object'
    && value !== null
    && typeof (value as { register?: unknown }).register === 'function';
}

/**
 * 注册数据源。
 * @param ctx - 宿主 context。
 * @param sources - 源列表。
 */
function wire<T>(
  ctx: CtxLike,
  service: string,
  label: string,
  entries: readonly T[],
  factory = false,
): void {
  if (entries.length === 0) return;
  if (typeof ctx.inject !== 'function') {
    console.warn(`${PREFIX} ctx.inject 不可用,${label}未注册`);
    return;
  }
  ctx.inject([service], (injected) => {
    const registry = injected.get(service);
    if (!isRegistry<T>(registry)) {
      console.warn(`${PREFIX} ${service} 形状不认识,${label}未注册`);
      return;
    }
    const effect = typeof injected.effect === 'function' ? injected.effect : ctx.effect;
    /*
     * **逐条**注册:一条撞车(例如与另一个插件同 venue id)只该让那一条缺席。
     * 整批 map 中途抛错的话,前面已注册的条目会失去 disposer,卸载时清不掉。
     */
    const register = (): (() => void) | undefined => {
      const disposers: (() => void)[] = [];
      for (const entry of entries) {
        try {
          // 执行器是**工厂**(按工作区实例化),不是执行器实例;其余三张表直接注册。
          const add = factory
            ? (registry as unknown as { registerFactory(one: T): () => void }).registerFactory
            : registry.register.bind(registry);
          disposers.push(add(entry));
        } catch (error) {
          console.warn(`${PREFIX} ${label} ${idOf(entry)} 注册失败:${describeError(error)}`);
        }
      }
      if (disposers.length === 0) return undefined;
      return () => { for (const dispose of disposers) dispose(); };
    };
    if (typeof effect !== 'function') {
      console.warn(`${PREFIX} ctx.effect 不可用,${label}注册不会随卸载撤销`);
      register();
      return;
    }
    try {
      effect(() => register(), `${service}:host`);
    } catch (error) {
      console.warn(`${PREFIX} ${label}注册失败(可能同 id 已注册):${describeError(error)}`);
    }
  });
}

/**
 * 注册数据源。
 * @param ctx - 宿主 context。
 * @param sources - 源列表。
 */
export function registerAll(ctx: CtxLike, sources: readonly SourceRegistration[]): void {
  wire(ctx, 'investSources', '数据源', sources);
}

/**
 * 把行情湖驱动工厂注册进 `investLakeVenues`。
 *
 * 工厂由湖运行时用它的出站面调用(`(http) => BarSource`),所以这里注册的是函数,
 * 不是实例;逐条隔离与 effect 撤销和数据源走同一条 `wire`。
 * @param ctx - 宿主 context。
 * @param factories - 驱动工厂。
 */
export function registerLakeDrivers(ctx: CtxLike, factories: readonly LakeDriverFactory[]): void {
  wire(ctx, 'investLakeVenues', '行情湖驱动', factories);
}


/**
 * 注册交易所适配器(`investExchanges`)。
 *
 * 与数据源/湖驱动同一条 `wire`:逐条隔离,所以 `binance` 这种与原生插件撞 id 的
 * 适配器只让那一条缺席,而不是整批失败。
 * @param ctx - 宿主 context。
 * @param adapters - 适配器列表。
 */
export function registerExchanges(ctx: CtxLike, adapters: readonly ExchangeAdapter[]): void {
  wire(ctx, 'investExchanges', '交易所适配器', adapters);
}


/**
 * 注册交易执行器工厂(`investExecutors`)。
 * @param ctx - 宿主 context。
 * @param factories - 工厂列表。
 */
export function registerExecutors(ctx: CtxLike, factories: readonly ExecutorFactory[]): void {
  wire(ctx, 'investExecutors', '交易执行器', factories, true);
}

/**
 * 注册标的详情 provider(`investDetails`)。
 *
 * 与服务缺席只告警、注册随 effect 撤销的同一条 `wire`。详情 provider 是**实例**
 * 而不是工厂:它自己持有交易所客户端缓存。
 * @param ctx - 宿主 context。
 * @param providers - 详情 provider。
 */
export function registerDetails(ctx: CtxLike, providers: readonly DetailProvider[]): void {
  wire(ctx, 'investDetails', '详情 provider', providers);
}
