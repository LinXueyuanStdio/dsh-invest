/**
 * `/dsh-invest/chart` 的两条路由。
 *
 * 钉的是**边界**:访问门先于一切(非 loopback 一律 403,POST 也一样)、请求体有硬上限
 * (1 MB,超了就断开而不是读完)、失败码能区分"你过期了"(409)和"你发错了"(400)——
 * 界面据此决定是重读还是修参数。IO 错误没有专属失败码(闭集合里没有 io-error),
 * 所以它走 500 `not-implemented` 并**写日志**:响应看不出是哪一类 IO 问题。
 * @module tests/host/document/routes
 */

import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ROUTE_PREFIX, apply, createInvestHandler } from '../../../src/index.ts';
import { createDocumentStore, type DocumentStore } from '../../../src/host/document/index.ts';
import type { CommitResult, LoadResult } from '../../../src/host/document/store.ts';
import type { HostFeed } from '../../../src/host/feed/index.ts';
import type { WorkspaceHints } from '../../../src/host/workspace.ts';
import { DEFAULT_CHART_DOCUMENT } from '../../../src/shared/document.ts';
import { DEFAULT_RISK_LIMITS } from '../../../src/shared/trading/index.ts';
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';
import { SESSION_HEADER } from '../../../src/shared/session.ts';

/** 处理器宽类型(形参 `never` 见 handler.spec 的说明)。 */
type Handler = (req: never, res: never) => void | Promise<void>;

/** 响应替身。 */
interface FakeResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

/** 请求替身:它同时是 EventEmitter(POST 的 body 从它上面流出来)。 */
interface FakeRequest {
  url: string;
  method: string;
  socket: { remoteAddress: string };
  headers?: Record<string, string>;
  destroyed?: number;
  on?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  destroy?: () => void;
}

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dsh-invest-routes-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** 权威文件路径(父目录先不存在)。 */
function chartFile(): string {
  return join(dir, '.dsh-invest', 'chart.json');
}

/** 读成 JSON。 */
async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

interface InvokeOptions {
  method?: string;
  url?: string;
  address?: string;
  /** 请求体分片(省略 = 没有事件流,模拟"没有 body 的 POST")。 */
  chunks?: Array<string | Uint8Array>;
  /** 请求头(epoch 门用)。 */
  headers?: Record<string, string>;
  /** 流结束的方式。 */
  ending?: 'end' | 'error' | 'aborted';
  /** 延迟到下一个宏任务再灌数据(处理器先 await 过别的异步时才收得到)。 */
  deferred?: boolean;
}

/**
 * 发一次请求。
 *
 * POST 的 body 必须在 handler **注册监听之后**才 emit —— 所以先调用 handler(它同步
 * 注册监听并返回一个 pending promise),再灌数据。
 */
async function invoke(handler: Handler, options: InvokeOptions = {}): Promise<FakeResponse> {
  const res: FakeResponse = { statusCode: 0, headers: {}, body: '' };
  const response = {
    set statusCode(value: number) { res.statusCode = value; },
    get statusCode() { return res.statusCode; },
    setHeader(key: string, value: string) { res.headers[key] = value; },
    end(body?: string) { res.body = body ?? ''; },
  };
  const req: FakeRequest = {
    method: options.method ?? 'GET',
    url: options.url ?? '/',
    socket: { remoteAddress: options.address ?? '127.0.0.1' },
    ...(options.headers === undefined ? {} : { headers: options.headers }),
  };
  let emitter: EventEmitter | undefined;
  if (options.chunks !== undefined) {
    emitter = new EventEmitter();
    req.on = (event, listener) => { emitter!.on(event, listener); return req; };
    req.destroy = () => { req.destroyed = (req.destroyed ?? 0) + 1; };
  }
  const outcome = (handler as unknown as (req: unknown, res: unknown) => void | Promise<void>)(
    req,
    response,
  );
  const pump = (): void => {
    for (const chunk of options.chunks ?? []) emitter!.emit('data', chunk);
    emitter!.emit(options.ending ?? 'end');
  };
  if (emitter !== undefined) {
    if (options.deferred === true) setTimeout(pump, 100);
    else pump();
  }
  if (outcome !== undefined) await outcome;
  return res;
}

