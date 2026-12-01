/**
 * 动态分组 wire 层：模型默认项、创建/刷新、错误消息。
 */
import { describe, expect, it, vi } from 'vitest';
import { createDynamicApi, inputFromDynamic } from '../../src/client/dynamic.ts';
import type { FetchInitLike, FetchResponseLike } from '../../src/client/api.ts';

function response(status: number, body: unknown): FetchResponseLike {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function fakeFetch(handler: (url: string, init?: FetchInitLike) => FetchResponseLike | Promise<FetchResponseLike>) {
  const calls: Array<{ url: string; init?: FetchInitLike }> = [];
  return {
    calls,
    fetcher: async (url: string, init?: FetchInitLike) => {
      calls.push({ url, ...(init === undefined ? {} : { init }) });
      return handler(url, init);
    },
  };
}

const INPUT = {
  prompt: 'p', provider: 'deepseek-account', model: 'deepseek-flash',
  autoRefresh: false, intervalSec: 3600,
};

describe('动态 API', () => {
  it('模型列表带默认项;会话头存在', async () => {
    const fetch = fakeFetch(() => response(200, {
      models: [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'Flash' }],
      default: { provider: 'deepseek-account', id: 'deepseek-flash' },
    }));
    const api = createDynamicApi({ fetcher: fetch.fetcher, sessionId: () => 's' });
    const result = await api.models();
    expect(result).toMatchObject({
      ok: true,
      default: { provider: 'deepseek-account', id: 'deepseek-flash' },
    });
    expect(fetch.calls[0]?.url).toBe('/dsh-invest-watchlist/dynamic/models');
    expect(fetch.calls[0]?.init?.headers).toMatchObject({ 'x-dsh-invest-session': 's' });
  });

  it('模型列表坏形状/HTTP 错误给出消息', async () => {
    const broken = fakeFetch(() => response(200, { models: {} }));
    expect(await createDynamicApi({ fetcher: broken.fetcher }).models()).toEqual({
      ok: false, message: '模型列表形状不对',
    });
    const down = fakeFetch(() => response(502, { message: 'no key' }));
    expect(await createDynamicApi({ fetcher: down.fetcher }).models()).toEqual({
      ok: false, message: 'no key',
    });
    const thrown = fakeFetch(() => { throw new Error('offline'); });
    expect(await createDynamicApi({ fetcher: thrown.fetcher }).models()).toEqual({
      ok: false, message: 'Error: offline',
    });
  });

  it('create/run 返回 groupId;缺 groupId 视为失败', async () => {
    const fetch = fakeFetch((url) => response(200, { groupId: url.endsWith('/create') ? 'g-new' : 'g-old' }));
    const api = createDynamicApi({ fetcher: fetch.fetcher });
    expect(await api.create(INPUT)).toEqual({ ok: true, groupId: 'g-new' });
    expect(await api.run({ ...INPUT, groupId: 'g-old' })).toEqual({ ok: true, groupId: 'g-old' });
    expect(fetch.calls[0]?.init?.method).toBe('POST');
    expect(fetch.calls[0]?.init?.body).toContain('"prompt":"p"');

    const missing = fakeFetch(() => response(200, {}));
    expect(await createDynamicApi({ fetcher: missing.fetcher }).create(INPUT)).toEqual({
      ok: false, message: '创建结果缺少 groupId',
    });
  });

  it('global scope 带在请求 URL 上', async () => {
    const fetch = fakeFetch(() => response(200, { models: [] }));
    const api = createDynamicApi({ fetcher: fetch.fetcher, scope: 'global' });
    await api.models();
    expect(fetch.calls[0]?.url).toBe('/dsh-invest-watchlist/dynamic/models?scope=global');
  });

  it('candidates 读宿主构建的池;坏形状给可读消息', async () => {
    const fetch = fakeFetch(() => response(200, {
      candidates: [{ instrumentId: 'binance:BTCUSDT', market: 'spot' }],
      sources: [{ id: 'binance', rows: 1, quoted: 1, truncated: false }],
      warming: false,
    }));
    const api = createDynamicApi({ fetcher: fetch.fetcher });
    expect(await api.candidates({ sources: ['binance'] })).toMatchObject({
      ok: true,
      pool: { warming: false, sources: [{ id: 'binance', rows: 1, quoted: 1 }] },
    });
    expect(fetch.calls[0]?.url).toBe('/dsh-invest-watchlist/dynamic/candidates');
    expect(fetch.calls[0]?.init?.body).toContain('"sources":["binance"]');

    const broken = fakeFetch(() => response(200, { candidates: {} }));
    expect(await createDynamicApi({ fetcher: broken.fetcher }).candidates({ sources: ['binance'] }))
      .toEqual({ ok: false, message: '候选池形状不对' });
  });

  it('inputFromDynamic 保留 prompt/模型/周期', () => {
    const input = inputFromDynamic({
      prompt: 'p', provider: 'a', model: 'm', autoRefresh: true, intervalSec: 900,
    });
    expect(input).toMatchObject({ prompt: 'p', provider: 'a', model: 'm', autoRefresh: true, intervalSec: 900 });
  });

  it('历史分组没有 sources 时不补默认源', () => {
    const input = inputFromDynamic({
      prompt: 'p', provider: 'a', model: 'm', autoRefresh: false, intervalSec: 900,
    });
    expect(input.sources).toEqual([]);
    expect(inputFromDynamic({
      prompt: 'p', provider: 'a', model: 'm', autoRefresh: false, intervalSec: 900,
      sources: ['acme', 'acme', ''],
    }).sources).toEqual(['acme']);
  });
});
