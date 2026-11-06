/**
 * 插件入口:只注册 investDetails、日志不泄漏 Key、服务缺席也不抛。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { apply, name } from '../src/index.ts';
import type { CtxLike } from '../src/shared/register.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个只记录注入的 ctx。 */
function fakeCtx(): {
  ctx: CtxLike;
  services: string[][];
  injected: Array<{ get(name: string): unknown; effect?(fn: () => (() => void) | void): unknown }>;
} {
  const services: string[][] = [];
  const injected: Array<{ get(name: string): unknown; effect?(fn: () => (() => void) | void): unknown }> = [];
  const ctx: CtxLike = {
    get: () => undefined,
    inject: (deps, callback) => {
      services.push([...deps]);
      injected.push({ get: () => ({ register: () => () => { /* disposer */ } }), effect: (fn) => fn() });
      // 让回调在注入时执行,模拟 cordis 的到达时序。
      callback(injected[injected.length - 1]!);
    },
  };
  return { ctx, services, injected };
}

describe('apply', () => {
  it('插件名是包名', () => {
    expect(name).toBe('dsh-invest-provider-coingecko');
  });

  it('只注入 investDetails,并注册 coingecko:profile', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, services } = fakeCtx();
    expect(() => apply(ctx, { apiKeyEnv: 'MY_COINGECKO_KEY' })).not.toThrow();
    expect(services).toEqual([['investDetails']]);
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('coingecko:profile'));
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('MY_COINGECKO_KEY'));
  });

  it('配了明文 Key 时日志只说来源,不回显值', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx } = fakeCtx();
    apply(ctx, { apiKey: 'super-secret-value' });
    const logged = info.mock.calls.map((one) => String(one[0])).join('\n');
    expect(logged).toContain('配置明文 apiKey');
    expect(logged).not.toContain('super-secret-value');
  });

  it('ctx 什么都没有时只告警,不抛', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => apply({})).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ctx.inject 不可用'));
  });
});