/** 解析 JSON 响应体。 */
function json(res: FakeResponse): Record<string, unknown> {
  return JSON.parse(res.body) as Record<string, unknown>;
}

/** 处理器带一个真实文档存储(临时目录里)。 */
function handlerWithStore(): { handler: Handler; file: string } {
  const file = chartFile();
  const store = createDocumentStore({ file });
  return {
    file,
    handler: createInvestHandler(DEFAULT_PREFS, undefined, { documents: () => store }),
  };
}

/** 一个可替换其中一两条方法的存储替身。 */
function stubStore(overrides: Partial<DocumentStore>): DocumentStore {
  return {
    load: async (): Promise<LoadResult> => ({
      ok: true,
      doc: DEFAULT_CHART_DOCUMENT,
      source: 'default',
    }),
    commit: async (): Promise<CommitResult> => ({ ok: true, revision: 1 }),
    ...overrides,
  };
}

/** POST 的一次提交。 */
function commitBody(patch: Record<string, unknown>, baseRevision: number): string {
  return JSON.stringify({ patch, baseRevision });
}

describe('GET /chart', () => {
  test('首次读取:200 + 默认文档,并把文件建出来', async () => {
    const { handler, file } = handlerWithStore();
    const res = await invoke(handler, { url: '/chart' });
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body.document).toEqual(DEFAULT_CHART_DOCUMENT);
    expect(body.revision).toBe(0);
    expect(body.source).toBe('default');
    expect(await readJson(file)).toEqual(DEFAULT_CHART_DOCUMENT);
  });

  test('带前缀的全路径也命中', async () => {
    const { handler } = handlerWithStore();
    expect((await invoke(handler, { url: `${ROUTE_PREFIX}/chart` })).statusCode).toBe(200);
  });

  test('HEAD 与 GET 同样放行', async () => {
    const { handler } = handlerWithStore();
    expect((await invoke(handler, { url: '/chart', method: 'HEAD' })).statusCode).toBe(200);
  });

  test('没有文档存储 → 503 not-implemented(不是 500:这不是坏掉,是没接上)', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS);
    const res = await invoke(handler, { url: '/chart' });
    expect(res.statusCode).toBe(503);
    expect(json(res)).toMatchObject({ code: 'not-implemented' });
  });

  test('版本不认识 → 500,并把码原样带出来', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({
        load: async () => ({ ok: false, code: 'not-implemented', message: 'schemaVersion 99' }),
      }),
    });
    const res = await invoke(handler, { url: '/chart' });
    expect(res.statusCode).toBe(500);
    expect(json(res)).toMatchObject({ code: 'not-implemented', message: 'schemaVersion 99' });
  });

  test('读取抛错(权限/磁盘)→ 500,并留下日志', async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    });
    try {
      const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
        documents: () => stubStore({
          load: async () => { throw new Error('EACCES'); },
        }),
      });
      const res = await invoke(handler, { url: '/chart' });
      expect(res.statusCode).toBe(500);
      expect(json(res)).toMatchObject({ code: 'not-implemented' });
      expect(lines.join('\n')).toContain('EACCES');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('/chart 的会话线索', () => {
  test('把 x-dsh-invest-session 原样交给存储解析;缺席/空白不发明会话', async () => {
    const seen: WorkspaceHints[] = [];
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: (hints) => {
        seen.push(hints);
        return stubStore({});
      },
    });
    await invoke(handler, { url: '/chart', headers: { [SESSION_HEADER]: 'session-a' } });
    await invoke(handler, { url: '/chart' });
    await invoke(handler, { url: '/chart', headers: { [SESSION_HEADER]: '   ' } });
    await invoke(handler, { url: '/chart', headers: { [SESSION_HEADER]: '  session-b  ' } });
    expect(seen).toEqual([
      { sessionId: 'session-a' },
      {},
      {},
      { sessionId: 'session-b' },
    ]);
  });

  test('/data 带会话头只走行情路由,不碰文档存储(没有跨会话路径)', async () => {
    const documents = vi.fn(() => stubStore({}));
    const feed: HostFeed = {
      bars: async () => ({ bars: [], asOf: 1_700_000_000_000 }),
    };
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, { feed, documents });
    const res = await invoke(handler, {
      url: '/data/binance/bars?ticker=BTCUSDT&timeframe=60',
      headers: { [SESSION_HEADER]: 'session-a' },
    });
    expect(res.statusCode).toBe(200);
    expect(documents).not.toHaveBeenCalled();
  });
});

