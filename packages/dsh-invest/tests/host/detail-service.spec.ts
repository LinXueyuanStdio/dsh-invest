import { describe, expect, test, vi } from 'vitest';
import { createDetailRegistry } from '../../src/host/detail/registry.ts';
import { createDetailService } from '../../src/host/detail/service.ts';
import type {
  DetailProvider,
  DetailQuery,
  DetailResult,
  NewsFeed,
} from '../../src/shared/detail.ts';

const query: DetailQuery = { venue: 'tencent', ticker: '600519', locale: 'zh' };

function provider(id: string, news: DetailProvider['news'], extra: Partial<DetailProvider> = {}): DetailProvider {
  return { id, label: { zh: id, en: id }, accepts: () => true, news, ...extra };
}

function ok(items: number): DetailResult<NewsFeed> {
  return {
    ok: true,
    data: { items: Array.from({ length: items }, (_, i) => ({
      id: `${i}`,
      title: `t${i}`,
      source: 's',
      publishedAt: i,
    })) },
    asOf: 10,
  };
}

function serviceOf(providers: readonly DetailProvider[], options: {
  now?: () => number;
  fetchJsonFor?: () => Promise<never>;
} = {}) {
  const registry = createDetailRegistry();
  for (const item of providers) registry.register(item);
  let clock = 1_000;
  const now = options.now ?? (() => clock);
  return {
    registry,
    advance: (ms: number) => { clock += ms; },
    service: createDetailService({
      registry,
      fetchJsonFor: options.fetchJsonFor ?? (async () => async () => ({ status: 200, body: {} })),
      now,
      warn: () => {},
    }),
  };
}

describe('createDetailService', () => {
  test('首选成功：返回 source / asOf / fetchedAt', async () => {
    const news = vi.fn(async () => ok(2));
    const { service } = serviceOf([provider('a:news', news)]);
    const result = await service.read('news', query, {});
    expect(result).toMatchObject({
      ok: true,
      section: 'news',
      source: { id: 'a:news' },
      asOf: 10,
      fetchedAt: 1_000,
    });
    expect(news).toHaveBeenCalledTimes(1);
  });

  test('not-covered 回退到下一个 provider', async () => {
    const first = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ({
      ok: false, code: 'not-covered', message: 'no',
    }));
    const second = vi.fn(async () => ok(1));
    const { service } = serviceOf([provider('a:first', first), provider('a:second', second)]);
    const result = await service.read('news', query, {});
    expect(result.ok).toBe(true);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  test('全部 not-covered 返回 not-covered 且不可重试', async () => {
    const first = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ({
      ok: false, code: 'not-covered', message: 'first',
    }));
    const second = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ({
      ok: false, code: 'not-covered', message: 'second',
    }));
    const { service } = serviceOf([provider('a:first', first), provider('a:second', second)]);
    const result = await service.read('news', query, {});
    expect(result).toMatchObject({ ok: false, code: 'not-covered', retryable: false, message: 'second' });
  });

  test('not-covered + unavailable 全部失败 → not-covered，不把 unavailable 当结论', async () => {
    const first = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ({
      ok: false, code: 'not-covered', message: 'no',
    }));
    const second = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ({
      ok: false, code: 'unavailable', message: 'creds', retryable: true,
    }));
    const { service } = serviceOf([provider('a:first', first), provider('a:second', second)]);
    const result = await service.read('news', query, {});
    expect(result).toMatchObject({ ok: false, code: 'not-covered', retryable: false });
  });

  test('upstream-error 回退；全部失败返回记住的第一个非 not-covered', async () => {
    const first = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ({
      ok: false, code: 'upstream-error', message: 'boom', retryable: true,
    }));
    const second = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ({
      ok: false, code: 'not-covered', message: 'no',
    }));
    const { service } = serviceOf([provider('a:first', first), provider('a:second', second)]);
    const result = await service.read('news', query, {});
    expect(result).toMatchObject({ ok: false, code: 'upstream-error', retryable: true, message: 'boom' });
  });

  test('provider 注册后缓存失效：晚到的高优先级源不会被旧缓存挡住', async () => {
    const low = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ok(1));
    const { service, registry } = serviceOf([provider('a:low', low)]);
    const first = await service.read('news', query, {});
    expect(first.ok && first.source.id).toBe('a:low');
    const high = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ok(2));
    registry.register({ ...provider('a:high', high), priority: 10 });
    const second = await service.read('news', query, {});
    expect(second.ok && second.source.id).toBe('a:high');
    expect(high).toHaveBeenCalledTimes(1);
  });

  test('成功结果缓存 TTL；失败不缓存', async () => {
    const news = vi.fn(async () => ok(1));
    const { service, advance } = serviceOf([provider('a:news', news)]);
    await service.read('news', query, {});
    advance(1_000);
    await service.read('news', query, {});
    expect(news).toHaveBeenCalledTimes(1);
    advance(61_000);
    await service.read('news', query, {});
    expect(news).toHaveBeenCalledTimes(2);

    const failing = vi.fn(async (): Promise<DetailResult<NewsFeed>> => ({
      ok: false, code: 'upstream-error', message: 'x', retryable: true,
    }));
    const bad = serviceOf([provider('a:bad', failing)]);
    await bad.service.read('news', query, {});
    await bad.service.read('news', query, {});
    expect(failing).toHaveBeenCalledTimes(2);
  });

  test('同 key 并发只打一次 provider', async () => {
    let release!: (value: DetailResult<NewsFeed>) => void;
    const pending = new Promise<DetailResult<NewsFeed>>((resolve) => { release = resolve; });
    const news = vi.fn(() => pending);
    const { service } = serviceOf([provider('a:news', news)]);
    const first = service.read('news', query, {});
    const second = service.read('news', query, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(news).toHaveBeenCalledTimes(1);
    release(ok(1));
    await expect(first).resolves.toMatchObject({ ok: true });
    await expect(second).resolves.toMatchObject({ ok: true });
  });

  test('缓存 key 含 locale / limit / cursor', async () => {
    const news = vi.fn(async () => ok(1));
    const { service } = serviceOf([provider('a:news', news)]);
    await service.read('news', query, {});
    await service.read('news', { ...query, locale: 'en' }, {});
    await service.read('news', { ...query, limit: 2, cursor: '2' }, {});
    expect(news).toHaveBeenCalledTimes(3);
  });

  test('fetchJsonFor 拒绝 → upstream-error 可重试', async () => {
    const news = vi.fn(async () => ok(1));
    const { service } = serviceOf([provider('a:news', news)], {
      fetchJsonFor: async () => { throw new Error('no config'); },
    });
    const result = await service.read('news', query, {});
    expect(result).toMatchObject({ ok: false, code: 'upstream-error', retryable: true });
    expect(news).not.toHaveBeenCalled();
  });

  test('accepts 抛错不阻断其他 provider', async () => {
    const good = vi.fn(async () => ok(1));
    const { service } = serviceOf([
      provider('a:bad', async () => ok(1), { accepts: () => { throw new Error('bad'); } }),
      provider('a:good', good),
    ]);
    const result = await service.read('news', query, {});
    expect(result.ok).toBe(true);
    expect(good).toHaveBeenCalledTimes(1);
  });
});
