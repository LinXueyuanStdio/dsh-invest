/**
 * `viben:today` 的 host dataset 与卡片元数据。
 *
 * 只碰替身出站口(`EgressPort.fetchJson`),不碰网络:上游 JSON 由 fixture 注入。
 * 断言的是**载荷契约**(哪些字段来自上游哪一格、缺了怎么处理)与错误分类
 * (429 是限速而不是普通失败),不重测 `normalizeFeed` 的字段名映射 ——
 * 那是 `host/viben.ts` 的用例。
 *
 * @module tests/host/datasets
 */

import { describe, expect, it } from 'vitest';
import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import {
  createVibenDatasetProviders,
  FeedError,
  todayRowsOf,
  vibenCardRegistrations,
} from '../../src/host/datasets.ts';
import {
  TODAY_DATASET,
  TODAY_DEFAULT_LIMIT,
  TODAY_LIMIT_MAX,
  TODAY_LIMIT_MIN,
} from '../../src/shared/datasets.ts';
import { normalizeFeed } from '../../src/host/viben.ts';
import type { VibenFeedPayload } from '../../src/shared/wire.ts';

/** 一条动态(与 `apps/web` 的 `moment` 嵌套一致)。 */
function item(options: {
  readonly id?: string;
  readonly body?: string;
  readonly author?: string;
  readonly likeCount?: number;
  readonly topics?: readonly string[];
  readonly createdAt?: string;
  readonly attachment?: string;
} = {}): Record<string, unknown> {
  return {
    moment: {
      id: options.id ?? 'm1',
      body: options.body ?? '今天只做了一笔 BTC 的日内。',
      created_at: options.createdAt ?? '2026-11-19T01:00:00.000Z',
      like_count: options.likeCount ?? 12,
      comment_count: 2,
      repost_count: 1,
    },
    author: { user_slug: 'xichen', display_name: options.author ?? '兮尘', avatar_url: null },
    topics: options.topics ?? ['BTC'],
    attachments: options.attachment === undefined ? [] : [{ title: options.attachment }],
  };
}

/** 一页动态。 */
function feed(items: readonly unknown[]): Record<string, unknown> {
  return { items, next_cursor: null, has_more: false, feed_type: 'latest', fallback_feed_type: null };
}

/** 一次出站结果。 */
type Reply = { readonly status: number; readonly body: unknown };

/** 替身出站口:记账 + 返回固定结果(或抛网络错)。 */
function collect(options: {
  readonly reply?: Reply;
  readonly error?: Error;
}): { readonly port: EgressPort; readonly calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    port: {
      async fetchJson(url) {
        calls.push(url);
        if (options.error !== undefined) throw options.error;
        return options.reply ?? { status: 200, body: feed([]) };
      },
    },
  };
}

/** 唯一一张 dataset 的 provider。 */
function todayProvider(): DatasetProvider {
  const providers = createVibenDatasetProviders({ baseUrl: () => 'https://viben.test' });
  const provider = providers.find((one) => one.id === TODAY_DATASET);
  if (provider === undefined) throw new Error(`没有注册 ${TODAY_DATASET}`);
  return provider;
}

/** 一次读取。 */
function read(
  port: EgressPort,
  params: Readonly<Record<string, unknown>> = {},
): Promise<unknown> {
  const ctx: DatasetReadContext = {
    params,
    port,
    signal: new AbortController().signal,
  };
  return todayProvider().read(ctx);
}

/** 只投影动态载荷(不经过出站口,但走与 provider 相同的规范化)。 */
function payload(items: readonly unknown[]): VibenFeedPayload {
  return normalizeFeed(feed(items), 'https://viben.test', 'latest');
}