describe('POST /chart', () => {
  test('成功:200 + revision,再 GET 能看到新值', async () => {
    const { handler } = handlerWithStore();
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: [commitBody({ symbol: 'BINANCE:ETHUSDT' }, 0)],
    });
    expect(res.statusCode).toBe(200);
    expect(json(res)).toEqual({ revision: 1 });

    const read = await invoke(handler, { url: '/chart' });
    const body = json(read);
    expect(body.revision).toBe(1);
    expect((body.document as { symbol: string }).symbol).toBe('BINANCE:ETHUSDT');
    expect(body.source).toBe('file');
  });

  test('请求体分片且跨多字节字符边界也能拼回来', async () => {
    const { handler } = handlerWithStore();
    const text = commitBody({
      drawings: [{
        id: 'd1',
        type: 'hline',
        points: [{ time: 1, price: 2 }],
        label: '压力线',
      }],
    }, 0);
    // 切成两片,并且刻意切在一个汉字的字节中间。
    const bytes = new TextEncoder().encode(text);
    const split = bytes.indexOf(0xe5) + 1;
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: [bytes.slice(0, split), bytes.slice(split)],
    });
    expect(res.statusCode).toBe(200);
    const read = json(await invoke(handler, { url: '/chart' }));
    const drawings = (read.document as { drawings: Array<{ label: string }> }).drawings;
    expect(drawings[0]?.label).toBe('压力线');
  });

  test('过期 revision → 409 stale-revision,带当前 revision', async () => {
    const { handler } = handlerWithStore();
    await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: [commitBody({ timeframe: '1D' }, 0)],
    });
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: [commitBody({ timeframe: '5' }, 0)],
    });
    expect(res.statusCode).toBe(409);
    expect(json(res)).toEqual({ code: 'stale-revision', revision: 1 });
  });

  test('非法 JSON → 400 bad-args', async () => {
    const { handler } = handlerWithStore();
    const res = await invoke(handler, { method: 'POST', url: '/chart', chunks: ['{ not json'] });
    expect(res.statusCode).toBe(400);
    expect(json(res)).toMatchObject({ code: 'bad-args' });
  });

  test('没有请求体事件流(POST 没有 body)→ 400', async () => {
    const { handler } = handlerWithStore();
    const res = await invoke(handler, { method: 'POST', url: '/chart' });
    expect(res.statusCode).toBe(400);
    expect(json(res)).toMatchObject({ code: 'bad-args' });
  });

  test.each([
    ['缺 patch', JSON.stringify({ baseRevision: 0 })],
    ['patch 不是对象', JSON.stringify({ patch: 1, baseRevision: 0 })],
    ['patch 是数组', JSON.stringify({ patch: [], baseRevision: 0 })],
    ['patch 是 null', JSON.stringify({ patch: null, baseRevision: 0 })],
    ['缺 baseRevision', JSON.stringify({ patch: {} })],
    ['baseRevision 是字符串', JSON.stringify({ patch: {}, baseRevision: '0' })],
    ['baseRevision 负数', JSON.stringify({ patch: {}, baseRevision: -1 })],
    ['baseRevision 小数', JSON.stringify({ patch: {}, baseRevision: 0.5 })],
    ['顶层不是对象', '[]'],
  ])('%s → 400 bad-args', async (_label, body) => {
    const { handler } = handlerWithStore();
    const res = await invoke(handler, { method: 'POST', url: '/chart', chunks: [body] });
    expect(res.statusCode).toBe(400);
    expect(json(res)).toMatchObject({ code: 'bad-args' });
  });

  test('请求体超过 1 MB → 413,先回包再断开请求流', async () => {
    const { handler } = handlerWithStore();
    const big = 'x'.repeat(1024 * 1024 + 1);
    const req: FakeRequest = {
      method: 'POST',
      url: '/chart',
      socket: { remoteAddress: '127.0.0.1' },
    };
    const emitter = new EventEmitter();
    // 顺序必须可断言:先 413 落进响应,再 destroy。反过来客户端只会看到连接被断,
    // 413 根本读不到 —— 那等于"超限"变成"网络错误"。
    const order: string[] = [];
    req.on = (event, listener) => { emitter.on(event, listener); return req; };
    req.destroy = () => { order.push('destroy'); };
    const res: FakeResponse = { statusCode: 0, headers: {}, body: '' };
    const response = {
      set statusCode(value: number) { res.statusCode = value; },
      get statusCode() { return res.statusCode; },
      setHeader(key: string, value: string) { res.headers[key] = value; },
      end(body?: string) { order.push('body'); res.body = body ?? ''; },
    };
    const outcome = (handler as unknown as (req: unknown, res: unknown) => void | Promise<void>)(
      req,
      response,
    );
    emitter.emit('data', 'x'.repeat(1024));
    emitter.emit('data', big);
    emitter.emit('end');
    await outcome;
    expect(res.statusCode).toBe(413);
    expect(json(res)).toMatchObject({ code: 'payload-too-large' });
    // 顺序证明 413 先落进响应、再断连接(与"在 data 里直接 destroy"相反)。
    expect(order).toEqual(['body', 'destroy']);
  });

  test('请求流报错 → 400(不是 500:客户端还没把话说全)', async () => {
    const { handler } = handlerWithStore();
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: ['{'],
      ending: 'error',
    });
    expect(res.statusCode).toBe(400);
  });

  test('请求被中断 → 400', async () => {
    const { handler } = handlerWithStore();
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: ['{'],
      ending: 'aborted',
    });
    expect(res.statusCode).toBe(400);
  });

  test('提交报版本不认识 → 500', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({
        commit: async () => ({ ok: false, code: 'not-implemented', message: '版本太新' }),
      }),
    });
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: [commitBody({}, 0)],
    });
    expect(res.statusCode).toBe(500);
    expect(json(res)).toMatchObject({ code: 'not-implemented' });
  });

  test('提交报 bad-args → 400', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({
        commit: async () => ({ ok: false, code: 'bad-args', message: 'symbol 不能为空' }),
      }),
    });
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: [commitBody({ symbol: '' }, 0)],
    });
    expect(res.statusCode).toBe(400);
    expect(json(res)).toMatchObject({ code: 'bad-args', message: 'symbol 不能为空' });
  });

  test('落盘抛错(磁盘满/权限)→ 500 并写日志(闭集合里没有 io-error)', async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    });
    try {
      const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
        documents: () => stubStore({
          commit: async () => { throw new Error('ENOSPC'); },
        }),
      });
      const res = await invoke(handler, {
        method: 'POST',
        url: '/chart',
        chunks: [commitBody({}, 0)],
      });
      expect(res.statusCode).toBe(500);
      expect(json(res)).toMatchObject({ code: 'not-implemented' });
      expect(lines.join('\n')).toContain('ENOSPC');
    } finally {
      spy.mockRestore();
    }
  });

  test('旧 epoch 的写请求 → 409 superseded(即便客户端绕过了只读守卫)', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({ commit: async () => ({ ok: true, revision: 1 }) }),
      isCurrentEpoch: (epoch) => epoch >= 2,
    });
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      headers: { 'x-dsh-invest-epoch': '1' },
      chunks: [commitBody({ symbol: 'ETH' }, 0)],
    });
    expect(res.statusCode).toBe(409);
    expect(json(res)).toMatchObject({ code: 'superseded' });
  });

  test('epoch 门按会话:A 的新页面不把 B 的写判成过期', async () => {
    const seen: Array<[number, string | undefined]> = [];
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({
        commit: async (_patch, baseRevision) => ({ ok: true, revision: baseRevision + 1 }),
      }),
      isCurrentEpoch: (epoch, sessionId) => {
        seen.push([epoch, sessionId]);
        // A 的高水位是 5;B 没有高水位,任何 epoch 都合法。
        return sessionId === 'session-a' ? epoch >= 5 : true;
      },
    });

    const staleA = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      headers: { 'x-dsh-invest-epoch': '4', [SESSION_HEADER]: 'session-a' },
      chunks: [commitBody({ symbol: 'ETH' }, 0)],
    });
    expect(staleA.statusCode).toBe(409);
    expect(json(staleA)).toMatchObject({ code: 'superseded' });

    const freshB = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      headers: { 'x-dsh-invest-epoch': '1', [SESSION_HEADER]: 'session-b' },
      chunks: [commitBody({ symbol: 'BTC' }, 0)],
    });
    expect(freshB.statusCode).toBe(200);
    expect(json(freshB)).toEqual({ revision: 1 });

    // 会话头真的被当作第二个参数传给了 epoch 判定(不是只传给文档存储)。
    expect(seen).toEqual([[4, 'session-a'], [1, 'session-b']]);
  });

  test('当前或更高的 epoch 放行', async () => {
    const commits: Array<[unknown, number]> = [];
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({
        commit: async (patch, baseRevision) => {
          commits.push([patch, baseRevision]);
          return { ok: true, revision: baseRevision + 1 };
        },
      }),
      isCurrentEpoch: (epoch) => epoch >= 2,
    });
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      headers: { 'x-dsh-invest-epoch': '2' },
      chunks: [commitBody({ symbol: 'ETH' }, 0)],
    });
    expect(res.statusCode).toBe(200);
    expect(json(res)).toEqual({ revision: 1 });
    expect(commits).toEqual([[{ symbol: 'ETH' }, 0]]);
  });

  test('epoch header 不是整数 → 400 bad-args(不是当成 0)', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({}),
      isCurrentEpoch: () => true,
    });
    for (const value of ['', 'abc', '-1', '1.5']) {
      const res = await invoke(handler, {
        method: 'POST',
        url: '/chart',
        headers: { 'x-dsh-invest-epoch': value },
        chunks: [commitBody({}, 0)],
      });
      expect(res.statusCode, value).toBe(400);
      expect(json(res), value).toMatchObject({ code: 'bad-args' });
    }
  });

  test('没有 epoch header 时行为不变(兼容还没升级的客户端)', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({}),
      isCurrentEpoch: () => false,
    });
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      chunks: [commitBody({}, 0)],
    });
    expect(res.statusCode).toBe(200);
  });

  test('extras 没给 isCurrentEpoch 时旧 epoch 也按原样提交(降级)', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => stubStore({}),
    });
    const res = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      headers: { 'x-dsh-invest-epoch': '1' },
      chunks: [commitBody({}, 0)],
    });
    expect(res.statusCode).toBe(200);
  });

  test('没有文档存储 → 503', async () => {
    const res = await invoke(createInvestHandler(DEFAULT_PREFS), {
      method: 'POST',
      url: '/chart',
      chunks: [commitBody({}, 0)],
    });
    expect(res.statusCode).toBe(503);
  });
});

