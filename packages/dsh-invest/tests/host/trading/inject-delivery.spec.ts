import { expect, it } from 'vitest';
import type { PendingExecutorEvent } from 'dsh-invest-executor';
import { createInjectionDelivery, injectionBodyOf } from '../../../src/host/trading/inject-delivery.ts';
import type { MuxSubscriptionDelivery } from '../../../src/host/mux/session-subscriptions.ts';

const frame = (payload: unknown = { close: 100 }): MuxSubscriptionDelivery => ({
  agentSessionId: 'agent-1',
  subscriptionId: 'sub_1',
  kind: 'bars',
  key: { venue: 'binance', symbol: 'BTCUSDT' },
  payload,
  meta: { asOf: 1_000 },
});

function rig(agents: unknown = { get: () => ({ followup: () => undefined }) }) {
  const events: PendingExecutorEvent[] = [];
  const deliver = createInjectionDelivery({
    append: async (_input, event) => { events.push(event); },
    agents: () => agents,
    now: () => 5_000,
    newId: () => 'abc123',
  });
  return { events, deliver };
}

it('writes prepared, sent, delivered for an online agent', async () => {
  const calls: unknown[] = [];
  const { events, deliver } = rig({ get: () => ({ followup: (input: unknown) => { calls.push(input); } }) });
  const result = await deliver(frame());
  expect(events.map((event) => event.type)).toEqual(['inject/prepared', 'inject/sent', 'inject/delivered']);
  const prepared = events[0]!.data as Record<string, unknown>;
  expect(prepared['injectionId']).toBe('inj_abc123');
  expect(prepared['messageId']).toBe('msg_inj_abc123');
  expect(prepared['subscriptionId']).toBe('sub_1');
  expect(prepared['agentSessionId']).toBe('agent-1');
  expect(prepared['digest']).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(prepared['source']).toMatchObject({ kind: 'bars', at: 1_000 });
  expect((prepared['text'] as string)).toContain('"close":100');
  expect(result).toEqual({ messageId: 'msg_inj_abc123', agentSeq: 1 });
  expect(calls[0]).toMatchObject({ id: 'msg_inj_abc123', role: 'user', content: [{ type: 'text' }] });
});

it('fails without sending when the agent is offline', async () => {
  const { events, deliver } = rig({ get: () => undefined });
  await expect(deliver(frame())).resolves.toEqual({});
  expect(events.map((event) => event.type)).toEqual(['inject/prepared', 'inject/failed']);
  expect(events[1]!.data).toEqual({ injectionId: 'inj_abc123', reason: 'offline' });
});

it('fails when followup throws and never writes delivered', async () => {
  const { events, deliver } = rig({ get: () => ({ followup: () => { throw new Error('boom'); } }) });
  await expect(deliver(frame())).resolves.toEqual({});
  expect(events.map((event) => event.type)).toEqual(['inject/prepared', 'inject/failed']);
  expect((events[1]!.data as { reason: string }).reason).toContain('throws:boom');
});

it('truncates the body to 16 KiB of UTF-8 without breaking the digest rule', () => {
  const body = injectionBodyOf(frame({ blob: 'x'.repeat(40_000) }));
  expect(Buffer.byteLength(body, 'utf8')).toBeLessThanOrEqual(16_384);
  const small = injectionBodyOf(frame());
  expect(small.startsWith('[dsh-invest bars ')).toBe(true);
});
