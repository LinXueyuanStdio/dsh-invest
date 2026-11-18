/**
 * `/dsh-invest-home/*` 一次性 HTTP 写路由的判据。
 *
 * UI 读布局走的是控制 dataset(WS),所以这里只剩三件事:**写**、**诊断**、**门**。
 * 用例钉的是这几条只有路由层才存在的契约:
 *
 * 1. 门在最前面 —— 非本机连「这个方法支不支持」都不该知道;读不到 `remoteAddress`
 *    时拒绝(不做「读不到就放行」的降级)。
 * 2. 失败码与状态一一对应:`bad-args`→400、`stale-revision`→409(带当前 revision)、
 *    存储不可用/未知写失败→503、超过 64 KiB→413。
 * 3. 响应一律 `application/json` + `no-store`,HEAD 不写 body —— 布局是活偏好,任何
 *    中间层缓存一份旧布局都会让「保存了没生效」变成玄学。
 * 4. `GET /layout` 只是诊断口(页面不调用),`GET /health` 报可用性。
 */

import { describe, expect, it } from 'vitest';
import type { HomeCardView, LayoutRow } from '../../src/shared/cards.ts';
import { StaleLayoutRevisionError } from '../../src/host/layout-db.ts';
import {
  BadLayoutArgsError,
  type HomeLayoutPatch,
  type HomeLayoutSnapshot,
  type InvestHomeCardsService,
} from '../../src/host/registry.ts';
import { handleHomeRoute } from '../../src/host/routes.ts';

/** 两种语言同文的测试文案。 */
function text(value: string): { zh: string; en: string } {
  return { zh: value, en: value };
}

function row(id: string, overrides: Partial<LayoutRow> = {}): LayoutRow {
  return { id, enabled: true, span: 1, ...overrides };
}

function view(id: string, position: number): HomeCardView {
  return {
    id,
    name: text(id),
    description: text(id),
    available: false,
    reason: 'no-provider',
    enabled: true,
    position,
    span: 1,
  };
}

/** 一个可控的假服务:记录写、按需失败。 */
interface FakeService {
  readonly service: InvestHomeCardsService;
  readonly setCalls: HomeLayoutPatch[];
  readonly resetCalls: Array<number | undefined>;
  readonly errors: { read?: unknown; set?: unknown; reset?: unknown };
  /** 把下一份快照的 revision 换掉(模拟别的页面刚写过)。 */
  revision: number;
}

function fakeService(): FakeService {
  let revision = 3;
  let persisted = true;
  let rows: LayoutRow[] = [row('a', { span: 2 }), row('b')];
  const setCalls: HomeLayoutPatch[] = [];
  const resetCalls: Array<number | undefined> = [];
  const errors: FakeService['errors'] = {};

  const snapshot = (): HomeLayoutSnapshot => ({
    revision,
    persisted,
    status: 'ready',
    cards: [...rows],
    catalog: rows.map((one, position) => view(one.id, position)),
  });

  const fake: FakeService = {
    errors,
    setCalls,
    resetCalls,
    revision: 3,
    service: {
      features: ['cards', 'layout'],
      register: () => () => {},
      cards: () => snapshot().catalog,

      async readLayout() {
        if (errors.read !== undefined) throw errors.read;
        return snapshot();
      },

      async setLayout(patch) {
        setCalls.push(patch);
        if (errors.set !== undefined) throw errors.set;
        if (patch.baseRevision !== undefined && patch.baseRevision !== revision) {
          throw new StaleLayoutRevisionError(revision);
        }
        revision += 1;
        persisted = true;
        if (patch.order !== undefined) {
          const byId = new Map(rows.map((one) => [one.id, one]));
          rows = patch.order.map((id) => byId.get(id) ?? row(id));
        }
        return snapshot();
      },

      async resetLayout(baseRevision) {
        resetCalls.push(baseRevision);
        if (errors.reset !== undefined) throw errors.reset;
        if (baseRevision !== undefined && baseRevision !== revision) {
          throw new StaleLayoutRevisionError(revision);
        }
        revision += 1;
        persisted = true;
        rows = [row('a', { span: 2 }), row('b')];
        return snapshot();
      },

      subscribe: () => () => {},
      subscribeLayout: () => () => {},
    },
  };
  return fake;
}