describe('访问门与方法门对 /chart 同样有效', () => {
  test('非 loopback 的 GET 与 POST 都是 403(门先于一切),且用扁平错误体', async () => {
    const { handler } = handlerWithStore();
    const get = await invoke(handler, { url: '/chart', address: '10.0.0.5' });
    expect(get.statusCode).toBe(403);
    // `/chart` 的所有失败都是扁平 `{ code, message }`,与 200/409 同一套;
    // 旧信封在这里会让客户端写两套解析。
    expect(json(get)).toMatchObject({ code: 'forbidden' });
    expect(json(get).error).toBeUndefined();
    const post = await invoke(handler, {
      method: 'POST',
      url: '/chart',
      address: '10.0.0.5',
      chunks: [commitBody({}, 0)],
    });
    expect(post.statusCode).toBe(403);
    expect(json(post)).toMatchObject({ code: 'forbidden' });
    // 被门挡住时不该有副作用:文件都没建。
    await expect(readFile(chartFile(), 'utf8')).rejects.toThrow();
  });

  test('PUT / DELETE / PATCH → 405,错误体也是扁平的', async () => {
    const { handler } = handlerWithStore();
    for (const method of ['PUT', 'DELETE', 'PATCH']) {
      const res = await invoke(handler, { method, url: '/chart' });
      expect(res.statusCode, method).toBe(405);
      expect(json(res), method).toMatchObject({ code: 'method-not-allowed' });
      expect(json(res).error, method).toBeUndefined();
    }
  });

  test('health / stages 仍用旧信封(`{ error: { code } }`)', async () => {
    const handler = createInvestHandler(DEFAULT_PREFS);
    const forbidden = await invoke(handler, { url: '/stages', address: '10.0.0.5' });
    expect(forbidden.statusCode).toBe(403);
    expect((json(forbidden).error as { code: string }).code).toBe('forbidden');
    expect(json(forbidden).code).toBeUndefined();
    const notAllowed = await invoke(handler, { url: '/stages', method: 'POST' });
    expect(notAllowed.statusCode).toBe(405);
    expect((json(notAllowed).error as { code: string }).code).toBe('method-not-allowed');
  });
});

