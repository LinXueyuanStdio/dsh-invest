/**
 * 数据源清单的共享缓存:首帧读缓存、并发合并、失败回缓存。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadSourceRows,
  loadSources,
  peekSources,
  projectSourceInfo,
  resetSourcesStore,
  SOURCES_STORAGE_KEY,
  subscribeSources,
} from '../../src/client/sources-store.ts';

const row = (id: string) => ({
  id,
  label: { zh: id, en: id },
  assetClass: 'crypto',
  venue: { capabilities: { enumerate: true } },
});

function stubFetch(payload: unknown, ok = true): Array<{ url: string; headers?: Record<string, string> }> {
  const calls: Array<{ url: string; headers?: Record<string, string> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url, headers: init?.headers });
    return { ok, status: ok ? 200 : 500, json: async () => payload };
  }));
  return calls;
}

beforeEach(() => {
  resetSourcesStore();
  vi.unstubAllGlobals();
});

describe('sources-store', () => {
  it('首帧没有缓存:读一次,写进内存与 localStorage', async () => {
    const calls = stubFetch({ sources: [row('tencent')] });
    expect(peekSources()).toBeUndefined();
    const loaded = await loadSources();
    expect(loaded?.fromCache).toBe(false);
    expect(loaded?.sources.map((one) => one.id)).toEqual(['tencent']);
    expect(calls).toHaveLength(1);
    expect(peekSources()?.map((one) => one.id)).toEqual(['tencent']);
    expect(localStorage.getItem(SOURCES_STORAGE_KEY)).toContain('tencent');
  });

  it('并发读共用一次请求', async () => {
    const calls = stubFetch({ sources: [row('sina')] });
    const [a, b] = await Promise.all([loadSources(), loadSources()]);
    expect(a?.sources[0]?.id).toBe('sina');
    expect(b?.sources[0]?.id).toBe('sina');
    expect(calls).toHaveLength(1);
  });

  it('原始行与投影共用一次请求', async () => {
    const calls = stubFetch({ sources: [row('sina')] });
    const [rows, loaded] = await Promise.all([loadSourceRows(), loadSources()]);
    expect(rows.rows).toHaveLength(1);
    expect(loaded?.sources[0]?.id).toBe('sina');
    expect(calls).toHaveLength(1);
  });

  it('60 秒内重复读不再请求', async () => {
    const calls = stubFetch({ sources: [row('sina')] });
    await loadSources();
    await loadSources();
    expect(calls).toHaveLength(1);
  });

  it('刷新页面后从 localStorage 水合', async () => {
    resetSourcesStore();
    localStorage.setItem(SOURCES_STORAGE_KEY, JSON.stringify({ at: Date.now(), sources: [row('sse')] }));
    expect(peekSources()?.map((one) => one.id)).toEqual(['sse']);
  });

  it('存储写坏时当作没有缓存', async () => {
    resetSourcesStore();
    localStorage.setItem(SOURCES_STORAGE_KEY, '{not json');
    expect(peekSources()).toBeUndefined();
  });

  it('请求失败回缓存;没有缓存时 undefined', async () => {
    stubFetch({ sources: [row('tencent')] });
    await loadSources();
    stubFetch({}, false);
    const fallback = await loadSources();
    expect(fallback?.sources[0]?.id).toBe('tencent');
    expect(fallback?.fromCache).toBe(true);
    resetSourcesStore();
    const bare = await loadSources();
    expect(bare).toBeUndefined();
  });

  it('新数据替换清单时通知订阅者', async () => {
    stubFetch({ sources: [row('a')] });
    let seen = 0;
    const off = subscribeSources(() => { seen += 1; });
    await loadSources();
    expect(seen).toBe(1);
    off();
    vi.unstubAllGlobals();
    stubFetch({ sources: [row('b')] });
    await loadSources();
    expect(seen).toBe(1);
  });

  it('投影认不出的行被丢弃', () => {
    expect(projectSourceInfo({ id: '' })).toBeUndefined();
    expect(projectSourceInfo({ id: 'x', label: { zh: '', en: '' } })?.label).toEqual({ zh: 'x', en: 'x' });
  });
});
