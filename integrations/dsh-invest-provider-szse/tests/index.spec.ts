/**
 * 入口:注册的是一行 `{ descriptor, venue }`,并且随 effect 撤销。
 */

import { describe, expect, it } from 'vitest';
import { apply } from '../src/index.ts';
import type { CtxLike } from '../src/shared/register.ts';

interface Registered {
  readonly descriptor: { readonly id: string; readonly assetClass?: string };
  readonly venue: { readonly id: string; readonly timeframes: readonly string[] };
}

/** 一个够用的替身注册表:记住注册了什么、撤销时真的删掉。 */
function harness(): {
  registered: Registered[];
  disposers: Array<() => void>;
  ctx: CtxLike;
} {
  const registered: Registered[] = [];
  const disposers: Array<() => void> = [];
  return {
    registered,
    disposers,
    ctx: {
      inject: (deps, fn) => {
        expect(deps).toEqual(['investSources']);
        fn({
          get: () => ({
            register: (entry: Registered) => {
              registered.push(entry);
              return () => { registered.splice(registered.indexOf(entry), 1); };
            },
          }),
          effect: (run) => {
            const dispose = run();
            disposers.push(dispose ?? (() => {}));
          },
        });
      },
    },
  };
}

describe('apply', () => {
  it('向 investSources 注册 szse(descriptor 与 venue 同一份 id)', () => {
    const { registered, disposers, ctx } = harness();
    apply(ctx);

    expect(registered).toHaveLength(1);
    const entry = registered[0]!;
    expect(entry.descriptor.id).toBe('szse');
    // Vela 的 ETFs 页签只认 assetClass=etf。
    expect(entry.descriptor.assetClass).toBe('etf');
    expect(entry.venue.id).toBe(entry.descriptor.id);
    expect(entry.venue.timeframes).toEqual(['D', 'W', 'M']);

    // 卸载:注册表里的那一行要跟着 effect 消失,否则重装会被同 id 挡住。
    for (const dispose of disposers) dispose();
    expect(registered).toHaveLength(0);
  });

  it('服务形状不认识时只告警,不抛', () => {
    const ctx: CtxLike = {
      inject: (_deps, fn) => { fn({ get: () => ({}) }); },
    };
    expect(() => { apply(ctx); }).not.toThrow();
  });

  it('注册表拒绝(同 id 已注册)时只告警,不抛', () => {
    const ctx: CtxLike = {
      inject: (_deps, fn) => {
        fn({
          get: () => ({ register: () => { throw new Error('数据源 szse 已经注册'); } }),
          effect: (run) => { run(); },
        });
      },
    };
    expect(() => { apply(ctx); }).not.toThrow();
  });

  it('没有 ctx.inject 时也不抛(装错 profile 只该是一行日志)', () => {
    expect(() => { apply({}); }).not.toThrow();
  });
});
