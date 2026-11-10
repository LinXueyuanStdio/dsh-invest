/**
 * 注册面的三条纪律:动态注入、失败只告警、卸载可撤销。
 *
 * 这不是「调用一个函数」的测试:服务缺席/形状不符/重复注册三种情况下,**插件
 * 都不能抛** —— 它抛出去会连累整个宿主启动。
 * @module tests/register
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Venue } from 'dsh-invest';
import { registerSource, type CtxLike, type SourceRegistrationLike } from '../src/shared/register.ts';

/** 一个最小的源描述。 */
const source: SourceRegistrationLike = {
  descriptor: {
    id: 'tencent',
    label: { zh: '腾讯行情', en: 'Tencent Finance' },
    description: { zh: '腾讯 A 股 / 指数公开 K 线(前复权)', en: 'Tencent A-share / index public K-lines' },
    assetClass: 'equity',
    marketType: 'stock',
    order: 10,
  },
  venue: {
    id: 'tencent',
    provider: 'tencent',
    timeframes: ['D'],
    maxLimit: 320,
    notCoveredStatus: [],
    request: () => ({ url: 'https://example.test' }),
    parse: () => [],
  } satisfies Venue,
};

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个假 ctx:记录 inject 回调。 */
function fakeCtx(): {
  ctx: CtxLike;
  injected: { callback?: (injected: { get(name: string): unknown; effect?(fn: () => (() => void) | void): unknown }) => void };
  disposers: Array<() => void>;
} {
  const disposers: Array<() => void> = [];
  const injected: { callback?: (injected: { get(name: string): unknown; effect?(fn: () => (() => void) | void): unknown }) => void } = {};
  const ctx: CtxLike = {
    get: () => undefined,
    inject: (_deps, callback) => { injected.callback = callback; },
    effect: (fn) => {
      const disposer = fn();
      if (typeof disposer === 'function') disposers.push(disposer);
    },
  };
  return { ctx, injected, disposers };
}

describe('registerSource', () => {
  it('服务到位时 register,并随 effect 撤销', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected, disposers } = fakeCtx();
    const registered: unknown[] = [];
    const disposer = vi.fn();
    const registry = { register: (one: unknown) => { registered.push(one); return disposer; } };

    registerSource(ctx, source);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('尚未就绪'));
    injected.callback?.({ get: () => registry, effect: ctx.effect });

    expect(registered).toEqual([source]);
    expect(disposers).toHaveLength(1);
    disposers[0]?.();
    expect(disposer).toHaveBeenCalledTimes(1);
  });

  it('服务缺席/形状不符只告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerSource(ctx, source);
    injected.callback?.({ get: () => ({ nope: true }) });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('形状不认识'));
  });

  it('没有 ctx.inject 时只告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    registerSource({}, source);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ctx.inject 不可用'));
  });

  it('注册抛错(重复 id)被折成告警,不冒出去', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerSource(ctx, source);
    injected.callback?.({
      get: () => ({ register: () => { throw new Error('数据源 tencent 已经注册'); } }),
      effect: ctx.effect,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('已经注册'));
  });

  it('注册抛非 Error 时也能说清原因', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerSource(ctx, source);
    injected.callback?.({
      get: () => ({ register: () => { throw '字符串错误'; } }),
      effect: ctx.effect,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('字符串错误'));
  });

  it('没有 effect 时仍然注册,并说明不会撤销', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const registered: unknown[] = [];
    let callback: ((injected: { get(name: string): unknown }) => void) | undefined;
    registerSource({ inject: (_deps, fn) => { callback = fn; } }, source);
    callback?.({ get: () => ({ register: (one: unknown) => { registered.push(one); return () => {}; } }) });
    expect(registered).toEqual([source]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('不会随卸载撤销'));
  });

  it('effect 自己抛错也只告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerSource(ctx, source);
    injected.callback?.({
      get: () => ({ register: () => () => {} }),
      effect: () => { throw new Error('effect 坏了'); },
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('effect 坏了'));
  });
});
