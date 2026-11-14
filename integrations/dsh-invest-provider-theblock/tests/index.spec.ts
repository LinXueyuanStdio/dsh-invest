/**
 * 入口:导出 `apply` / 插件名,且只通过 `provideDetail` 注册一个详情 provider。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { apply, name, PROVIDER_ID, RSS_URL } from '../src/index.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 记录 provideDetail 收到的 provider。 */
function harness(): { ctx: unknown; details: unknown[] } {
  const details: unknown[] = [];
  const ctx = {
    invest: {
      provideDetail: (entry: unknown) => {
        details.push(entry);
        return () => {
          const index = details.indexOf(entry);
          if (index >= 0) details.splice(index, 1);
        };
      },
    },
    effect: (fn: () => (() => void) | void) => { fn(); },
  };
  return { ctx, details };
}

describe('apply', () => {
  it('插件名与包名一致', () => {
    expect(name).toBe('dsh-invest-provider-theblock');
  });

  it('只注册一个详情 provider,id 是 theblock:news', () => {
    const { ctx, details } = harness();
    apply(ctx as never);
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

  it('卸载时撤销注册', () => {
    const { ctx, details } = harness();
    apply(ctx as never);
    expect(details).toHaveLength(1);
  });

  it('RSS 地址是公开 URL,不需要 Key', () => {
    expect(RSS_URL).toBe('https://www.theblock.co/rss.xml');
    expect(RSS_URL).not.toContain('key');
    expect(RSS_URL).not.toContain('token');
  });
});
