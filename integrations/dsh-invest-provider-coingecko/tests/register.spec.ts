/**
 * 注册面的三条纪律:动态注入、失败只告警、卸载可撤销。
 *
 * 这不是「调用一个函数」的测试:服务缺席/形状不符/重复注册三种情况下,**插件
 * 都不能抛** —— 它抛出去会连累整个宿主启动。
 * @module tests/register
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DetailProvider } from 'dsh-invest';
import { coingeckoDetailProvider } from '../src/host/detail.ts';
import {
  registerAll,
  registerDetailProvider,
  type CtxLike,
} from '../src/shared/register.ts';
import { fixedAuth } from './helpers.ts';

/** 一个永远不用解析凭据的 provider。 */
const provider: DetailProvider = coingeckoDetailProvider({ auth: fixedAuth(undefined) });

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个假 ctx:记录 inject 回调。 */
function fakeCtx(): {
  ctx: CtxLike;
  injected: Array<{
    services: readonly string[];
    callback?: (injected: {
      get(name: string): unknown;
      effect?(fn: () => (() => void) | void): unknown;
    }) => void;
  }>;
  disposers: Array<() => void>;
} {
  const disposers: Array<() => void> = [];
  const injected: Array<{
    services: readonly string[];
    callback?: (injected: {
      get(name: string): unknown;
      effect?(fn: () => (() => void) | void): unknown;
    }) => void;
  }> = [];
  const ctx: CtxLike = {
    get: () => undefined,
    inject: (services, callback) => { injected.push({ services, callback }); },
    effect: (fn) => {
      const disposer = fn();
      if (typeof disposer === 'function') disposers.push(disposer);
    },
  };
  return { ctx, injected, disposers };
}

describe('registerDetailProvider', () => {
  it('服务到位时 register,并随 effect 撤销', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected, disposers } = fakeCtx();
    const registered: unknown[] = [];
    const disposer = vi.fn();
    const registry = { register: (one: unknown) => { registered.push(one); return disposer; } };

    registerDetailProvider(ctx, provider);
    injected[0]?.callback?.({ get: () => registry, effect: ctx.effect });

    expect(registered).toEqual([provider]);
    expect(disposers).toHaveLength(1);
    disposers[0]?.();
    expect(disposer).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('服务缺席/形状不符只告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerDetailProvider(ctx, provider);
    injected[0]?.callback?.({ get: () => ({ nope: true }) });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('形状不认识'));
  });

  it('没有 ctx.inject 时只告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    registerDetailProvider({}, provider);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ctx.inject 不可用'));
  });

  it('注册表抛错(同 id 已注册)只告警,不冒到 apply', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerDetailProvider(ctx, provider);
    injected[0]?.callback?.({
      get: () => ({ register: () => { throw new Error('详情 provider coingecko:profile 已经注册'); } }),
      effect: ctx.effect,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('可能同 id 已注册'));
  });

  it('没有 effect 时仍然注册,但把「不会撤销」说出来', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const register = vi.fn(() => () => { /* disposer */ });
    // 注入作用域与 ctx 都没有 effect:插件仍然注册,只是没有卸载钩子。
    registerDetailProvider({
      inject: (_services, callback) => callback({ get: () => ({ register }) }),
    }, provider);
    expect(register).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('不会随卸载撤销'));
  });
});

describe('registerAll', () => {
  it('只注入 investDetails,空面不注入', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerAll(ctx, { details: [provider] });
    expect(injected.map((one) => one.services)).toEqual([['investDetails']]);

    const empty = fakeCtx();
    registerAll(empty.ctx, {});
    expect(empty.injected).toHaveLength(0);
  });

  it('多条 provider 的 disposer 也随 effect 撤销', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected, disposers } = fakeCtx();
    const disposersOfRegistry = [vi.fn(), vi.fn()];
    let index = 0;
    const register = vi.fn(() => disposersOfRegistry[index++]!);
    registerAll(ctx, { details: [provider, provider] });
    injected[0]?.callback?.({ get: () => ({ register }), effect: ctx.effect });
    expect(register).toHaveBeenCalledTimes(2);
    disposers[0]?.();
    expect(disposersOfRegistry[0]).toHaveBeenCalledTimes(1);
    expect(disposersOfRegistry[1]).toHaveBeenCalledTimes(1);
  });
});