/** 请求替身:只回放 `data`/`end`,够 `readBody` 用。 */
interface FakeRequest {
  readonly method: string;
  readonly url?: string;
  readonly socket: { readonly remoteAddress?: string };
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  destroy?(): void;
}

function request(options: {
  readonly method?: string;
  readonly url?: string;
  /** `null` = 读不到地址(与真实 socket 一致)。 */
  readonly remoteAddress?: string | null;
  readonly body?: string;
  /** 直接给字节块,用来造「超过 64 KiB」的单块体。 */
  readonly chunks?: readonly unknown[];
  readonly withStream?: boolean;
} = {}): FakeRequest {
  const method = (options.method ?? 'GET').toUpperCase();
  const chunks = options.chunks ?? (options.body === undefined ? [] : [options.body]);
  const stream = options.withStream ?? (options.body !== undefined || options.chunks !== undefined);
  if (!stream) {
    return {
      method,
      ...(options.url === undefined ? {} : { url: options.url }),
      socket: { remoteAddress: options.remoteAddress === null ? undefined : options.remoteAddress ?? '127.0.0.1' },
    };
  }
  const req: FakeRequest = {
    method,
    ...(options.url === undefined ? {} : { url: options.url }),
    socket: { remoteAddress: options.remoteAddress === null ? undefined : options.remoteAddress ?? '127.0.0.1' },
    on(event, listener) {
      // 与真实流同序:注册 data 时先给块,注册 end 时收尾。readBody 正是按这个顺序挂的。
      if (event === 'data') for (const chunk of chunks) listener(chunk);
      if (event === 'end') listener();
      return req;
    },
  };
  return req;
}

interface FakeResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  ended: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

function response(): FakeResponse {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    ended: 0,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(value) {
      this.ended += 1;
      this.body = value ?? '';
    },
  };
}

/** 发一条请求并解析 JSON 响应。 */
async function call(
  req: FakeRequest,
  deps: { service: InvestHomeCardsService },
): Promise<{ readonly status: number; readonly json: Record<string, unknown>; readonly res: FakeResponse }> {
  const res = response();
  const handled = await handleHomeRoute(req as never, res as never, deps);
  expect(handled).toBe(true);
  return { status: res.statusCode, json: res.body === '' ? {} : JSON.parse(res.body) as Record<string, unknown>, res };
}

describe('本机门', () => {
  it('非本机一律 403,连健康面和写路由都不例外', async () => {
    const fake = fakeService();
    for (const path of ['/health', '/layout']) {
      for (const method of ['GET', 'PUT']) {
        const { status, json } = await call(
          request({ method, url: path, remoteAddress: '10.0.0.1' }),
          { service: fake.service },
        );
        expect(status).toBe(403);
        expect(json).toMatchObject({ ok: false, code: 'forbidden' });
      }
    }
    expect(fake.setCalls).toHaveLength(0);
  });

  it('读不到 remoteAddress 时同样拒绝(不降级放行)', async () => {
    const { status } = await call(request({ url: '/health', remoteAddress: null }), { service: fakeService().service });
    expect(status).toBe(403);
  });

  it('本机四种写法都放行(IPv4 / IPv6 / 映射形式)', async () => {
    for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
      const { status } = await call(request({ url: '/health', remoteAddress: address }), { service: fakeService().service });
      expect(status).toBe(200);
    }
  });
});

