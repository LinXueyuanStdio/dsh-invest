import { expect, it } from 'vitest';
import { createExecutorSessionRoutes } from '../src/routes.ts';
import { apiOf, bridgeOf, event, listing, recordOf, sourceWith } from './fixtures.ts';
import { createExecutorSessionApi } from '../src/api.ts';
import type { ActionCall } from 'dsh-invest-executor';

const PERP = 'paper:binance:linear-usdt';

it('rejects a body without a target before touching the bridge', async () => {
  const bridge = bridgeOf([listing()]);
  const routes = createExecutorSessionRoutes(
    createExecutorSessionApi({ bridge, sessions: sourceWith(recordOf([])), now: () => 0 }),
    { newActionId: () => 'act-new' },
  );
  const reply = await routes({ method: 'POST', path: '/dsh-invest/executor-sessions/exs_1/actions', body: { name: 'order.place' } });
  expect(reply).toMatchObject({ ok: false, status: 400, code: 'missing-target' });
});

it('dispatches snapshot and submit', async () => {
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

it('routes key management through the session in the path and never lists the issued secret', async () => {
  const key = { keyId: 'one', name: 'Example', suffix: 'abcd', createdAt: 1234 };
  const routes = createExecutorSessionRoutes({
    ...apiOf([]),
    async createApiKey(executorSessionId, name) {
      expect(executorSessionId).toBe('exs_1');
      expect(name).toBe(key.name);
      return { ...key, apiKey: 'secret' };
    },
    async listApiKeys() { return [key]; },
    async deleteApiKey(executorSessionId, keyId) { return executorSessionId === 'exs_1' && keyId === key.keyId; },
  });
  const path = '/dsh-invest/executor-sessions/exs_1/api-keys';
  expect(await routes({ method: 'POST', path, body: { action: 'create', name: key.name } }))
    .toMatchObject({ status: 200, body: { apiKey: 'secret' } });
  expect(await routes({ method: 'GET', path })).toEqual({ ok: true, status: 200, body: { items: [key] } });
  expect(await routes({ method: 'POST', path, body: { action: 'delete' } })).toMatchObject({ status: 400 });
  expect(await routes({ method: 'POST', path, body: { action: 'delete', keyId: 'one' } }))
    .toMatchObject({ body: { deleted: true } });
});
