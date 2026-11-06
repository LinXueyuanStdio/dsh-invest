/**
 * 注册面的纪律:动态注入、失败只告警、卸载可撤销。
 *
 * 这不是「调用一个函数」的测试:服务缺席/形状不符/重复注册三种情况下,**插件
 * 都不能抛** —— 它抛出去会连累整个宿主启动。
 *
 * @module tests/register
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DetailProvider } from 'dsh-invest';
import { coindeskDetailProvider } from '../src/host/detail.ts';
import { registerDetails, type CtxLike, type InjectedCtxLike } from '../src/shared/register.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 一张只记账的注册表。 */
function table<T>() {
  const entries: T[] = [];
  return {
    entries,
    register(entry: T) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

/** 造一个假 ctx:记录 inject 回调与 effect disposer。 */
function fakeCtx(): {
  ctx: CtxLike;
  injected: Array<{
    services: readonly string[];
    callback?: (injected: InjectedCtxLike) => void;
  }>;
  disposers: Array<() => void>;
} {
  const disposers: Array<() => void> = [];
  const injected: Array<{
    services: readonly string[];
    callback?: (injected: InjectedCtxLike) => void;
  }> = [];
  const ctx: CtxLike = {
    get: () => undefined,
    inject: (services, callback) => {
      injected.push({ services, callback });
    },
    effect: (fn) => {
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
  };
  return { ctx, injected, disposers };
}

describe('registerDetails', () => {
  it('服务到位时注册,并随 effect 撤销', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected, disposers } = fakeCtx();
    const registry = table<DetailProvider>();

    registerDetails(ctx, [coindeskDetailProvider()]);
    expect(injected).toHaveLength(1);
    expect(injected[0]?.services).toEqual(['investDetails']);

    injected[0]?.callback?.({ get: () => registry, effect: ctx.effect });
    expect(registry.entries).toHaveLength(1);
    expect(registry.entries[0]?.id).toBe('coindesk:news');
    expect(registry.entries[0]?.priority).toBe(40);
    expect(disposers).toHaveLength(1);

    disposers[0]?.();
    expect(registry.entries).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('服务缺席只告警,不抛', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();

    expect(() => registerDetails(ctx, [coindeskDetailProvider()])).not.toThrow();
    injected[0]?.callback?.({ get: () => undefined, effect: ctx.effect });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('形状不认识'));
  });

  it('注册表形状不对(没有 register)也只告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerDetails(ctx, [coindeskDetailProvider()]);
    injected[0]?.callback?.({ get: () => ({ nope: true }), effect: ctx.effect });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('形状不认识'));
  });

  it('注册表抛错(同 id 已注册)只告警,不冒到 apply', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, injected } = fakeCtx();
    registerDetails(ctx, [coindeskDetailProvider()]);
    injected[0]?.callback?.({
      get: () => ({ register: () => { throw new Error('详情 provider coindesk:news 已经注册'); } }),
      effect: ctx.effect,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('可能同 id 已注册'));
  });

  it('没有 ctx.inject 时只告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => registerDetails({}, [coindeskDetailProvider()])).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ctx.inject 不可用'));
  });

  it('没有 effect 时仍然注册,但把「不会撤销」说出来', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const registry = table<DetailProvider>();
    registerDetails({
      inject: (_services, callback) => callback({ get: () => registry }),
    }, [coindeskDetailProvider()]);
    expect(registry.entries).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('不会随卸载撤销'));
  });

  it('空列表不注入', () => {
    const { ctx, injected } = fakeCtx();
    registerDetails(ctx, []);
    expect(injected).toHaveLength(0);
  });
});
