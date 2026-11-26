import { expect, it } from 'vitest';
import { createExecutorSessionRoutes, registerExecutorSessionRoutes, toSseFrames } from '../src/routes.ts';
import { apiOf, bridgeOf, event, listing, recordOf, sourceWith } from './fixtures.ts';
import { createExecutorSessionApi } from '../src/api.ts';
import type { ActionCall } from 'dsh-invest-executor';

const PERP = 'paper:binance:usdm';

it('rejects a body without a target before touching the bridge', async () => {
  const bridge = bridgeOf([listing()]);
  const routes = createExecutorSessionRoutes(
    createExecutorSessionApi({ bridge, sessions: sourceWith(recordOf([])), now: () => 0 }),
    { newActionId: () => 'act-new' },
  );
  const reply = await routes({ method: 'POST', path: '/dsh-invest/executor-sessions/exs_1/actions', body: { name: 'order.place' } });
  expect(reply).toMatchObject({ ok: false, status: 400, code: 'missing-target' });
});

it('dispatches snapshot, submit, and stream', async () => {
  const bridge = bridgeOf();
  const api = createExecutorSessionApi({
    bridge,
    sessions: sourceWith(recordOf([event(1, 'session/created', { by: 'human' })])),
    now: () => 0,
  });
  const routes = createExecutorSessionRoutes(api, { newActionId: () => 'act-new' });
  const snapshot = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/exs_1' });
  expect(snapshot).toMatchObject({ ok: true, status: 200, body: { executorSessionId: 'exs_1' } });

  const submitted = await routes({
    method: 'POST', path: '/dsh-invest/executor-sessions/exs_1/actions',
    body: { name: 'order.place', target: { kind: 'executor', executorId: PERP, accountId: 'a-perp' }, args: { symbol: 'BTCUSDT' } },
  });
  expect(submitted).toMatchObject({ ok: true, status: 200, body: { ok: true, actionId: 'act-1' } });

  const stream = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/exs_1/stream?fromSeq=1' });
  if (!stream.ok || !('stream' in stream)) throw new Error('stream expected');
  const frames: string[] = [];
  for await (const frame of stream.stream) frames.push(frame);
  expect(frames).toHaveLength(1);
  expect(frames[0]).toMatch(/^id: 1\ndata: \{.*"type":"view\/replace".*\}\n\n$/s);
});

it('passes the agent session through when an agent submits an action', async () => {
  const calls: ActionCall[] = [];
  const api = createExecutorSessionApi({
    bridge: {
      listActions: () => [listing()],
      inbox: () => [],
      async submit(call) {
        calls.push(call);
        return { ok: true, actionId: call.actionId, status: 'queued' };
      },
    },
    sessions: sourceWith(recordOf([event(1, 'session/created', { by: 'human' })])),
    now: () => 0,
  });
  const routes = createExecutorSessionRoutes(api, { newActionId: () => 'act-new' });
  await routes({
    method: 'POST', path: '/dsh-invest/executor-sessions/exs_1/actions',
    body: {
      name: 'subscribe', target: { kind: 'compose' }, actor: 'agent', agentSessionId: 'agent-1',
      args: { kind: 'bars', key: { symbol: 'BTCUSDT' } },
    },
  });
  expect(calls[0]).toMatchObject({
    name: 'subscribe', actor: 'agent', agentSessionId: 'agent-1', target: { kind: 'compose' },
  });
});

it('registers the documented paths and disposes them', () => {
  const paths: string[] = [];
  const disposers: number[] = [];
  const registrar = {
    get(path: string) { paths.push(`GET ${path}`); return () => { disposers.push(1); }; },
    post(path: string) { paths.push(`POST ${path}`); return () => { disposers.push(1); }; },
    stream(path: string) { paths.push(`STREAM ${path}`); return () => { disposers.push(1); }; },
  };
  const dispose = registerExecutorSessionRoutes(registrar, apiOf([]));
  expect(paths).toEqual([
    'GET /dsh-invest/executor-sessions',
    'POST /dsh-invest/executor-sessions',
    'POST /dsh-invest/executor-sessions/backtest',
    'GET /dsh-invest/executor-sessions/:id',
    'POST /dsh-invest/executor-sessions/:id/actions',
    'STREAM /dsh-invest/executor-sessions/:id/stream',
  ]);
  dispose();
  expect(disposers).toHaveLength(6);
});

it('formats an SSE frame with the event seq as id', async () => {
  async function* frames(): AsyncIterable<{ seq: number; type: string }> {
    yield { seq: 3, type: 'view/replace' };
  }
  const out: string[] = [];
  for await (const frame of toSseFrames(frames())) out.push(frame);
  expect(out).toEqual(['id: 3\ndata: {"seq":3,"type":"view/replace"}\n\n']);
});
