/**
 * 宿主入口：注册世界页的两条 agent 动作。
 */
import type { ActionRegistry } from 'dsh-invest';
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