describe('404 路由清单', () => {
  test('清单里现在有 GET/POST /chart(免得下一个人靠猜)', async () => {
    const res = await invoke(createInvestHandler(DEFAULT_PREFS), { url: '/nope' });
    expect(res.statusCode).toBe(404);
    const error = json(res).error as { routes: string[] };
    expect(error.routes).toEqual([
      `GET ${ROUTE_PREFIX}/health`,
      `GET ${ROUTE_PREFIX}/stages`,
      `GET ${ROUTE_PREFIX}/chart`,
      `POST ${ROUTE_PREFIX}/chart`,
      `GET ${ROUTE_PREFIX}/settings`,
      `PUT ${ROUTE_PREFIX}/settings`,
      `GET ${ROUTE_PREFIX}/watchlist`,
      `PUT ${ROUTE_PREFIX}/watchlist`,
      `GET ${ROUTE_PREFIX}/watchlist/quotes`,
      `GET ${ROUTE_PREFIX}/update-check`,
      `GET ${ROUTE_PREFIX}/data/:venue/bars`,
    ]);
  });
});

describe('apply 的接线', () => {
  /** 收集路由的替身 ctx;provide 只是被调用,不参与断言。 */
  function makeCtx(
    routes: Array<{ handler: Handler }>,
    services: Record<string, unknown> = {},
    fibers: Array<{ dispose(): void }> = [],
  ): Parameters<typeof apply>[0] {
    const available: Record<string, unknown> = {
      webServer: {
        register(route: { handler: Handler }) {
          routes.push(route);
          return () => { /* 撤销 */ };
        },
      },
      ...services,
    };
    return {
      effect(fn) { fn(); },
      provide() { /* 服务面不是这条用例的对象 */ },
      inject(deps, fn) {
        if (!deps.every((dep) => available[dep] !== undefined)) {
          return { dispose() { /* 依赖不齐:不跑回调 */ } };
        }
        const cleanup = fn({ get: (name) => available[name] });
        const fiber = {
          dispose() {
            if (typeof cleanup === 'function') cleanup();
          },
        };
        fibers.push(fiber);
        return fiber;
      },
    };
  }

  test('GET /chart 穿过 apply 的接线:懒建存储、把默认文档写进工作区', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'dsh-invest-ws-'));
    const previous = process.env.DSH_INVEST_WORKSPACE;
    process.env.DSH_INVEST_WORKSPACE = workspace;
    try {
      const routes: Array<{ handler: Handler }> = [];
      apply(makeCtx(routes));
      const first = await invoke(routes[0]!.handler, { url: '/chart' });
      expect(first.statusCode).toBe(200);
      expect(json(first)).toMatchObject({ revision: 0, source: 'default' });
      // 落盘发生在**第一次请求**,不是 apply 期间。
      expect(await readJson(join(workspace, '.dsh-invest', 'chart.json')))
        .toEqual(DEFAULT_CHART_DOCUMENT);
      // 第二次复用同一个存储(于是 source 变成 file)。
      const second = await invoke(routes[0]!.handler, { url: '/chart' });
      expect(json(second)).toMatchObject({ revision: 0, source: 'file' });
    } finally {
      if (previous === undefined) delete process.env.DSH_INVEST_WORKSPACE;
      else process.env.DSH_INVEST_WORKSPACE = previous;
      await rm(workspace, { recursive: true, force: true });
    }
  });

  test('POST /trading/accounts 穿过 apply 的接线', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'dsh-invest-ws-trading-'));
    const previous = process.env.DSH_INVEST_WORKSPACE;
    process.env.DSH_INVEST_WORKSPACE = workspace;
    try {
      const routes: Array<{ handler: Handler }> = [];
      apply(makeCtx(routes));
      const created = await invoke(routes[0]!.handler, {
        method: 'POST',
        url: `${ROUTE_PREFIX}/trading/accounts`,
        deferred: true,
        headers: { 'x-dsh-invest-session': 's1' },
        chunks: [JSON.stringify({
          id: 'paper', label: 'Paper', executorId: 'paper', mode: 'paper', balance: 10_000,
          defaultRiskMode: 'autonomous',
          limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100_000, symbolAllowlist: ['BTC/USDT'] },
          baseRevision: 0,
        })],
      });
      expect(created.statusCode).toBe(200);
    } finally {
      if (previous === undefined) delete process.env.DSH_INVEST_WORKSPACE;
      else process.env.DSH_INVEST_WORKSPACE = previous;
      await rm(workspace, { recursive: true, force: true });
    }
  });

  test('两个会话的 /chart 各自读写自己的工作区(存储与 revision 都不共享)', async () => {
    const workspaceA = await mkdtemp(join(tmpdir(), 'dsh-invest-session-a-'));
    const workspaceB = await mkdtemp(join(tmpdir(), 'dsh-invest-session-b-'));
    const cwds = new Map([['session-a', workspaceA], ['session-b', workspaceB]]);
    const sessions = {
      get: (id: string) => {
        const cwd = cwds.get(id);
        return cwd === undefined ? undefined : { header: { cwd } };
      },
    };
    const previous = process.env.DSH_INVEST_WORKSPACE;
    delete process.env.DSH_INVEST_WORKSPACE;
    try {
      const routes: Array<{ handler: Handler }> = [];
      const fibers: Array<{ dispose(): void }> = [];
      apply(makeCtx(routes, { sessions }, fibers));
      const handler = routes[0]!.handler;
      const header = (sessionId: string): Record<string, string> => ({ [SESSION_HEADER]: sessionId });

      // A 首次读:默认文档落在 A。
      expect(json(await invoke(handler, { url: '/chart', headers: header('session-a') })))
        .toMatchObject({ revision: 0, source: 'default' });
      expect(await readJson(join(workspaceA, '.dsh-invest', 'chart.json')))
        .toEqual(DEFAULT_CHART_DOCUMENT);

      // B 首次读**看不到 A 写过的东西**:自己的存储、自己的 revision 0。
      expect(json(await invoke(handler, { url: '/chart', headers: header('session-b') })))
        .toMatchObject({ revision: 0, source: 'default' });
      expect(await readJson(join(workspaceB, '.dsh-invest', 'chart.json')))
        .toEqual(DEFAULT_CHART_DOCUMENT);

      // A 写一次:B 的 revision 与文档都不动。
      const post = await invoke(handler, {
        method: 'POST',
        url: '/chart',
        headers: header('session-a'),
        chunks: [commitBody({ symbol: 'BINANCE:ETHUSDT' }, 0)],
      });
      expect(post.statusCode).toBe(200);
      expect(json(await invoke(handler, { url: '/chart', headers: header('session-a') })))
        .toMatchObject({ revision: 1, source: 'file' });
      const fromB = json(await invoke(handler, { url: '/chart', headers: header('session-b') }));
      expect(fromB).toMatchObject({ revision: 0, source: 'file' });
      expect((fromB.document as { symbol: string }).symbol).toBe(DEFAULT_CHART_DOCUMENT.symbol);
      expect((await readJson(join(workspaceB, '.dsh-invest', 'chart.json'))) as { symbol: string })
        .toMatchObject({ symbol: DEFAULT_CHART_DOCUMENT.symbol });

      for (const fiber of fibers) fiber.dispose();
    } finally {
      if (previous === undefined) delete process.env.DSH_INVEST_WORKSPACE;
      else process.env.DSH_INVEST_WORKSPACE = previous;
      await rm(workspaceA, { recursive: true, force: true });
      await rm(workspaceB, { recursive: true, force: true });
    }
  });

  test('workspaceRegistry 只规范化路径:存储落在 canonical path 下', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'dsh-invest-canonical-'));
    const raw = join(workspace, 'raw');
    const canonical = join(workspace, 'canonical');
    const sessions = { get: () => ({ header: { cwd: raw } }) };
    const workspaceRegistry = { resolveByPath: async () => ({ path: canonical }) };
    const previous = process.env.DSH_INVEST_WORKSPACE;
    delete process.env.DSH_INVEST_WORKSPACE;
    try {
      const routes: Array<{ handler: Handler }> = [];
      const fibers: Array<{ dispose(): void }> = [];
      apply(makeCtx(routes, { sessions, workspaceRegistry }, fibers));
      const res = await invoke(routes[0]!.handler, {
        url: '/chart',
        headers: { [SESSION_HEADER]: 'session-a' },
      });
      expect(res.statusCode).toBe(200);
      expect(await readJson(join(canonical, '.dsh-invest', 'chart.json')))
        .toEqual(DEFAULT_CHART_DOCUMENT);
      await expect(readFile(join(raw, '.dsh-invest', 'chart.json'), 'utf8')).rejects.toThrow();
      for (const fiber of fibers) fiber.dispose();
    } finally {
      if (previous === undefined) delete process.env.DSH_INVEST_WORKSPACE;
      else process.env.DSH_INVEST_WORKSPACE = previous;
      await rm(workspace, { recursive: true, force: true });
    }
  });

  test('sessions / workspaceRegistry 形状不符时降级到 env,不抛错', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'dsh-invest-shape-'));
    const previous = process.env.DSH_INVEST_WORKSPACE;
    process.env.DSH_INVEST_WORKSPACE = workspace;
    try {
      const routes: Array<{ handler: Handler }> = [];
      const fibers: Array<{ dispose(): void }> = [];
      expect(() => apply(makeCtx(routes, { sessions: {}, workspaceRegistry: {} }, fibers)))
        .not.toThrow();
      const res = await invoke(routes[0]!.handler, {
        url: '/chart',
        headers: { [SESSION_HEADER]: 'session-a' },
      });
      expect(res.statusCode).toBe(200);
      expect(await readJson(join(workspace, '.dsh-invest', 'chart.json')))
        .toEqual(DEFAULT_CHART_DOCUMENT);
      // 清理走的是注入回调返回的 disposer,不是 apply 的最终清理链。
      for (const fiber of fibers) fiber.dispose();
    } finally {
      if (previous === undefined) delete process.env.DSH_INVEST_WORKSPACE;
      else process.env.DSH_INVEST_WORKSPACE = previous;
      await rm(workspace, { recursive: true, force: true });
    }
  });

  test('sessions / workspaceRegistry 注入抛错时 apply 不抛错', () => {
    const routes: Array<{ handler: Handler }> = [];
    const ctx = {
      effect() { /* 不执行 */ },
      provide() { /* 服务面不是这条用例的对象 */ },
      inject() {
        throw new Error('服务坏了');
      },
    };
    expect(() => apply(ctx as never)).not.toThrow();
    expect(routes).toHaveLength(0);
  });
});
