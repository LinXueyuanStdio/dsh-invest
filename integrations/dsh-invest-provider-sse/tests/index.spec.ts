/** 入口:注册的是一行 `{ descriptor, venue }`,并且随 effect 撤销;失败只告警。 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SourceRegistrationLike } from 'dsh-invest';
import { apply, name } from '../src/index.ts';
import type { CtxLike } from '../src/shared/register.ts';

/** 收集告警:失败开放的证据是「有一行日志」,不是「什么都没有」。 */
function captureWarn(): string[] {
  const messages: string[] = [];
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    messages.push(args.map((one) => String(one)).join(' '));
  });
  return messages;
}

afterEach(() => {
  vi.restoreAllMocks();
});

interface Harness {
  readonly ctx: CtxLike;
  readonly registered: SourceRegistrationLike[];
  readonly disposers: Array<() => void>;
}

/** 一个最小的 investSources 替身:注册表 + effect。 */
function harness(): Harness {
  const registered: SourceRegistrationLike[] = [];
  const disposers: Array<() => void> = [];
  const ctx: CtxLike = {
    inject: (deps, fn) => {
      expect(deps).toEqual(['investSources']);
      fn({
        get: () => ({
          register: (entry: SourceRegistrationLike) => {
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
  };
  return { ctx, registered, disposers };
}

describe('apply', () => {
  it('向 investSources 注册 sse(descriptor + venue 同一份 id)', () => {
    const { ctx, registered, disposers } = harness();

    apply(ctx);

    expect(name).toBe('dsh-invest-provider-sse');
    expect(registered).toHaveLength(1);
    const entry = registered[0]!;
    expect(entry.descriptor.id).toBe('sse');
    expect(entry.descriptor.label).toEqual({ zh: '上交所 ETF', en: 'SSE ETFs' });
    expect(entry.descriptor.description).toEqual({
      zh: '上交所 ETF 目录 + 日线(周/月由日线聚合)',
      en: 'SSE ETF catalog + daily bars (weekly/monthly aggregated from daily)',
    });
    expect(entry.descriptor.assetClass).toBe('etf');
    expect(entry.descriptor.marketType).toBe('stock');
    expect(entry.descriptor.order).toBe(30);

    const venue = entry.venue!;
    expect(venue.id).toBe(entry.descriptor.id);
    expect(venue.provider).toBe('sse');
    // 上游只有日线;声明分钟周期会得到一条「支持但永远空」的源。
    expect(venue.timeframes).toEqual(['D', 'W', 'M']);
    expect(venue.maxLimit).toBe(5000);
    expect(venue.accepts!('510050')).toBe(true);
    expect(venue.accepts!('600519')).toBe(false);
    expect(typeof venue.bars).toBe('function');
    expect(typeof venue.symbols).toBe('function');

    // 卸载:注册表里的那一行要跟着 effect 消失。
    for (const dispose of disposers) dispose();
    expect(registered).toHaveLength(0);
  });

  it('服务形状不认识时只告警,不抛', () => {
    const messages = captureWarn();
    const ctx: CtxLike = {
      inject: (_deps, fn) => { fn({ get: () => ({}) }); },
    };
    expect(() => { apply(ctx); }).not.toThrow();
    expect(messages.join('\n')).toMatch(/investSources 形状不认识/);
  });

  it('注入的 context 连 get 都没有时也只告警', () => {
    const messages = captureWarn();
    const ctx: CtxLike = {
      inject: (_deps, fn) => { fn({}); },
    };
    expect(() => { apply(ctx); }).not.toThrow();
    expect(messages.join('\n')).toMatch(/没有 get/);
  });

  it('没有 ctx.inject 时也不抛(装错 profile 只该是一行日志)', () => {
    const messages = captureWarn();
    expect(() => { apply({}); }).not.toThrow();
    expect(messages.join('\n')).toMatch(/ctx\.inject 不可用/);
  });

  it('没有 effect 时仍然注册,但把「不会撤销」说出来', () => {
    const messages = captureWarn();
    const registered: SourceRegistrationLike[] = [];
    const ctx: CtxLike = {
      inject: (_deps, fn) => {
        fn({
          get: () => ({
            register: (entry: SourceRegistrationLike) => {
              registered.push(entry);
              return () => {};
            },
          }),
        });
      },
    };
    apply(ctx);
    expect(registered).toHaveLength(1);
    expect(messages.join('\n')).toMatch(/不会随卸载撤销/);
  });

  it('注册被注册表拒绝时只告警,不抛', () => {
    const messages = captureWarn();
    const ctx: CtxLike = {
      inject: (_deps, fn) => {
        fn({
          get: () => ({
            register: () => { throw new Error('数据源 sse 已经注册'); },
          }),
          effect: (run) => { run(); },
        });
      },
    };
    expect(() => { apply(ctx); }).not.toThrow();
    expect(messages.join('\n')).toMatch(/注册失败.*已经注册/);
  });
});
