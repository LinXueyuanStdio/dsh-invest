import { expect, it } from 'vitest';
import type { ExecutorViewEvent } from '../src/api.ts';
import { PATCH_SECTIONS, createExecutorSessionApi } from '../src/api.ts';
import type { ExecutorSessionSource } from '../src/source.ts';
import type { ExecutorSessionView } from '../src/view.ts';
import { bridgeOf, event, header, listing } from './fixtures.ts';

const PERP = 'paper:binance:usdm';
const actionCall = (seq: number) => event(seq, 'action/call', {
  actionId: `act-${String(seq)}`, name: 'order.place', actor: 'human', admission: 'next-step',
  target: { kind: 'executor', executorId: PERP, accountId: 'a-perp' }, args: {},
});

/**
 * live 轮询的可变源。`ignoreFromSeq` 模拟不守 fromSeq 的源，用来证明
 * `seq < fromSeq` / `seq <= lastSeq` 两道门都由 api 自己兜住。
 */
function mutableSource(log: ReturnType<typeof event>[], ignoreFromSeq = false): ExecutorSessionSource {
  return {
    async get(id: string) {
      if (id !== header.executorSessionId) return undefined;
      return {
        id,
        header,
        events: async function* ({ fromSeq = 1 }: { fromSeq?: number } = {}) {
          for (const entry of [...log]) if (ignoreFromSeq || entry.seq >= fromSeq) yield entry;
        },
      };
    },
  };
}

async function take(iterator: AsyncIterator<ExecutorViewEvent>, count: number): Promise<ExecutorViewEvent[]> {
  const frames: ExecutorViewEvent[] = [];
  for (let index = 0; index < count; index += 1) {
    const next = await iterator.next();
    if (next.done === true) break;
    frames.push(next.value);
  }
  await iterator.return?.();
  return frames;
}

function viewOf(frame: ExecutorViewEvent | undefined): ExecutorSessionView {
  if (frame?.type !== 'view/replace') throw new Error(`expected view/replace, got ${frame?.type ?? 'done'}`);
  return frame.view;
}

function patchOf(frame: ExecutorViewEvent | undefined): Partial<ExecutorSessionView> {
  if (frame?.type !== 'view/patch') throw new Error(`expected view/patch, got ${frame?.type ?? 'done'}`);
  return frame.patch;
}

