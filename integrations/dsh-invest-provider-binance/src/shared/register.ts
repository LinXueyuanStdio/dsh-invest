/**
 * 把 Binance 的五个面接进核心的注册面。
 *
 * 微内核之后,核心只提供**空的注册表**;这些实现全部在这里注册:
 *
 *  · `investSources`  —— 公开 K 线 venue + WebSocket 推送描述
 *  · `investExecutors` —— 交易执行器工厂(按工作区拿代理出站面)
 *  · `investExchanges` —— 交易所适配器(Key → 账户卡 / 数据源卡)
 *  · `investLakeVenues` —— 行情湖驱动(历史数据采集)
 *  · `investDetails`  —— 标的详情的盘口 provider(现货 / 永续)
 *
 * 三条纪律,少一条都会变成静默失效:
 *
 * 1. **每条服务单独 `ctx.inject`**:五个服务到位时机不同,合成一次会让「晚到的
 *    那一个」把其余的也一起挡住。
 * 2. **服务缺席/形状不符只告警**:装错 profile 的症状应该是一行日志,而不是让
 *    宿主起不来。
 * 3. **注册包在 `effect` 里**:卸载插件时必须撤掉注册表里的条目。
 *
 * @module dsh-invest-provider-binance/shared/register
 */

import type {
  DetailProvider,
  ExchangeAdapter,
  ExecutorFactory,
  LakeDriverFactory,
  PluginSourceInfo,
  Venue,
  VenueStream,
} from 'dsh-invest';

/** 一条数据源(描述符 + host-only venue + 可选推送描述)。 */
export interface SourceRegistration {
  readonly descriptor: Omit<PluginSourceInfo, 'venue'>;
  readonly venue?: Venue;
  readonly stream?: VenueStream;
}

/** 注入回调里的 context(只用 `get`/`effect`)。 */
export interface InjectedCtxLike {
  get(name: string): unknown;
  effect?(fn: () => (() => void) | void, label?: string): unknown;
}

/** 宿主 context 的最小切面;三项都可能缺失。 */
export interface CtxLike {
  get?(name: string): unknown;
  inject?(deps: readonly string[], fn: (injected: InjectedCtxLike) => void): unknown;
  effect?(fn: () => (() => void) | void, label?: string): unknown;
}

/** 一次 apply 要注册的全部东西。 */
export interface Registrations {
  readonly sources?: readonly SourceRegistration[];
  readonly executorFactories?: readonly ExecutorFactory[];
  readonly exchange?: ExchangeAdapter;
  readonly lakeDrivers?: readonly LakeDriverFactory[];
  readonly details?: readonly DetailProvider[];
}

const PREFIX = '[dsh-invest-provider-binance]';

/** 诊断里只放一行人类可读的消息。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 注册表里我们真正用到的那一面:`register` 返回 disposer。 */
interface DisposableRegistry<T> {
  register(entry: T): () => void;
}

function isRegistry<T>(value: unknown): value is DisposableRegistry<T> {
  return typeof value === 'object'
    && value !== null
    && typeof (value as { register?: unknown }).register === 'function';
}

/**
 * 一条服务的接线:动态注入 → 形状再证 → 在 effect 里注册。
 *
 * @param ctx - 宿主 context。
 * @param service - 服务名。
 * @param label - 诊断用的短名。
 * @param entries - 要注册的条目(每条一个 disposer)。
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
    // 注入作用域的 effect 优先:它跟着这个服务的作用域销毁。
    const effect = typeof injected.effect === 'function' ? injected.effect : ctx.effect;
    const register = (): (() => void) | undefined => {
      try {
        // 执行器是工厂(按工作区实例化);把它注册成执行器实例会让 /executors 只有 id。
        const disposers = entries.map((entry) => factory
          ? (registry as unknown as { registerFactory(one: T): () => void }).registerFactory(entry)
          : registry.register(entry));
        return () => { for (const dispose of disposers) dispose(); };
      } catch (error) {
        console.warn(`${PREFIX} ${label}注册失败(可能同 id 已注册):${describeError(error)}`);
        return undefined;
      }
    };
    if (typeof effect !== 'function') {
      console.warn(`${PREFIX} ctx.effect 不可用,${label}注册不会随卸载撤销`);
      register();
      return;
    }
    try {
      effect(() => register(), `${label}:host`);
    } catch (error) {
      console.warn(`${PREFIX} ${label}注册失败(可能同 id 已注册):${describeError(error)}`);
    }
  });
}

/**
 * 注册全部五个面。
 * @param ctx - 宿主 context。
 * @param registrations - 各面的条目。
 */
export function registerAll(ctx: CtxLike, registrations: Registrations): void {
  wire(ctx, 'investSources', '数据源', registrations.sources ?? []);
  wire(ctx, 'investExecutors', '执行器', registrations.executorFactories ?? [], true);
  wire(ctx, 'investExchanges', '交易所适配器', registrations.exchange === undefined ? [] : [registrations.exchange]);
  wire(ctx, 'investLakeVenues', '行情湖驱动', registrations.lakeDrivers ?? []);
  wire(ctx, 'investDetails', '详情 provider', registrations.details ?? []);
}
