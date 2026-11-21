import { expect, it } from 'vitest';
import { PATCH_SECTIONS, createExecutorSessionApi } from '../src/api.ts';
import { bridgeOf, event, header, listing, recordOf, sourceWith } from './fixtures.ts';

const PERP = 'paper:binance:usdm';
const actionCall = (seq: number) => event(seq, 'action/call', {
  actionId: 'act-2', name: 'order.place', actor: 'human', admission: 'next-step',
  target: { kind: 'executor', executorId: PERP, accountId: 'a-perp' }, args: {},
});

it('emits one replace then strictly increasing patches and skips late/duplicate seqs', async () => {
  const api = createExecutorSessionApi({
    bridge: bridgeOf([listing()]),
    sessions: sourceWith(recordOf([
      event(1, 'session/created', { status: 'created' }),
      event(2, 'title/title', { text: '会话', source: 'auto' }),
      actionCall(3),
      actionCall(3),
      event(2, 'title/title', { text: '迟到的标题', source: 'auto' }),
      event(4, 'clock/started', { schedule: { kind: 'every', everyMs: 60_000 }, nextAt: 60_000 }),
      event(5, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
      event(6, 'clock/tick', { at: 120_000, scheduledAt: 120_000, cause: 'bar', coalescedCount: 1, barCount: 2 }),
    ])),
    now: () => 0,
  });
  const seen: Array<{ seq: number; type: string }> = [];
  const patches: Array<Partial<Record<string, unknown>>> = [];
  for await (const frame of api.eventStream(header.executorSessionId)) {
    seen.push({ seq: frame.seq, type: frame.type });
    if (frame.type === 'view/patch') patches.push(frame.patch as Partial<Record<string, unknown>>);
  }
  expect(seen).toEqual([
    { seq: 1, type: 'view/replace' },
    { seq: 2, type: 'view/patch' },
    { seq: 3, type: 'view/patch' },
    { seq: 4, type: 'view/patch' },
    { seq: 5, type: 'view/patch' },
    { seq: 6, type: 'view/patch' },
  ]);
  expect(patches[0]).toMatchObject({ title: '会话', asOfSeq: 2 });
  expect(patches[1]!.asOfSeq).toBe(3);
  expect(Object.keys(patches[1]!).sort()).toEqual(['actions', 'activity', 'approvals', 'asOfSeq', 'inbox']);
  expect((patches[1] as { title?: string }).title).toBeUndefined();
  expect(patches.map((patch) => patch.asOfSeq)).toEqual([2, 3, 4, 5, 6]);
  expect(patches[2]).toMatchObject({
    asOfSeq: 4,
    clock: { status: 'running', scheduleKind: 'every', nextAt: 60_000, lastTickAt: null },
  });
  expect(patches[3]).toMatchObject({
    asOfSeq: 5,
    clock: { lastTickAt: 60_000, lastCause: 'schedule', coalescedCount: 0, barCount: 0 },
  });
  expect(patches[4]).toMatchObject({
    asOfSeq: 6,
    clock: { lastTickAt: 120_000, lastCause: 'bar', coalescedCount: 1, barCount: 2 },
  });
  expect(Object.keys(patches[4]!).sort()).toEqual(['activity', 'asOfSeq', 'clock']);
});

it('rejects a malformed fromSeq and a missing session', async () => {
  const api = createExecutorSessionApi({ bridge: bridgeOf([]), sessions: sourceWith(recordOf([])), now: () => 0 });
  const iterate = async () => { for await (const _ of api.eventStream(header.executorSessionId, -1)) { /* drain */ } };
  await expect(iterate()).rejects.toMatchObject({ code: 'bad-from-seq' });
  const missing = async () => { for await (const _ of api.eventStream('es_missing')) { /* drain */ } };
  await expect(missing()).rejects.toMatchObject({ code: 'not-found' });
});

it('maps every event group to a section list', () => {
  expect(Object.keys(PATCH_SECTIONS).sort()).toEqual(
    ['account', 'action', 'clock', 'error', 'fill', 'link', 'market', 'order', 'position', 'reconcile', 'risk', 'session', 'step', 'title', 'turn', 'venue'],
  );
});

it('carries link, order, fill, account, position, and reconcile events without a raw log field', async () => {
  const api = createExecutorSessionApi({
    bridge: bridgeOf([]),
    sessions: sourceWith(recordOf([
      event(1, 'session/created', { status: 'created' }),
      event(2, 'link/agent', { sessionId: 'agent-1' }),
      event(3, 'order/ack', { executorId: PERP, accountId: 'a-perp', mode: 'paper', clientOrderId: 'c1', status: 'ack', qty: 1, price: 2 }),
      event(4, 'fill/fill', { fillId: 'f1', orderId: 'c1', executorId: PERP, accountId: 'a-perp', mode: 'paper', qty: 1, price: 2, fee: 0, source: 'session' }),
      event(5, 'account/snapshot', { executorId: PERP, accountId: 'a-perp', mode: 'paper', venue: 'binance', currency: 'USDT', balances: {}, cash: 10, equity: 12 }),
      event(6, 'position/snapshot', { executorId: PERP, accountId: 'a-perp', mode: 'paper', instrument: 'BTCUSDT', qty: 1, avg: 2 }),
      event(7, 'reconcile/drift', { executorId: PERP, accountId: 'a-perp', mode: 'paper', diff: [{ field: 'venue', local: 'ok', external: 'x' }], requiresAgent: true }),
    ])),
    now: () => 0,
  });
  const patches: Array<{ seq: number; keys: string[]; link?: unknown }> = [];
  for await (const frame of api.eventStream(header.executorSessionId)) {
    if (frame.type !== 'view/patch') continue;
    patches.push({ seq: frame.seq, keys: Object.keys(frame.patch).sort(), ...((frame.patch as { link?: unknown }).link === undefined ? {} : { link: (frame.patch as { link?: unknown }).link }) });
  }
  expect(patches.map((patch) => patch.seq)).toEqual([2, 3, 4, 5, 6, 7]);
  expect(patches[0]!.keys).toEqual(['activity', 'asOfSeq']);
  expect(patches[1]!.keys).toEqual(['activity', 'asOfSeq', 'orders', 'portfolio']);
  expect(patches[2]!.keys).toEqual(['activity', 'asOfSeq', 'fills', 'orders', 'portfolio', 'positions']);
  expect(patches[3]!.keys).toEqual(['accounts', 'activity', 'asOfSeq', 'portfolio']);
  expect(patches[4]!.keys).toEqual(['activity', 'asOfSeq', 'portfolio', 'positions']);
  expect(patches[5]!.keys).toEqual(['activity', 'asOfSeq', 'reconcile']);
});

it('does not break the stream on risk, venue, or turn groups', async () => {
  const api = createExecutorSessionApi({
    bridge: bridgeOf([]),
    sessions: sourceWith(recordOf([
      event(1, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } }),
      event(2, 'risk/assess', { actionId: 'a1', verdict: 'allow', policy: 'human', deadline: 1 }),
      event(3, 'venue/call', { requestId: 'r1', executorId: PERP, accountId: 'a-perp', mode: 'paper' }),
      event(4, 'turn/end', { turn: 1, reason: 'heartbeat' }),
    ])),
    now: () => 0,
  });
  const frames: string[] = [];
  for await (const frame of api.eventStream(header.executorSessionId)) frames.push(frame.type);
  expect(frames).toEqual(['view/replace', 'view/patch', 'view/patch', 'view/patch']);
});