it('emits one tail replace then strictly increasing live patches and skips late/duplicate seqs', async () => {
  const log = [
    event(1, 'session/created', { status: 'created' }),
    event(2, 'title/title', { text: '会话', source: 'auto' }),
    actionCall(3),
    event(4, 'clock/started', { schedule: { kind: 'every', everyMs: 60_000 }, nextAt: 60_000 }),
    event(5, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    event(6, 'clock/tick', { at: 120_000, scheduledAt: 120_000, cause: 'bar', coalescedCount: 1, barCount: 2 }),
  ];
  const api = createExecutorSessionApi({
    bridge: bridgeOf([listing()]),
    sessions: mutableSource(log, true),
    now: () => 0,
    live: true,
    pollMs: 1,
  });
  const iterator = api.eventStream(header.executorSessionId)[Symbol.asyncIterator]();
  const baseline = viewOf((await iterator.next()).value);
  expect(baseline.asOfSeq).toBe(6);
  expect(baseline.title).toBe('会话');
  expect(baseline.activity.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(baseline.history).toEqual({ firstSeq: 1, hasMore: false, totalEvents: 6, loadedEvents: 6 });

  log.push(event(7, 'title/title', { text: '实时标题', source: 'auto' }));
  log.push(event(8, 'clock/tick', { at: 180_000, scheduledAt: 180_000, cause: 'bar', coalescedCount: 2, barCount: 3 }));
  // 重复 seq 与迟到 seq 都由 api 的单调门丢弃，不能指望源过滤。
  log.push(event(8, 'clock/tick', { at: 180_000, scheduledAt: 180_000, cause: 'manual', coalescedCount: 9, barCount: 9 }));
  log.push(event(5, 'clock/tick', { at: 1, scheduledAt: 1, cause: 'manual', coalescedCount: 9, barCount: 9 }));
  log.push(actionCall(9));

  const frames = await take(iterator, 3);
  expect(frames.map((frame) => frame.seq)).toEqual([7, 8, 9]);
  expect(frames.map((frame) => frame.type)).toEqual(['view/patch', 'view/patch', 'view/patch']);

  const titlePatch = patchOf(frames[0]);
  expect(titlePatch).toMatchObject({ asOfSeq: 7, title: '实时标题' });
  expect(Object.keys(titlePatch).sort()).toEqual(['activity', 'asOfSeq', 'history', 'title']);
  expect(titlePatch.activity?.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(titlePatch.history).toEqual({ firstSeq: 1, hasMore: false, totalEvents: 7, loadedEvents: 7 });

  const tickPatch = patchOf(frames[1]);
  expect(tickPatch).toMatchObject({
    asOfSeq: 8,
    clock: { status: 'running', lastTickAt: 180_000, lastCause: 'bar', coalescedCount: 2, barCount: 3 },
  });
  expect(Object.keys(tickPatch).sort()).toEqual(['activity', 'asOfSeq', 'clock', 'history']);

  const actionPatch = patchOf(frames[2]);
  expect(actionPatch).toMatchObject({ asOfSeq: 9 });
  expect(Object.keys(actionPatch).sort()).toEqual(['actions', 'activity', 'approvals', 'asOfSeq', 'history', 'inbox']);
  expect(actionPatch.activity?.at(-1)).toMatchObject({ seq: 9, type: 'action/call' });
  expect(actionPatch.history).toEqual({ firstSeq: 1, hasMore: false, totalEvents: 9, loadedEvents: 9 });
});

it('rejects a malformed fromSeq and a missing session', async () => {
  const api = createExecutorSessionApi({ bridge: bridgeOf([]), sessions: mutableSource([]), now: () => 0 });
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
  const log = [event(1, 'session/created', { status: 'created' })];
  const api = createExecutorSessionApi({ bridge: bridgeOf([]), sessions: mutableSource(log), now: () => 0, live: true, pollMs: 1 });
  const iterator = api.eventStream(header.executorSessionId)[Symbol.asyncIterator]();
  expect((await iterator.next()).value?.type).toBe('view/replace');

  log.push(
    event(2, 'link/agent', { sessionId: 'agent-1' }),
    event(3, 'order/ack', { executorId: PERP, accountId: 'a-perp', mode: 'paper', clientOrderId: 'c1', status: 'ack', qty: 1, price: 2 }),
    event(4, 'fill/fill', { fillId: 'f1', orderId: 'c1', executorId: PERP, accountId: 'a-perp', mode: 'paper', qty: 1, price: 2, fee: 0, source: 'session' }),
    event(5, 'account/snapshot', { executorId: PERP, accountId: 'a-perp', mode: 'paper', venue: 'binance', currency: 'USDT', balances: {}, cash: 10, equity: 12 }),
    event(6, 'position/snapshot', { executorId: PERP, accountId: 'a-perp', mode: 'paper', instrument: 'BTCUSDT', qty: 1, avg: 2 }),
    event(7, 'reconcile/drift', { executorId: PERP, accountId: 'a-perp', mode: 'paper', diff: [{ field: 'venue', local: 'ok', external: 'x' }], requiresAgent: true }),
  );

  const frames = await take(iterator, 6);
  expect(frames.map((frame) => frame.seq)).toEqual([2, 3, 4, 5, 6, 7]);
  const patches = frames.map((frame) => patchOf(frame));
  expect(patches.map((patch) => patch.asOfSeq)).toEqual([2, 3, 4, 5, 6, 7]);
  expect(Object.keys(patches[0]!).sort()).toEqual(['activity', 'asOfSeq', 'history']);
  expect(Object.keys(patches[1]!).sort()).toEqual(['activity', 'asOfSeq', 'history', 'orders', 'portfolio']);
  expect(Object.keys(patches[2]!).sort()).toEqual(['activity', 'asOfSeq', 'fills', 'history', 'orders', 'portfolio', 'positions']);
  expect(Object.keys(patches[3]!).sort()).toEqual(['accounts', 'activity', 'asOfSeq', 'history', 'portfolio']);
  expect(Object.keys(patches[4]!).sort()).toEqual(['activity', 'asOfSeq', 'history', 'portfolio', 'positions']);
  expect(Object.keys(patches[5]!).sort()).toEqual(['activity', 'asOfSeq', 'history', 'reconcile']);

  expect(patches[0]!.activity?.at(-1)).toMatchObject({ seq: 2, type: 'link/agent' });
  expect(patches[1]!.orders?.[0]).toMatchObject({ clientOrderId: 'c1', status: 'ack', qty: '1', price: '2' });
  expect(patches[2]!.fills?.[0]).toMatchObject({ fillId: 'f1', orderId: 'c1' });
  expect(patches[3]!.accounts?.[0]).toMatchObject({ accountId: 'a-perp', equity: '12', currency: 'USDT' });
  expect(patches[4]!.positions?.[0]).toMatchObject({ accountId: 'a-perp', instrument: 'BTCUSDT', qty: '1' });
  expect(patches[5]!.reconcile?.[0]).toMatchObject({ status: 'drift', diff: [{ field: 'venue', local: 'ok', external: 'x' }] });
});

it('does not break the stream on risk, venue, or turn groups', async () => {
  const log = [event(1, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } })];
  const api = createExecutorSessionApi({ bridge: bridgeOf([]), sessions: mutableSource(log), now: () => 0, live: true, pollMs: 1 });
  const iterator = api.eventStream(header.executorSessionId)[Symbol.asyncIterator]();
  expect((await iterator.next()).value?.type).toBe('view/replace');

  log.push(
    event(2, 'risk/assess', { actionId: 'a1', verdict: 'allow', policy: 'human', deadline: 1 }),
    event(3, 'venue/call', { requestId: 'r1', executorId: PERP, accountId: 'a-perp', mode: 'paper' }),
    event(4, 'turn/end', { turn: 1, reason: 'heartbeat' }),
  );

  const frames = await take(iterator, 3);
  expect(frames.map((frame) => frame.type)).toEqual(['view/patch', 'view/patch', 'view/patch']);
  expect(frames.map((frame) => frame.seq)).toEqual([2, 3, 4]);
  expect(Object.keys(patchOf(frames[0])).sort()).toEqual(['activity', 'approvals', 'asOfSeq', 'history']);
  expect(Object.keys(patchOf(frames[1])).sort()).toEqual(['activity', 'asOfSeq', 'history']);
  expect(Object.keys(patchOf(frames[2])).sort()).toEqual(['activity', 'asOfSeq', 'history', 'turns']);
  expect(patchOf(frames[2]).turns).toMatchObject([{ turn: 1, status: 'closed', endSeq: 4 }]);
});
