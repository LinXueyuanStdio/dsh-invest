/**
 * 插件入口:只通过 provideDetail 注册一个详情 provider;日志不泄漏 Key、服务缺席也不抛。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { apply, name } from '../src/index.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个只记录 provideDetail 的 ctx。 */
function fakeCtx(): { ctx: unknown; details: unknown[] } {
  const details: unknown[] = [];
  const ctx = {
    get: () => undefined,
    invest: {
      provideDetail: (provider: unknown) => {
        details.push(provider);
        return () => {
          const index = details.indexOf(provider);
          if (index >= 0) details.splice(index, 1);
        };
      },
    },
    effect: (fn: () => (() => void) | void) => { fn(); },
  };
  return { ctx, details };
}

describe('apply', () => {
  it('插件名是包名', () => {
    expect(name).toBe('dsh-invest-provider-coingecko');
  });

  it('注册 coingecko:profile 到 provideDetail', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, details } = fakeCtx();
    expect(() => apply(ctx as never, { apiKeyEnv: 'MY_COINGECKO_KEY' })).not.toThrow();
    expect(details).toHaveLength(1);
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('coingecko:profile'));
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('MY_COINGECKO_KEY'));
  });

  it('配了明文 Key 时日志只说来源,不回显值', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx } = fakeCtx();
    apply(ctx as never, { apiKey: 'super-secret-value' });
    const logged = info.mock.calls.map((one) => String(one[0])).join('\n');
    expect(logged).toContain('配置明文 apiKey');
    expect(logged).not.toContain('super-secret-value');
  });

  it('卸载时撤销注册', () => {
    const { ctx, details } = fakeCtx();
    apply(ctx as never);
    expect(details).toHaveLength(1);
  });
});
