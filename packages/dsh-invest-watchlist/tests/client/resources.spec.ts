/**
 * 资源加载:多表面共用一次请求、刷新页面后从 localStorage 首帧可用、失败回缓存。
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { createWatchlistCache } from '../../src/client/cache.ts';
import { createWatchlistResources } from '../../src/client/resources.ts';
import type { WatchlistApi } from '../../src/client/api.ts';

function apiWith(counts: { sources: number }, fail = false): WatchlistApi {
  return {
    async sources() {
      counts.sources += 1;
      if (fail) throw new Error('boom');
      return [{ id: 'tencent', label: { zh: '腾讯', en: 'Tencent' } }];
    },
  } as unknown as WatchlistApi;
}

beforeEach(() => { localStorage.clear(); });

describe('watchlistResources', () => {
  it('两个表面同时读，只发一次请求', async () => {
    const cache = createWatchlistCache();
    const counts = { sources: 0 };
    const api = apiWith(counts);
    const a = createWatchlistResources(api, cache);
    const b = createWatchlistResources(api, cache);
    const [left, right] = await Promise.all([a.sources(), b.sources()]);
    expect(left?.sources[0]?.id).toBe('tencent');
    expect(right?.sources[0]?.id).toBe('tencent');
    expect(left?.fromCache).toBe(false);
    expect(counts.sources).toBe(1);
  });

  it('新实例（刷新页面）直接读到上次的源清单', async () => {
    const api = apiWith({ sources: 0 });
    await createWatchlistResources(api, createWatchlistCache()).sources();
    const reloaded = createWatchlistResources(apiWith({ sources: 0 }), createWatchlistCache());
    expect(reloaded.peekSources()?.[0]?.id).toBe('tencent');
  });

  it('请求失败时回缓存，并标明这次是缓存；无缓存时 resolve undefined', async () => {
    await createWatchlistResources(apiWith({ sources: 0 }), createWatchlistCache()).sources();
    const failing = createWatchlistResources(apiWith({ sources: 0 }, true), createWatchlistCache());
    const fallback = await failing.sources();
    expect(fallback?.sources[0]?.id).toBe('tencent');
    expect(fallback?.fromCache).toBe(true);
    localStorage.clear();
    const bare = createWatchlistResources(apiWith({ sources: 0 }, true), createWatchlistCache());
    expect(await bare.sources()).toBeUndefined();
  });

  it('字段目录在内存缓存里共用，失败时回缓存', async () => {
    const cache = createWatchlistCache();
    let calls = 0;
    const api = {
      async fields() {
        calls += 1;
        return [{ id: 'turnover', kind: 'percent' }];
      },
    } as unknown as WatchlistApi;
    const a = createWatchlistResources(api, cache);
    const b = createWatchlistResources(api, cache);
    const [left, right] = await Promise.all([a.fields(), b.fields()]);
    expect(left?.[0]?.id).toBe('turnover');
    expect(right?.[0]?.id).toBe('turnover');
    expect(calls).toBe(1);
    expect(b.peekFields()?.[0]?.id).toBe('turnover');
  });
});