describe('GET /health', () => {
  it('报插件名、能力与当前布局状态', async () => {
    const fake = fakeService();
    const { status, json, res } = await call(request({ url: '/health' }), { service: fake.service });
    expect(status).toBe(200);
    expect(json).toMatchObject({
      ok: true,
      data: {
        name: 'dsh-invest-home',
        features: ['cards', 'layout'],
        revision: 3,
        status: 'ready',
        persisted: true,
      },
    });
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('读不出来时回 503 storage-unavailable,不假装健康', async () => {
    const fake = fakeService();
    fake.errors.read = new Error('home layout: DB 已释放');
    const { status, json } = await call(request({ url: '/health' }), { service: fake.service });
    expect(status).toBe(503);
    expect(json).toMatchObject({ ok: false, code: 'storage-unavailable' });
  });
});

describe('GET /layout(诊断)', () => {
  it('回整份快照:布局行与 joined 目录都在', async () => {
    const fake = fakeService();
    const { status, json } = await call(request({ url: '/layout' }), { service: fake.service });
    expect(status).toBe(200);
    const data = json['data'] as Record<string, unknown>;
    expect(data).toMatchObject({ revision: 3, persisted: true, status: 'ready' });
    expect((data['cards'] as LayoutRow[]).map((one) => one.id)).toEqual(['a', 'b']);
    expect((data['catalog'] as HomeCardView[]).map((one) => one.id)).toEqual(['a', 'b']);
  });

  it('HEAD 只回头,不写 body', async () => {
    const res = response();
    const handled = await handleHomeRoute(request({ method: 'HEAD', url: '/layout' }) as never, res as never, {
      service: fakeService().service,
    });
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('接受带前缀与查询串的 url(载体两种形态都容错)', async () => {
    const fake = fakeService();
    const { status } = await call(
      request({ url: '/dsh-invest-home/layout?pretty=1' }),
      { service: fake.service },
    );
    expect(status).toBe(200);
  });
});

describe('PUT /layout', () => {
  it('解析 {baseRevision,order,cards} 并回写后的快照', async () => {
    const fake = fakeService();
    const body = JSON.stringify({ baseRevision: 3, order: ['b', 'a'], cards: { a: { enabled: false, span: 2 } } });
    const { status, json } = await call(
      request({ method: 'PUT', url: '/layout', body }),
      { service: fake.service },
    );
    expect(status).toBe(200);
    expect(json).toMatchObject({ ok: true, data: { revision: 4, persisted: true } });
    expect(fake.setCalls).toEqual([{ baseRevision: 3, order: ['b', 'a'], cards: { a: { enabled: false, span: 2 } } }]);
  });

  it('revision 过期回 409,并带当前 revision', async () => {
    const fake = fakeService();
    const { status, json } = await call(
      request({ method: 'PUT', url: '/layout', body: JSON.stringify({ baseRevision: 0, order: ['a', 'b'] }) }),
      { service: fake.service },
    );
    expect(status).toBe(409);
    expect(json).toMatchObject({ ok: false, code: 'stale-revision', revision: 3 });
  });

  it('参数不合法回 400 bad-args:非法 JSON / 不是对象 / baseRevision / order / cards', async () => {
    const fake = fakeService();
    const bodies = [
      '{oops',
      '[]',
      '"order"',
      JSON.stringify({ baseRevision: -1 }),
      JSON.stringify({ baseRevision: 1.5 }),
      JSON.stringify({ order: 'a,b' }),
      JSON.stringify({ order: [1] }),
      JSON.stringify({ cards: [] }),
      JSON.stringify({ cards: { a: { enabled: 'yes' } } }),
    ];
    for (const body of bodies) {
      const { status, json } = await call(
        request({ method: 'PUT', url: '/layout', body }),
        { service: fake.service },
      );
      expect(status, body).toBe(400);
      expect(json).toMatchObject({ ok: false, code: 'bad-args' });
    }
    expect(fake.setCalls).toHaveLength(0);
  });

  it('请求体读不出来(连接没给流)回 400,不把「没收到」当「空补丁」', async () => {
    const fake = fakeService();
    const { status } = await call(request({ method: 'PUT', url: '/layout' }), { service: fake.service });
    expect(status).toBe(400);
    expect(fake.setCalls).toHaveLength(0);
  });

  it('请求体超过 64 KiB 回 413,并且根本不写库', async () => {
    const fake = fakeService();
    const { status, json } = await call(
      request({ method: 'PUT', url: '/layout', chunks: ['x'.repeat(64 * 1024 + 1)] }),
      { service: fake.service },
    );
    expect(status).toBe(413);
    expect(json).toMatchObject({ ok: false, code: 'payload-too-large' });
    expect(fake.setCalls).toHaveLength(0);
  });

  it('服务的 bad-args 原样折成 400', async () => {
    const fake = fakeService();
    fake.errors.set = new BadLayoutArgsError('order 不是当前目录的完整排列');
    const { status, json } = await call(
      request({ method: 'PUT', url: '/layout', body: JSON.stringify({ order: ['a'] }) }),
      { service: fake.service },
    );
    expect(status).toBe(400);
    expect(json).toMatchObject({ ok: false, code: 'bad-args' });
  });

  it('存储写失败回 503 storage-unavailable(不是 500「脚本炸了」)', async () => {
    const fake = fakeService();
    fake.errors.set = new Error('SQLITE_FULL: database or disk is full');
    const { status, json } = await call(
      request({ method: 'PUT', url: '/layout', body: JSON.stringify({ order: ['a', 'b'] }) }),
      { service: fake.service },
    );
    expect(status).toBe(503);
    expect(json).toMatchObject({ ok: false, code: 'storage-unavailable' });
  });
});

describe('POST reset', () => {
  it('两条路径都认:/reset 与 /layout/reset(Spec A.1 与计划的写法)', async () => {
    for (const url of ['/reset', '/layout/reset']) {
      const fake = fakeService();
      const { status, json } = await call(request({ method: 'POST', url }), { service: fake.service });
      expect(status, url).toBe(200);
      expect(json).toMatchObject({ ok: true, data: { revision: 4, persisted: true } });
      expect(fake.resetCalls).toEqual([undefined]);
    }
  });

  it('带 baseRevision 时传下去并做冲突检查', async () => {
    const fake = fakeService();
    const { status } = await call(
      request({ method: 'POST', url: '/layout/reset', body: JSON.stringify({ baseRevision: 3 }) }),
      { service: fake.service },
    );
    expect(status).toBe(200);
    expect(fake.resetCalls).toEqual([3]);

    const stale = fakeService();
    const denied = await call(
      request({ method: 'POST', url: '/layout/reset', body: JSON.stringify({ baseRevision: 1 }) }),
      { service: stale.service },
    );
    expect(denied.status).toBe(409);
    expect(denied.json).toMatchObject({ ok: false, code: 'stale-revision', revision: 3 });
  });

  it('请求体里的 baseRevision 不合法回 400', async () => {
    const fake = fakeService();
    const { status } = await call(
      request({ method: 'POST', url: '/reset', body: JSON.stringify({ baseRevision: '3' }) }),
      { service: fake.service },
    );
    expect(status).toBe(400);
    expect(fake.resetCalls).toHaveLength(0);
  });

  it('重置失败(打不开库)回 503', async () => {
    const fake = fakeService();
    fake.errors.reset = new Error('SQLITE_CANTOPEN');
    const { status, json } = await call(request({ method: 'POST', url: '/reset' }), { service: fake.service });
    expect(status).toBe(503);
    expect(json).toMatchObject({ ok: false, code: 'storage-unavailable' });
  });
});

describe('方法与非本插件的路径', () => {
  it('已知路径上的错方法回 405', async () => {
    for (const [method, url] of [['DELETE', '/layout'], ['GET', '/reset'], ['POST', '/health']] as const) {
      const { status, json } = await call(request({ method, url }), { service: fakeService().service });
      expect(status, `${method} ${url}`).toBe(405);
      expect(json).toMatchObject({ ok: false, code: 'method-not-allowed' });
    }
  });

  it('别的路径一律不认领:返回 false 且不写响应', async () => {
    for (const url of ['/', '/cards', '/layout/extra', '/dsh-invest-home-other/health']) {
      const res = response();
      const handled = await handleHomeRoute(request({ url }) as never, res as never, {
        service: fakeService().service,
      });
      expect(handled, url).toBe(false);
      expect(res.ended, url).toBe(0);
      expect(res.statusCode, url).toBe(0);
    }
  });
});
