/**
 * 数据源清单的共享缓存:首帧读缓存、并发合并、失败回缓存。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadSourceInfo,
  loadSourceInfos,
  loadSourceRows,
  loadSources,
  peekSources,
  projectSourceInfo,
  resetSourcesStore,
  SOURCES_STORAGE_KEY,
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

/** 按 URL 分派的替身；返回调用过的 URL。 */
function stubRoutes(
  handler: (url: string) => { ok: boolean; status: number; json(): Promise<unknown> },
): string[] {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    return handler(url);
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

  it('窄投影与完整投影共用同一次请求与一份快照', async () => {
    const calls = stubFetch({
      sources: [{
        id: 'tencent',
        label: { zh: '腾讯行情', en: 'Tencent Finance' },
        venue: { id: 'tencent', timeframes: ['D'], maxLimit: 320 },
      }],
    });
    const [narrow, infos] = await Promise.all([loadSources(), loadSourceInfos()]);
    expect(calls).toHaveLength(1);
    expect(narrow?.sources[0]?.label).toEqual({ zh: '腾讯行情', en: 'Tencent Finance' });
    expect(infos[0]?.venue?.timeframes).toEqual(['D']);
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

  it('投影认不出的行被丢弃', () => {
    expect(projectSourceInfo({ id: '' })).toBeUndefined();
    expect(projectSourceInfo({ id: 'x', label: { zh: '', en: '' } })?.label).toEqual({ zh: 'x', en: 'x' });
  });
});

describe('loadSourceInfo（单条）', () => {
  const fullRow = {
    id: 'tencent',
    label: { zh: '腾讯行情', en: 'Tencent Finance' },
    assetClass: 'equity',
    venue: { id: 'tencent', timeframes: ['1', 'D'], maxLimit: 320 },
  };

  it('清单不在内存时只请求这一条，不拉整表', async () => {
    const calls = stubRoutes(() => ({ ok: true, status: 200, json: async () => ({ sources: [fullRow] }) }));
    const info = await loadSourceInfo('tencent');
    expect(info?.id).toBe('tencent');
    expect(info?.venue?.timeframes).toEqual(['1', 'D']);
    expect(calls).toEqual(['/dsh-invest/sources/tencent']);
  });

  it('清单已在 60 秒窗口内时直接从内存拿，不再请求', async () => {
    const calls = stubRoutes((url) => (url === '/dsh-invest/sources'
      ? { ok: true, status: 200, json: async () => ({ sources: [row('tencent')] }) }
      : { ok: false, status: 404, json: async () => ({ code: 'not-found' }) }));
    await loadSources();
    const info = await loadSourceInfo('tencent');
    expect(info?.id).toBe('tencent');
    expect(calls).toEqual(['/dsh-invest/sources']);
  });

  it('并发单条读共用一次请求', async () => {
    const calls = stubRoutes(() => ({ ok: true, status: 200, json: async () => ({ sources: [fullRow] }) }));
    const [a, b] = await Promise.all([loadSourceInfo('tencent'), loadSourceInfo('tencent')]);
    expect(a?.id).toBe('tencent');
    expect(b?.id).toBe('tencent');
    expect(calls).toHaveLength(1);
  });

  it('宿主 404 回 undefined（源真的没有了，不回退旧快照）', async () => {
    stubRoutes(() => ({ ok: false, status: 404, json: async () => ({ message: '没有这个数据源' }) }));
    await expect(loadSourceInfo('gone')).resolves.toBeUndefined();
  });

  it('读失败不抛给展示面', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    await expect(loadSourceInfo('tencent')).resolves.toBeUndefined();
  });

  it('单条读失败时回清单快照（过期也比没有强）', async () => {
    let failed = false;
    const calls = stubRoutes((url) => {
      if (!failed && url === '/dsh-invest/sources') {
        return { ok: true, status: 200, json: async () => ({ sources: [fullRow] }) };
      }
      return { ok: false, status: 500, json: async () => ({ message: '注册表坏了' }) };
    });
    await loadSources();
    failed = true;
    // 把清单快照推到 60 秒窗口外，单条请求才会真的发生。
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 61_000);
    try {
      const info = await loadSourceInfo('tencent');
      expect(info?.id).toBe('tencent');
      expect(calls).toEqual(['/dsh-invest/sources', '/dsh-invest/sources/tencent']);
    } finally {
      vi.useRealTimers();
    }
  });
});
