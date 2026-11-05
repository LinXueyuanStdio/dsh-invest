import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { DetailFetchJson, DetailPorts } from 'dsh-invest';
import {
  eastmoneyDetailProvider,
  parseEastmoneyNews,
  resetEastmoneyDetailQueue,
} from '../src/host/detail.ts';

const NOW = Date.parse('2026-11-05T12:00:00+08:00');

function bodyOf(rows: unknown[], hitsTotal = rows.length) {
  return { result: { cmsArticleWebOld: rows }, hitsTotal };
}

function newsRow(index: number) {
  return {
    code: `n${index}`,
    title: `<em>标题</em>${index}`,
    content: `<p>摘要 ${index}</p>`,
    date: '2026-11-05 10:30:00',
    mediaName: '证券时报',
    url: `https://example.com/${index}`,
  };
}

function ports(fetchJson: DetailFetchJson): DetailPorts {
  return { fetchJson, now: () => NOW, warn: () => {} };
}

beforeEach(() => { resetEastmoneyDetailQueue(); });

describe('eastmoney news provider', () => {
  test('解析标题/摘要/来源/时间/URL，pageSize+nextCursor', async () => {
    const mock = vi.fn(async () => ({ status: 200, body: bodyOf([newsRow(1), newsRow(2)], 5) }));
    const fetchJson = mock as unknown as DetailFetchJson;
    const result = await eastmoneyDetailProvider().news!(
      { venue: 'tencent', ticker: '600519', locale: 'zh', limit: 2 },
      ports(fetchJson),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items).toHaveLength(2);
    expect(result.data.items[0]).toMatchObject({
      id: 'n1',
      title: '标题1',
      summary: '摘要 1',
      source: '证券时报',
      url: 'https://example.com/1',
      kind: 'news',
    });
    expect(result.data.nextCursor).toBe('2');
    expect(result.asOf).toBe(Date.parse('2026-11-05T10:30:00+08:00'));
    const [url] = mock.mock.calls[0] as unknown as [string];
    expect(decodeURIComponent(url)).toContain('"pageIndex":1');
    expect(decodeURIComponent(url)).toContain('"pageSize":2');
  });

  test('空列表是 ok:true 空 items，不是 error', async () => {
    const fetchJson = vi.fn(async () => ({ status: 200, body: bodyOf([], 0) })) as unknown as DetailFetchJson;
    const result = await eastmoneyDetailProvider().news!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      ports(fetchJson),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items).toEqual([]);
    expect(result.data.nextCursor).toBeUndefined();
  });

  test('404 → not-covered；429 → rate-limited', async () => {
    const missing = vi.fn(async () => ({ status: 404, body: {} })) as unknown as DetailFetchJson;
    expect(await eastmoneyDetailProvider().news!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      ports(missing),
    )).toMatchObject({ ok: false, code: 'not-covered' });

    resetEastmoneyDetailQueue();
    const limited = vi.fn(async () => ({ status: 429, body: {} })) as unknown as DetailFetchJson;
    expect(await eastmoneyDetailProvider().news!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      ports(limited),
    )).toMatchObject({ ok: false, code: 'rate-limited', retryable: true });
  });

  test('只认沪深 A 股', () => {
    const provider = eastmoneyDetailProvider();
    expect(provider.accepts({ venue: 'tencent', ticker: '600519' })).toBe(true);
    expect(provider.accepts({ venue: 'tencent', ticker: '510300' })).toBe(false);
    expect(provider.accepts({ venue: 'tencent', ticker: '700.HK' })).toBe(false);
  });

  test('东财请求串行：两次调用至少隔 1s', async () => {
    vi.useFakeTimers();
    try {
      const times: number[] = [];
      const fetchJson = vi.fn(async () => {
        times.push(Date.now());
        return { status: 200, body: bodyOf([newsRow(1)]) };
      }) as unknown as DetailFetchJson;
      const provider = eastmoneyDetailProvider();
      const first = provider.news!({ venue: 'tencent', ticker: '600519', locale: 'zh' }, ports(fetchJson));
      const second = provider.news!({ venue: 'tencent', ticker: '600519', locale: 'zh' }, ports(fetchJson));
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(1_500);
      await Promise.all([first, second]);
      expect(times).toHaveLength(2);
      expect((times[1] as number) - (times[0] as number)).toBeGreaterThanOrEqual(1_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('parseEastmoneyNews', () => {
  test('坏行被跳过，URL 只留 http(s)', () => {
    const parsed = parseEastmoneyNews({
      result: { cmsArticleWebOld: [
        { title: '', url: 'https://x' },
        { title: 'ok', content: '', mediaName: '', date: 'bad', url: 'javascript:alert(1)' },
      ] },
      hitsTotal: 1,
    }, NOW);
    expect(parsed.feed.items).toHaveLength(1);
    expect(parsed.feed.items[0]?.url).toBeUndefined();
    expect(parsed.feed.items[0]?.source).toBe('东方财富');
  });
});
