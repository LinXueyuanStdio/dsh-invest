/** 入口:注册的是一行 `{ descriptor, venue }`,并且随 effect 撤销。 */

import { describe, expect, it } from 'vitest';
import { apply } from '../src/index.ts';
import type { CtxLike } from '../src/shared/register.ts';

interface Registered {
  readonly descriptor: { readonly id: string; readonly assetClass?: string };
  readonly venue: { readonly id: string; readonly timeframes: readonly string[] };
}

describe('apply', () => {
  it('向 investSources 注册 eastmoney，并向 investDetails 注册详情 provider', () => {
    const registered: Registered[] = [];
    const details: Array<{ readonly id: string }> = [];
    const disposers: Array<() => void> = [];
    const ctx: CtxLike = {
      inject: (deps, fn) => {
        const service = deps[0];
        expect(service === 'investSources' || service === 'investDetails').toBe(true);
        fn({
          get: () => ({
            register: (entry: Registered | { readonly id: string }) => {
              if (service === 'investSources') {
                const source = entry as Registered;
                registered.push(source);
                return () => { registered.splice(registered.indexOf(source), 1); };
              }
              const provider = entry as { readonly id: string };
              details.push(provider);
              return () => { details.splice(details.indexOf(provider), 1); };
            },
          }),
          effect: (run) => {
            const dispose = run();
            disposers.push(dispose ?? (() => {}));
          },
        });
      },
    };

    apply(ctx);

    expect(registered).toHaveLength(1);
    const entry = registered[0]!;
    expect(entry.descriptor.id).toBe('eastmoney');
    expect(entry.descriptor.assetClass).toBe('etf');
    expect(entry.venue.id).toBe(entry.descriptor.id);
    expect(entry.venue.timeframes).toEqual(['1', '5', '15', '30', '60', 'D', 'W', 'M']);
    expect(details.map((one) => one.id)).toEqual(['eastmoney:stock']);

    // 卸载:注册表里的两行都要跟着 effect 消失。
    for (const dispose of disposers) dispose();
    expect(registered).toHaveLength(0);
    expect(details).toHaveLength(0);
  });

  it('服务形状不认识时只告警,不抛', () => {
    const ctx: CtxLike = {
      inject: (_deps, fn) => { fn({ get: () => ({}) }); },
    };
    expect(() => { apply(ctx); }).not.toThrow();
  });

  it('注册表拒绝同 id(重挂载/双份安装)时只告警,不抛', () => {
    // 核心注册表对同 id 抛错;那是可解释的拒绝,不该让宿主启动链挂掉。
    const ctx: CtxLike = {
      inject: (_deps, fn) => {
        fn({
          get: () => ({ register: () => { throw new Error('数据源 eastmoney 已经注册'); } }),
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
