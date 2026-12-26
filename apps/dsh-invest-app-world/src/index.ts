/**
 * 宿主入口：注册世界页的数据场景与两条 agent 动作。
 */
import type { ActionRegistry, InvestSeam } from 'dsh-invest';
import { registerWorldActions } from './host/actions.ts';

/** 插件名。 */
export const name = 'dsh-invest-app-world';

interface HostCtx {
  effect(fn: () => (() => void) | void, label?: string): void;
  inject?(
    deps: readonly string[],
    fn: (injected: { get(name: string): unknown }) => (() => void) | void,
  ): { dispose?: () => void } | void;
  logger?: unknown;
}

function warningSink(ctx: HostCtx): (message: string) => void {
  const source = ctx.logger;
  if (typeof source === 'function') {
    try {
      const named = (source as (name?: string) => unknown)('dsh-invest-app-world');
      if (typeof named === 'object' && named !== null
        && typeof (named as { warn?: unknown }).warn === 'function') {
        return (message) => { (named as { warn(message: string): void }).warn(message); };
      }
    } catch {
      /* 落到 console */
    }
  }
  if (typeof source === 'object' && source !== null
    && typeof (source as { warn?: unknown }).warn === 'function') {
    return (message) => { (source as { warn(message: string): void }).warn(message); };
  }
  return (message) => { console.warn(`[dsh-invest-app-world] ${message}`); };
}

/**
 * 插件入口。没有 `investActions` 的老宿主不注册动作，页面仍可用。
 */
export function apply(ctx: HostCtx): void {
  const warn = warningSink(ctx);
  ctx.inject?.(['invest'], (injected) => {
    const invest = injected.get('invest') as InvestSeam | undefined;
    if (!invest?.provideScene || !invest.provideSceneBinding) return;
    const disposers: Array<() => void> = [];
    const dispose = () => { for (const stop of disposers.splice(0).reverse()) stop(); };
    try {
      for (const [id, source, zh, en, field] of [
        ['world:countries', 'worldbank:countries', '国家与地区', 'Countries', 'countries'],
        ['world:boundaries', 'natural-earth:countries', '国界', 'Boundaries', 'countries'],
        ['world:sources', 'worldbank:sources', '数据来源', 'Sources', 'sources'],
        ['world:indicator', 'worldbank:indicator', '指标序列', 'Indicator series', 'readings'],
        ['world:indicators', 'worldbank:indicators', '指标检索', 'Indicator search', 'indicators'],
        ['world:snapshot', 'worldbank:snapshot', '指标快照', 'Indicator snapshot', 'rows'],
        ['world:fx', 'chinamoney:ccpr', '人民币中间价', 'CNY central parity', 'rows'],
      ] as const) {
        disposers.push(invest.provideScene({
          id, version: 1, title: { zh, en }, budgetMs: 30_000,
          validate: value => value !== null && typeof value === 'object'
            && Array.isArray((value as Record<string, unknown>)[field]) || 'Expected ' + field,
        }));
        disposers.push(invest.provideSceneBinding({ scene: id, source, sceneVersion: 1, plugin: name }));
      }
      return dispose;
    } catch (error) {
      dispose();
      warn('世界页场景注册失败：' + String(error));
    }
  });
  ctx.inject?.(['investActions'], (injected) => {
    const registry = injected.get('investActions') as ActionRegistry | undefined;
    if (registry === undefined || typeof registry.register !== 'function') return;
    try {
      return registerWorldActions(registry);
    } catch (error) {
      warn(`world.* 动作注册失败：${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  });
}
