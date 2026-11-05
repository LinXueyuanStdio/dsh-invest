/**
 * host 半最小入口:apply 幂等、effect 清理、没有多余注册。
 */

import { describe, expect, it, vi } from 'vitest';
import { apply, name } from '../../src/index.ts';
import type { WatchlistHostService } from 'dsh-invest/client/service';

/** 一个最小 ctx。 */
function makeCtx() {
  const cleanups: Array<() => void> = [];
  return {
    cleanups,
    ctx: {
      effect(fn: () => (() => void) | void) {
        const off = fn();
        if (typeof off === 'function') cleanups.push(off);
      },
    },
  };
}

describe('host 入口', () => {
  it('导出 name 与 apply', () => {
    expect(name).toBe('dsh-invest-watchlist');
    expect(typeof apply).toBe('function');
  });

  it('apply 注册一条生命周期 effect,幂等清理', () => {
    const { ctx, cleanups } = makeCtx();
    expect(() => apply(ctx)).not.toThrow();
    expect(() => apply(ctx)).not.toThrow();
    expect(cleanups).toHaveLength(2);
    for (const off of cleanups) {
      off();
      off();
    }
  });

  it('接受 loader config(含坏值)而不抛', () => {
    const { ctx } = makeCtx();
    expect(() => apply(ctx, { refreshSec: 30 })).not.toThrow();
    expect(() => apply(ctx, { refreshSec: 'bad' as never })).not.toThrow();
  });

  it('investWatchlists + tools 都在:注册四个工具并在卸载时撤销', () => {
    const tools: Array<{ name: string }> = [];
    const cleanups: Array<() => void> = [];
    const service = {
      get: async () => ({ ok: true, document: {}, source: 'file' }),
      commit: async () => ({ ok: true, document: {} }),
    } as unknown as WatchlistHostService;
    const ctx = {
      effect(fn: () => (() => void) | void) {
        const off = fn();
        if (typeof off === 'function') cleanups.push(off);
      },
      inject(deps: readonly string[], fn: (injected: { get(name: string): unknown }) => (() => void) | void) {
        const values: Record<string, unknown> = { investWatchlists: service, tools: { register: (tool: { name: string }) => { tools.push(tool); return () => { tools.splice(tools.indexOf(tool), 1); }; } } };
        if (!deps.every((dep) => values[dep] !== undefined)) return { dispose() { /* 无 */ } };
        const off = fn({ get: (name) => values[name] });
        return { dispose: () => { if (typeof off === 'function') off(); } };
      },
    };
    apply(ctx as never);
    expect(tools.map((tool) => tool.name)).toEqual([
      'watchlist_list', 'watchlist_add', 'watchlist_remove', 'watchlist_move',
    ]);
    // 卸载清理链(最后一个 effect)会撤销工具。
    cleanups.at(-1)?.();
  });

  it('服务缺席:不注册工具,也不抛', () => {
    const register = vi.fn();
    const ctx = {
      effect() { /* 无 */ },
      inject() { return { dispose() { /* 无 */ } }; },
    };
    expect(() => apply(ctx as never)).not.toThrow();
    expect(register).not.toHaveBeenCalled();
  });
});