describe('viben:today dataset', () => {
  it('id / 双语标题 / 5s 地板之上的轮询节奏都声明了', () => {
    const provider = todayProvider();
    expect(provider.id).toBe('viben:today');
    expect(provider.plugin).toBe('dsh-invest-provider-viben');
    expect(provider.title.zh).toBe('今天炒什么');
    expect(provider.title.en).toBe("What's hot today");
    expect(provider.description?.zh).toContain('社区');
    expect(provider.minIntervalMs).toBeGreaterThanOrEqual(5_000);
    expect(provider.cacheTtlMs).toBeGreaterThanOrEqual(5_000);
    expect(provider.params?.['limit']).toMatchObject({ type: 'number' });
  });

  it('读 `latest` 动态流(不新增网络源),按缺省 limit 20', async () => {
    const { port, calls } = collect({ reply: { status: 200, body: feed([item()]) } });
    const value = await read(port);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('/api/moments/feed?');
    expect(calls[0]).toContain('feed_type=latest');
    expect(calls[0]).toContain(`limit=${TODAY_DEFAULT_LIMIT}`);
    expect(value).toMatchObject({ rows: [{ id: 'm1' }] });
  });

  it('limit 夹到 1–100;超过上游单页上限时按 50 取', async () => {
    const low = collect({ reply: { status: 200, body: feed([]) } });
    await read(low.port, { limit: 0 });
    expect(low.calls[0]).toContain(`limit=${TODAY_LIMIT_MIN}`);

    const high = collect({ reply: { status: 200, body: feed([]) } });
    await read(high.port, { limit: 5_000 });
    expect(high.calls[0]).toContain('limit=50');

    const odd = collect({ reply: { status: 200, body: feed([]) } });
    await read(odd.port, { limit: 'abc' });
    expect(odd.calls[0]).toContain(`limit=${TODAY_DEFAULT_LIMIT}`);
  });

  it('一行 = 一条动态:标题取正文首行、summary 取其余行', () => {
    const rows = todayRowsOf(payload([
      item({ id: 'a', body: '今天只做了一笔 BTC 的日内。\n复盘:仓位降到 2 成。' }),
      item({ id: 'b', body: '  单行动态  ' }),
    ]));
    expect(rows[0]).toMatchObject({
      id: 'a',
      title: '今天只做了一笔 BTC 的日内。',
      summary: '复盘:仓位降到 2 成。',
      author: '兮尘',
      heat: 12,
      createdAt: '2026-11-19T01:00:00.000Z',
      href: 'https://viben.test/moment/a',
    });
    expect(rows[1]).toMatchObject({ id: 'b', title: '单行动态' });
    expect(rows[1]).not.toHaveProperty('summary');
  });

  it('tickers 只收话题里 6 位 A 股代码;普通话题不进载荷', () => {
    const rows = todayRowsOf(payload([
      item({ topics: ['BTC', '600519', 'risk', '000001'] }),
      item({ id: 'm2', topics: ['eth'] }),
    ]));
    expect(rows[0]?.tickers).toEqual(['600519', '000001']);
    expect(rows[1]).not.toHaveProperty('tickers');
    expect(rows[1]).not.toHaveProperty('topics');
  });

  it('正文为空时用附件标题当标题;两者都没有就丢掉这一行', () => {
    const rows = todayRowsOf(payload([
      item({ id: 'a', body: '', attachment: '本周回撤曲线' }),
      item({ id: 'b', body: '   ' }),
    ]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'a', title: '本周回撤曲线' });
  });

  it('点赞数为 0 时不画热度(没有就不编一个 0)', () => {
    const rows = todayRowsOf(payload([item({ likeCount: 0 })]));
    expect(rows[0]).not.toHaveProperty('heat');
  });

  it('空动态流是空,不是故障', async () => {
    const { port } = collect({ reply: { status: 200, body: feed([]) } });
    await expect(read(port)).resolves.toEqual({ rows: [] });
  });

  it('429 折成 rate-limited(核心据此退避,而不是每 5s 重试被封的接口)', async () => {
    const { port } = collect({ reply: { status: 429, body: { error: 'slow down' } } });
    const error = await read(port).then(() => undefined, (one: unknown) => one);
    expect(error).toBeInstanceOf(FeedError);
    expect((error as FeedError).code).toBe('rate-limited');
    expect(todayProvider().classifyError?.(error)).toBe('rate-limited');
  });

  it('5xx 与网络层失败都是 upstream-error,且网络层标了 transport', async () => {
    const server = collect({ reply: { status: 500, body: undefined } });
    const one = await read(server.port).then(() => undefined, (error: unknown) => error);
    expect((one as FeedError).code).toBe('upstream-error');
    expect((one as FeedError).status).toBe(500);
    expect(todayProvider().classifyError?.(one)).toBe('upstream-error');

    const offline = collect({ error: new Error('offline') });
    const two = await read(offline.port).then(() => undefined, (error: unknown) => error);
    expect((two as FeedError).code).toBe('upstream-error');
    expect((two as FeedError).transport).toBe(true);
  });

  it('bad-args 不冒充上游错误(结构化分类自己认领)', () => {
    expect(todayProvider().classifyError?.(new FeedError('bad-args', '参数不对'))).toBeUndefined();
  });
});

describe('viben:today 卡片元数据', () => {
  it('与期望目录逐字对齐:跨度 2 / limit 20 / 打开详情', () => {
    const [card] = vibenCardRegistrations();
    expect(vibenCardRegistrations()).toHaveLength(1);
    expect(card).toMatchObject({
      // 卡片的完整 id 由核心按 `<plugin>:<local>` 拼；provider 只声明 local。
      local: 'today',
      name: { zh: '今天炒什么', en: "What's hot today" },
      description: { zh: '社区热议与今日话题', en: "Community buzz and today's talking points" },
      defaultSpan: 2,
      dataset: { id: 'viben:today', params: { limit: 20 } },
      target: { kind: 'detail' },
    });
  });

  it('limit 上限就是 dataset 声明的上限(20 在合法区间里)', () => {
    expect(TODAY_DEFAULT_LIMIT).toBeGreaterThanOrEqual(TODAY_LIMIT_MIN);
    expect(TODAY_DEFAULT_LIMIT).toBeLessThanOrEqual(TODAY_LIMIT_MAX);
  });
});
