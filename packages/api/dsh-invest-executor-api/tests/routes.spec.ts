import { expect, it } from 'vitest';
import { createExecutorSessionRoutes, registerExecutorSessionRoutes, toSseFrames } from '../src/routes.ts';
import { createExecutorSessionApi } from '../src/api.ts';
import { bridgeOf, event, header, listing, recordOf, sourceWith } from './fixtures.ts';

const PERP = 'paper:binance:usdm';

function api() {
  return createExecutorSessionApi({
    bridge: bridgeOf([listing()]),
    sessions: sourceWith(recordOf([
      event(1, 'session/created', { status: 'created' }),
      event(2, 'action/call', { actionId: 'act-2', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: PERP, accountId: 'a-perp' }, args: {} }),
    ])),
    now: () => 0,
  });
}

it('rejects a body without a target before touching the bridge', async () => {
  const bridge = bridgeOf([listing()]);
  const routes = createExecutorSessionRoutes(
    createExecutorSessionApi({ bridge, sessions: sourceWith(recordOf([])), now: () => 0 }),
    { newActionId: () => 'act-new' },
  );
  const reply = await routes({ method: 'POST', path: '/dsh-invest/executor-sessions/es_1/actions', body: { name: 'order.place' } });
  expect(reply).toMatchObject({ ok: false, status: 400, code: 'missing-target' });
  expect(bridge.submits).toHaveLength(0);
});

it('dispatches snapshot, submit, and stream', async () => {
  const bridge = bridgeOf([listing()]);
  const routes = createExecutorSessionRoutes(
    createExecutorSessionApi({ bridge, sessions: sourceWith(recordOf([event(1, 'session/created', { status: 'created' })])), now: () => 0 }),
    { newActionId: () => 'act-new' },
  );
  const snapshot = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1' });
  expect(snapshot).toMatchObject({ ok: true, status: 200, body: { executorSessionId: 'es_1' } });

  const submitted = await routes({
    method: 'POST', path: '/dsh-invest/executor-sessions/es_1/actions',
    body: { name: 'order.place', target: { kind: 'executor', executorId: PERP, accountId: 'a-perp' }, args: { symbol: 'BTCUSDT' } },
  });
  expect(submitted).toMatchObject({ ok: true, status: 200, body: { ok: true, actionId: 'act-new' } });
  expect(bridge.submits[0]).toMatchObject({ actor: 'human', admission: 'next-step' });

  const stream = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1/stream?fromSeq=1' });
  if (!stream.ok || !('stream' in stream)) throw new Error('stream expected');
  const frames: string[] = [];
  for await (const frame of stream.stream) frames.push(frame);
  expect(frames).toHaveLength(1);
  expect(frames[0]).toMatch(/^id: 1\ndata: \{.*"type":"view\/replace".*\}\n\n$/s);
  expect(JSON.parse(frames[0]!.split('\n')[1]!.slice('data: '.length))).toMatchObject({ seq: 1, type: 'view/replace' });
});

it('registers the documented paths and disposes them', async () => {
  const registrar = {
    paths: [] as string[],
    get(path: string) { this.paths.push(`GET ${path}`); return () => {}; },
    post(path: string) { this.paths.push(`POST ${path}`); return () => {}; },
    stream(path: string) { this.paths.push(`STREAM ${path}`); return () => {}; },
  };
  const dispose = registerExecutorSessionRoutes(registrar, api());
  expect(registrar.paths).toEqual([
    'GET /dsh-invest/executor-sessions',
    'POST /dsh-invest/executor-sessions',
    'POST /dsh-invest/executor-sessions/backtest',
    'GET /dsh-invest/executor-sessions/:id',
    'POST /dsh-invest/executor-sessions/:id/actions',
    'STREAM /dsh-invest/executor-sessions/:id/stream',
  ]);
  dispose();
  const unknown = await createExecutorSessionRoutes(api())({
    method: 'GET', path: '/dsh-invest/executor-sessions/es_1/unknown',
  });
  expect(unknown).toMatchObject({ ok: false, status: 404 });
});

it('lists and creates through the collection routes', async () => {
  const base = api();
  const created: unknown[] = [];
  const routes = createExecutorSessionRoutes({
    ...base,
    async list() {
      return [{ executorSessionId: 'es_1', createdAt: 1, lastSeq: 4 }];
    },
    async create(input) {
      created.push(input);
      return base.snapshot('es_1');
    },
  });

  const listed = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions' });
  expect(listed).toMatchObject({ ok: true, status: 200, body: [{ executorSessionId: 'es_1', createdAt: 1, lastSeq: 4 }] });

  const missing = await routes({ method: 'POST', path: '/dsh-invest/executor-sessions', body: { agentSessionId: 'a' } });
  expect(missing).toMatchObject({ ok: false, status: 400, code: 'bad-body' });

  const reply = await routes({
    method: 'POST',
    path: '/dsh-invest/executor-sessions',
    body: { header, agentSessionId: 'agent-1', strategyId: 'strategy-1' },
  });
  expect(reply).toMatchObject({ ok: true, status: 200, body: { executorSessionId: 'es_1' } });
  expect(created[0]).toMatchObject({ agentSessionId: 'agent-1', strategyId: 'strategy-1' });

  const noCreate = createExecutorSessionRoutes({ ...base, list: undefined, create: undefined });
  expect(await noCreate({ method: 'POST', path: '/dsh-invest/executor-sessions', body: { header } }))
    .toMatchObject({ ok: false, status: 405 });
});

it('frames the same events it receives', async () => {
  async function* one() {
    yield { seq: 7, type: 'view/patch' as const, patch: { asOfSeq: 7 } };
  }
  const frames: string[] = [];
  for await (const frame of toSseFrames(one())) frames.push(frame);
  expect(frames).toEqual(['id: 7\ndata: {"seq":7,"type":"view/patch","patch":{"asOfSeq":7}}\n\n']);
});

it('creates a terminal backtest session through its own route', async () => {
  const base = api();
  const calls: unknown[] = [];
  const routes = createExecutorSessionRoutes({
    ...base,
    createBacktest: async (input) => {
      calls.push(input);
      return { executorSessionId: 'es_b', asOfSeq: 1, status: 'stopped' } as never;
    },
  });
  const reply = await routes({
    method: 'POST', path: '/dsh-invest/executor-sessions/backtest',
    body: { name: 'Main · Backtest 1', engineId: 'simple', initialCash: 10000, finalEquity: 11000, pnl: 1000, pnlPct: 10, maxDrawdownPct: 1 },
  });
  expect(reply).toMatchObject({ ok: true, status: 200, body: { executorSessionId: 'es_b' } });
  expect(calls[0]).toMatchObject({ name: 'Main · Backtest 1', engineId: 'simple' });
  expect(await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/backtest' })).toMatchObject({ ok: false, status: 405 });
});
