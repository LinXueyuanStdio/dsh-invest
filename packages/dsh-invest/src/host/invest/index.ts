/**
 * 注册面的宿主入口。
 *
 * 把运行时以 `invest` 服务键提供出去，并把它的生命周期挂到核心 fiber 上：
 * 核心卸载时 `runtime.dispose()` 撤销所有插件 venue 的注册。
 *
 * 与核心其它 `provide*` 函数同一条纪律：`ctx.provide` 缺席/已提供只告警，
 * 绝不让整个插件起不来。
 *
 * @module dsh-invest/host/invest
 */

import { describeError } from '../../shared/errors.ts';
import type { InvestRuntime } from './runtime.ts';

export * from './runtime.ts';

/** 宿主 context 的最小切面。 */
interface HostCtxLike {
  provide?(name: string, value: unknown): unknown;
  effect(fn: () => (() => void) | void, label?: string): unknown;
}

/**
 * 提供 `ctx.invest`。
 * @param ctx - 宿主 context。
 * @param runtime - 刚建好的注册运行时。
 */
export function provideInvest(ctx: HostCtxLike, runtime: InvestRuntime): void {
  if (typeof ctx.provide !== 'function') {
    console.warn('[dsh-invest] ctx.provide 不可用,invest 未提供(插件数据源无法注册)。');
    return;
  }
  try {
    ctx.provide('invest', runtime);
    ctx.effect(() => () => runtime.dispose(), 'invest:runtime');
  } catch (error) {
    console.warn(`[dsh-invest] invest 未提供(可能已被提供):${describeError(error)}`);
  }
}
