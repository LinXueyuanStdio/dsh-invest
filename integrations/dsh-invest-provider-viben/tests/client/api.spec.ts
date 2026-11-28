/**
 * 浏览器半的 HTTP 客户端:路由、查询参数与失败映射。
 */

import { describe, expect, it, vi } from 'vitest';
import { createVibenApi } from '../../src/client/api.ts';

/** 一个记录请求的 fetch 替身。 */
function makeFetcher(body: unknown, status = 200) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  return { fetcher: fetcher as unknown as typeof fetch, calls };
}

describe('VibenApi', () => {
  it('session 打本插件路由,不跨域', async () => {
    const { fetcher, calls } = makeFetcher({ status: 'anonymous' });
    const api = createVibenApi({ fetcher });
    const result = await api.session();
    expect(result).toEqual({ ok: true, value: { status: 'anonymous' } });
    expect(calls[0]?.url).toBe('/dsh-invest-viben/session');
  });

  it('feed 把 feed/limit/cursor 放进查询串', async () => {
    const { fetcher, calls } = makeFetcher({ feed: 'latest', items: [], hasMore: false });
    const api = createVibenApi({ fetcher });
    await api.feed('following', { cursor: 'c2', limit: 7 });
    const url = calls[0]?.url ?? '';
    expect(url.startsWith('/dsh-invest-viben/feed?')).toBe(true);
    expect(url).toContain('feed=following');
    expect(url).toContain('limit=7');
    expect(url).toContain('cursor=c2');
  });

  it('login POST JSON', async () => {
    const { fetcher, calls } = makeFetcher({ status: 'authenticated', user: { id: 'u1', name: 'A' } });
    const api = createVibenApi({ fetcher });
    const result = await api.login('a@b.c', 'pw');
    expect(result.ok).toBe(true);
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ email: 'a@b.c', password: 'pw' }));
  });

  it('register POST 到本插件路由并带四个字段', async () => {
    const { fetcher, calls } = makeFetcher({ status: 'authenticated', user: { id: 'u1', name: 'A' } });
    const api = createVibenApi({ fetcher });
    const input = { email: 'a@b.c', username: 'newbie', displayName: '新用户', password: 'Passw0rd!' };
    const result = await api.register(input);
    expect(result.ok).toBe(true);
    expect(calls[0]?.url).toBe('/dsh-invest-viben/register');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBe(JSON.stringify(input));
  });

  it('oauth start/poll/cancel 走本插件路由', async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const path = String(url);
      calls.push({ url: path, init });
      const body = path.includes('/start')
        ? { url: 'http://viben.test/auth', tabUrl: 'http://viben.test/auth?mode=tab', state: 's1', opened: true, expiresAt: 1 }
        : path.includes('/poll')
          ? { status: 'pending' }
          : { status: 'expired' };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const api = createVibenApi({ fetcher });
    const started = await api.oauthStart('github');
    expect(started.ok).toBe(true);
    expect(calls[0]?.url).toBe('/dsh-invest-viben/oauth/start');
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ provider: 'github' }));

    const status = await api.oauthStatus('s1');
    expect(status.ok).toBe(true);
    expect(calls[1]?.url).toBe('/dsh-invest-viben/oauth/poll?state=s1');

    await api.oauthCancel('s1');
    expect(calls[2]?.url).toBe('/dsh-invest-viben/oauth/cancel');
    expect(calls[2]?.init?.body).toBe(JSON.stringify({ state: 's1' }));
  });

  it('同一页的 feed 在短缓存内只打一次网络,refresh 才重取', async () => {
    const { fetcher, calls } = makeFetcher({ feed: 'latest', items: [], hasMore: false });
    const api = createVibenApi({ fetcher });
    await api.feed('latest');
    await api.feed('latest');
    expect(calls).toHaveLength(1);
    await api.feed('latest', { refresh: true });
    expect(calls).toHaveLength(2);
    api.invalidate();
    await api.feed('latest');
    expect(calls).toHaveLength(3);
  });

  it('preload 会预取会话、发现、推荐(热榜已归首页,不再预取),之后面板直接拿缓存', async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: string | URL | Request): Promise<Response> => {
      const path = String(url);
      calls.push(path);
      const body = path.includes('/session')
        ? { status: 'anonymous' }
        : { feed: 'latest', items: [], hasMore: false };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const api = createVibenApi({ fetcher });
    api.preload();
    // 会话 + 两条 feed(latest / recommended);匿名时没有关注流。
    await vi.waitFor(() => { expect(calls.length).toBe(3); });
    expect(calls.some((path) => path.includes('/hot'))).toBe(false);
    const before = calls.length;
    await api.feed('latest');
    expect(calls.length).toBe(before);
  });

  it('错误响应保留上游 code', async () => {
    const { fetcher } = makeFetcher({ code: 'login-required' }, 401);
    const api = createVibenApi({ fetcher });
    const result = await api.feed('following');
    expect(result).toMatchObject({ ok: false, code: 'login-required', status: 401 });
  });

  it('没有 code 的错误响应归成 server', async () => {
    const { fetcher } = makeFetcher({}, 500);
    const api = createVibenApi({ fetcher });
    const result = await api.session();
    expect(result).toMatchObject({ ok: false, code: 'server', status: 500 });
  });

  it('2xx 但不是 JSON 时归成错误,不把 undefined 当数据', async () => {
    const fetcher = vi.fn(async (): Promise<Response> => new Response('<html></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    })) as unknown as typeof fetch;
    const api = createVibenApi({ fetcher });
    const result = await api.feed('latest');
    expect(result).toMatchObject({ ok: false, code: 'bad-json' });
  });

  it('形状不符(缺 items)时归成 server', async () => {
    const { fetcher } = makeFetcher({ feed: 'latest' });
    const api = createVibenApi({ fetcher });
    const result = await api.feed('latest');
    expect(result).toMatchObject({ ok: false, code: 'server' });
  });

  it('网络异常归成 network,不抛错', async () => {
    const fetcher = (async (): Promise<Response> => { throw new Error('down'); }) as unknown as typeof fetch;
    const api = createVibenApi({ fetcher });
    const result = await api.hot();
    expect(result).toMatchObject({ ok: false, code: 'network', status: 0 });
  });
});
