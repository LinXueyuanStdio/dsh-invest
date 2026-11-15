/**
 * `/dsh-invest/nav-preferences`：GET/PUT、错误信封、缺存储时的 503。
 */

import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createInvestHandler, ROUTE_PREFIX } from '../../../src/index.ts';
import { createNavPreferencesStore } from '../../../src/host/nav/store.ts';
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';
import { NAV_PREFERENCE_SCHEMA_VERSION } from '../../../src/shared/nav.ts';

type Handler = (req: never, res: never) => void | Promise<void>;

interface FakeResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

interface FakeRequest {
  url: string;
  method: string;
  socket: { remoteAddress: string };
  headers?: Record<string, string>;
  destroyed?: number;
  on?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  destroy?: () => void;
}

let dir = '';
let handler: Handler;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dsh-invest-nav-routes-'));
  const store = createNavPreferencesStore({ file: join(dir, '.dsh-invest', 'preferences.sqlite') });
  handler = createInvestHandler(DEFAULT_PREFS, undefined, { navPreferences: store }) as Handler;
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** 发一次请求。 */
async function invoke(options: {
  method?: string;
  url?: string;
  chunks?: Array<string | Uint8Array>;
} = {}): Promise<FakeResponse> {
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
    socket: { remoteAddress: '127.0.0.1' },
  };
  let emitter: EventEmitter | undefined;
  if (options.chunks !== undefined) {
    emitter = new EventEmitter();
    req.on = (event, listener) => { emitter!.on(event, listener); return req; };
    req.destroy = () => { req.destroyed = (req.destroyed ?? 0) + 1; };
  }
  const outcome = (handler as unknown as (req: unknown, res: unknown) => void | Promise<void>)(req, response);
  if (emitter !== undefined) {
    for (const chunk of options.chunks ?? []) emitter.emit('data', chunk);
    emitter.emit('end');
  }
  if (outcome !== undefined) await outcome;
  return res;
}

/** 解析 JSON。 */
function json(response: FakeResponse): Record<string, unknown> {
  return JSON.parse(response.body) as Record<string, unknown>;
}

describe('/nav-preferences', () => {
  test('GET 空表：版本与空 pages', async () => {
    const response = await invoke({ url: '/nav-preferences' });
    expect(response.statusCode).toBe(200);
    expect(json(response)).toEqual({
      schemaVersion: NAV_PREFERENCE_SCHEMA_VERSION,
      pages: [],
      updatedAt: 0,
    });
  });

  test('PUT 保存顺序/显隐；GET 读回来', async () => {
    const put = await invoke({
      method: 'PUT',
      url: '/nav-preferences',
      chunks: [JSON.stringify({
        pages: [
          { id: 'strategy', visible: true },
          { id: 'chart', visible: false },
        ],
      })],
    });
    expect(put.statusCode).toBe(200);
    expect((json(put)['pages'] as unknown[]).length).toBe(2);

    const get = await invoke({ url: '/nav-preferences' });
    expect(get.statusCode).toBe(200);
    const pages = json(get)['pages'] as Array<Record<string, unknown>>;
    expect(pages.map((row) => [row['id'], row['position'], row['visible']])).toEqual([
      ['strategy', 0, true],
      ['chart', 1, false],
    ]);
  });

  test('PUT 非法请求整份拒绝：400 + 扁平信封', async () => {
    for (const body of ['nope', JSON.stringify({ pages: [{ id: '', visible: true }] }), JSON.stringify({})]) {
      const response = await invoke({ method: 'PUT', url: '/nav-preferences', chunks: [body] });
      expect(response.statusCode).toBe(400);
      expect(json(response)['code']).toBe('bad-args');
      expect(typeof json(response)['message']).toBe('string');
    }
  });

  test('没有存储时 GET/PUT 都回 503（不是 404）', async () => {
    const bare = createInvestHandler(DEFAULT_PREFS) as Handler;
    handler = bare;
    for (const method of ['GET', 'PUT']) {
      const response = await invoke({
        method,
        url: '/nav-preferences',
        ...(method === 'PUT' ? { chunks: [JSON.stringify({ pages: [] })] } : {}),
      });
      expect(response.statusCode).toBe(503);
      expect(json(response)['code']).toBe('not-implemented');
    }
  });

  test('方法门：POST/DELETE 回 405', async () => {
    for (const method of ['POST', 'DELETE']) {
      const response = await invoke({ method, url: '/nav-preferences' });
      expect(response.statusCode).toBe(405);
    }
  });

  test('404 清单里有这条路由', async () => {
    const response = await invoke({ url: '/nope' });
    expect(response.statusCode).toBe(404);
    const body = json(response) as { error?: { routes?: string[] } };
    const routes = body.error?.routes ?? [];
    expect(routes).toContain(`GET ${ROUTE_PREFIX}/nav-preferences`);
    expect(routes).toContain(`PUT ${ROUTE_PREFIX}/nav-preferences`);
  });
});
