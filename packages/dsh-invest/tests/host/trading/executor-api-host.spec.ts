import { expect, it } from 'vitest';
import { createExecutorSession } from 'dsh-invest-executor-session';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { createExecutorSessionApi } from 'dsh-invest-executor-api';
import { createExecutorRouteHandler, createExecutorSessionSource } from '../../../src/host/trading/executor-api-host.ts';
import { headerOf } from './helpers/executor-session.ts';

const bridge = {
  listActions: () => [],
  inbox: () => [],
  submit: async (call: { actionId: string }) => ({ ok: true as const, actionId: call.actionId, status: 'queued' as const }),
};

async function realApi() {
  const persistence = createMemoryExecutorSessionPersistence();
  const handle = await createExecutorSession({ header: headerOf(), persistence });
  await handle.append([
    { seq: 1, time: 1, type: 'session/created', data: { status: 'created' } },
    { seq: 2, time: 2, type: 'title/title', data: { text: '执行会话 · binance/perp · paper', source: 'auto' } },
  ]);
  const source = createExecutorSessionSource({ open: async (id) => (id === 'es_1' ? handle : undefined) });
  return createExecutorSessionApi({ bridge, sessions: source, now: () => 10 });
}

function response() {
  const out = { statusCode: 0, headers: {} as Record<string, string>, body: '' };
  return {
    out,
    res: {
      get statusCode() { return out.statusCode; },
      set statusCode(value: number) { out.statusCode = value; },
      setHeader(name: string, value: string) { out.headers[name] = value; },
      write(chunk: string) { out.body += chunk; },
      end(body?: string) { out.body += body ?? ''; },
    },
  };
}

it('adapts a real session handle so the API can fold title/status', async () => {
  const api = await realApi();
  const view = await api.snapshot('es_1');
  expect(view).toMatchObject({ executorSessionId: 'es_1', status: 'created', title: '执行会话 · binance/perp · paper', asOfSeq: 2 });
  await expect(api.snapshot('missing')).rejects.toMatchObject({ code: 'not-found' });
});

it('serves snapshot JSON and ignores routes outside the prefix', async () => {
  const api = await realApi();
  const handled = createExecutorRouteHandler({ api });
  const { out, res } = response();
  expect(await handled({ method: 'GET', headers: {} }, res, '/executor-sessions/es_1')).toBe(true);
  expect(out.statusCode).toBe(200);
  expect(JSON.parse(out.body)).toMatchObject({ executorSessionId: 'es_1' });

  const untouched = { statusCode: 0, setHeader() {}, write() {}, end() {} };
  expect(await handled({ method: 'GET', headers: {} }, untouched, '/charts')).toBe(false);
  expect(untouched.statusCode).toBe(0);
});

it('maps not-found to 404 and streams SSE frames with ids', async () => {
  const api = await realApi();
  const handled = createExecutorRouteHandler({ api });
  const { out, res } = response();
  await handled({ method: 'GET', headers: {} }, res, '/executor-sessions/missing');
  expect(out.statusCode).toBe(404);
  expect(JSON.parse(out.body)).toMatchObject({ code: 'not-found' });

  const stream = response();
  await handled({ method: 'GET', headers: {} }, stream.res, '/executor-sessions/es_1/stream');
  expect(stream.out.headers['content-type']).toBe('text/event-stream');
  expect(stream.out.body).toMatch(/^id: 1\ndata: /);
  expect(stream.out.body).toContain('"type":"view/replace"');
});
