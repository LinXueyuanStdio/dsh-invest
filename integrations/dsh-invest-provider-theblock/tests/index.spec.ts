/**
 * 入口:导出 `apply` / 插件名,且只注册一个 `investDetails` provider。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { apply, name, PROVIDER_ID, RSS_URL } from '../src/index.ts';
import type { CtxLike } from '../src/shared/register.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 记录 `investDetails` 收到的注册项。 */
function harness(): { ctx: CtxLike; details: unknown[]; services: string[][] } {
  const details: unknown[] = [];
  const services: string[][] = [];
  const ctx: CtxLike = {
    get: () => undefined,
    inject: (deps, callback) => {
      services.push([...deps]);
      callback({
        get: () => ({
          register: (entry: unknown) => {
            details.push(entry);
            return () => { /* disposer */ };
          },
        }),
        effect: (fn) => { fn(); },
      });
    },
    effect: (fn) => { fn(); },
  };
  return { ctx, details, services };
}

describe('apply', () => {
  it('插件名与包名一致', () => {
    expect(name).toBe('dsh-invest-provider-theblock');
  });

  it('只注册一个详情 provider,id 是 theblock:news', () => {
    const { ctx, details, services } = harness();
    apply(ctx);
    expect(services).toEqual([['investDetails']]);
    expect(details).toHaveLength(1);
    const provider = details[0] as {
      id: string;
      label: { zh: string; en: string };
      priority: number;
      news?: unknown;
      profile?: unknown;
      depth?: unknown;
    };
    expect(provider.id).toBe(PROVIDER_ID);
    expect(provider.label).toEqual({ zh: 'The Block', en: 'The Block' });
    expect(provider.priority).toBe(45);
    expect(typeof provider.news).toBe('function');
    expect(provider.profile).toBeUndefined();
    expect(provider.depth).toBeUndefined();
  });

  it('没有 ctx.inject 时只告警,不抛', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => apply({})).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ctx.inject 不可用'));
  });

  it('RSS 地址是公开 URL,不需要 Key', () => {
    expect(RSS_URL).toBe('https://www.theblock.co/rss.xml');
    expect(RSS_URL).not.toContain('key');
    expect(RSS_URL).not.toContain('token');
  });
});
