import { expect, it } from 'vitest';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createExecutorRouteHandler, type ExecutorApiHostOptions } from '../../../src/host/trading/executor-api-host.ts';
import type { TriggerFireResult } from '../../../src/host/trading/executor-session-triggers.ts';

function recorder(): { res: { statusCode: number; setHeader(name: string, value: string): void; write(chunk: string): void; end(body?: string): void }; body: () => string } {
  let body = '';
  return {
    body: () => body,
    res: {
      statusCode: 0,
      setHeader() {},
      write(chunk) { body += chunk; },
      end(chunk) { body += chunk ?? ''; },
    },
  };
}

it('routes a webhook post to the session trigger and returns the outcome', async () => {
  const calls: Array<{ id: string; triggerId: string; headers: Record<string, string> }> = [];
  const handler = createExecutorRouteHandler({
    api: {} as ExecutorSessionApi,
    body: async () => ({ signal: 'buy' }),
    fireWebhook: async (id, triggerId, input) => {
      calls.push({ id, triggerId, headers: input.headers as Record<string, string> });
      return { fired: true, fireId: 'tf_1', outcome: 'held' };
    },
  });
  const { res, body } = recorder();
  const handled = await handler(
    { method: 'POST', url: '/dsh-invest/executor-sessions/exs_1/triggers/trg_1/webhook', headers: { 'x-event-id': 'evt-1' } },
    res,
    '/executor-sessions/exs_1/triggers/trg_1/webhook',
  );
  expect(handled).toBe(true);
  expect(res.statusCode).toBe(200);
  expect(calls).toEqual([{ id: 'exs_1', triggerId: 'trg_1', headers: { 'x-event-id': 'evt-1' } }]);
  expect(JSON.parse(body())).toEqual({ fired: true, fireId: 'tf_1', outcome: 'held' });
});

it('maps a suppressed webhook to 409 and an unknown trigger to 404', async () => {
  const handlerFor = (result: TriggerFireResult): ReturnType<typeof createExecutorRouteHandler> =>
    createExecutorRouteHandler({ api: {} as ExecutorSessionApi, fireWebhook: async () => result } satisfies ExecutorApiHostOptions);
  for (const [reason, status] of [['cooldown', 409], ['unknown-trigger', 404], ['disarmed', 400]] as const) {
    const { res } = recorder();
    await handlerFor({ fired: false, reason })({ method: 'POST', url: '/', headers: {} }, res, '/executor-sessions/exs_1/triggers/trg_1/webhook');
    expect(res.statusCode).toBe(status);
  }
});
