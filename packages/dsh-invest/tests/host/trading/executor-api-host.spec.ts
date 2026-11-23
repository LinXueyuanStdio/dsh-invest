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
  // 首帧是尾页 baseline（整份 view + 近期 activity），SSE id 取它的 seq（日志最后一条），
  // 不是从 1 逐条重放；早于尾页的事件由 history 分页补，不在这条流里。
  expect(stream.out.body).toMatch(/^id: 2\ndata: /);
  expect(stream.out.body).toContain('"type":"view/replace"');
});

it('routes approval decisions, timeout policy, and session controls', async () => {
  const api = await realApi();
  const calls: string[] = [];
  const decisions: unknown[] = [];
  let body: unknown = {};
  const handled = createExecutorRouteHandler({
    api,
    body: async () => body,
    decideApproval: (id, actionId, outcome) => { calls.push(`decide:${id}:${actionId}`); decisions.push(outcome); return true; },
    setApprovalPolicy: (id, actionId, policy) => { calls.push(`policy:${id}:${actionId}`); decisions.push(policy); return true; },
    controlSession: (id, action) => { calls.push(`control:${id}:${action}`); return true; },
  });
  body = { outcome: 'approved' };
  let out = response();
  await handled({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/approvals/act-1');
  expect(out.out.statusCode).toBe(200);
  body = { policy: 'auto-accept' };
  out = response();
  await handled({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/approvals/act-1/policy');
  expect(out.out.statusCode).toBe(200);
  out = response();
  await handled({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/pause');
  expect(out.out.statusCode).toBe(200);
  expect(calls).toEqual(['decide:es_1:act-1', 'policy:es_1:act-1', 'control:es_1:pause']);
  expect(decisions).toEqual(['approved', 'auto-accept']);
});

it('routes link and unlink through the executor API', async () => {
  const base = await realApi();
  const calls: string[] = [];
  const api = {
    ...base,
    async link(id: string, agentSessionId: string) { calls.push(`link:${id}:${agentSessionId}`); return true; },
    async unlink(id: string) { calls.push(`unlink:${id}`); return true; },
  };
  let body: unknown = { agentSessionId: 'agent-1' };
  const handled = createExecutorRouteHandler({ api, body: async () => body });

  let out = response();
  await handled({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/link');
  expect(out.out.statusCode).toBe(200);

  body = {};
  out = response();
  await handled({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/link');
  expect(out.out.statusCode).toBe(400);

  out = response();
  await handled({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/unlink');
  expect(out.out.statusCode).toBe(200);
  expect(calls).toEqual(['link:es_1:agent-1', 'unlink:es_1']);
});

it('serves the JSONL account summary from the session view', async () => {
  const base = await realApi();
  const view = await base.snapshot('es_1');
  const api = {
    ...base,
    async snapshot() {
      return {
        ...view,
        portfolio: { ...view.portfolio, byAccount: [{ executorId: 'paper:binance:spot', accountId: 'a1', currency: 'USDT', equity: '10050', unrealizedPnl: '50', exposure: '0' }] },
        positions: [{ ...(view.positions[0] ?? { instrument: 'BTC/USDT', qty: '1', avg: '100', mode: 'paper', executorId: 'paper:binance:spot', accountId: 'a1', notional: '1000' }), accountId: 'a1', notional: '1000' }],
      };
    },
  } as typeof base;
  const handled = createExecutorRouteHandler({ api });
  const { out, res } = response();
  expect(await handled({ method: 'GET', headers: {} }, res, '/executor-sessions/es_1/accounts/a1/summary')).toBe(true);
  expect(out.statusCode).toBe(200);
  expect(JSON.parse(out.body)).toEqual({ summary: { equity: 10050, pnl: 50, dayPnl: 0, positionsValue: 1000 } });
});
