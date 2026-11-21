import { expect, it } from 'vitest';
import type { ApprovalStamp } from 'dsh-invest-executor';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { call, dataOf, lastTurn, loopCompose, targetOf } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;
const EXEC1 = 'paper:binance:usdm';
const E1 = targetOf(EXEC1, 'a1');
const APPROVED: ApprovalStamp = { outcome: 'approved', decidedBy: 'u', decidedAt: 2, decisionSource: 'human', policy: 'human-approval', deadline: 1000 };
const REJECTED: ApprovalStamp = { ...APPROVED, outcome: 'rejected' };
const REQUEST = { policy: 'human-approval', deadline: 1000, summary: 'order.place BTCUSDT' } as const;

it('denies before any venue call and ends the turn denied', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors[EXEC1]!;
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, risk: async () => ({ verdict: 'deny', reason: 'limit' }), now: () => 1_000,
  });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(e1.calls).toEqual([]);
  expect(dataOf(appended, 'venue/call')).toEqual([]);
  expect(dataOf(appended, 'risk/assess')).toEqual([{ actionId: 'a', verdict: 'deny', reason: 'limit' }]);
  expect(dataOf(appended, 'action/result')).toEqual([
    { actionId: 'a', status: 'rejected', data: { code: 'authorize-denied', reason: 'limit' } },
  ]);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'denied' },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'denied' });
});

it('keeps pendingInteraction claimed until approval arrives, then dispatches once', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors[EXEC1]!;
  let release!: (stamp: ApprovalStamp) => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const approval = (_request: unknown, _entry: unknown, signal: AbortSignal) => new Promise<ApprovalStamp>((resolve) => {
    release = resolve;
    signal.addEventListener('abort', () => resolve({ ...REJECTED, outcome: 'timeout', decisionSource: 'timeout' }));
    markStarted();
  });

  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, risk: async () => ({ verdict: 'ask', request: REQUEST }), approval, now: () => 1_000,
  });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  const ticking = clock.emit({ cause: 'schedule' });
  await started;

  expect(compose.inbox().find((entry) => entry.actionId === 'a')?.status).toBe('claimed');
  expect(dataOf(appended, 'action/result')).toEqual([]);
  expect(dataOf(appended, 'risk/assess')).toEqual([{ actionId: 'a', verdict: 'ask', policy: 'human-approval', deadline: 1000 }]);
  expect(e1.calls).toEqual([]);
  expect(dataOf(appended, 'step/end')).toEqual([{ turn: 1, step: 1, status: 'ok' }]);

  release(APPROVED);
  await ticking;
  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(dataOf(appended, 'action/result')).toEqual([{ actionId: 'a', status: 'accepted', approval: APPROVED }]);
  expect(appended.some((event) => event.type.startsWith('approval/'))).toBe(false);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'completed' });
});

it('records a rejected approval and does not write the venue', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors[EXEC1]!;
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock,
    risk: async () => ({ verdict: 'ask', request: REQUEST }),
    approval: async () => REJECTED,
    now: () => 1_000,
  });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(e1.calls).toEqual([]);
  expect(dataOf(appended, 'action/result')).toEqual([{
    actionId: 'a', status: 'rejected', data: { code: 'authorize-denied', reason: 'approval-rejected' }, approval: REJECTED,
  }]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'denied' });
});

it('leaves an injected ask pending and retries the claimed item next turn', async () => {
  const { compose, appended, executors } = loopCompose();
  const e1 = executors[EXEC1]!;
  let decision: { outcome: 'ask'; request: typeof REQUEST } | { outcome: 'allow' } = { outcome: 'ask', request: REQUEST };
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, authorize: async () => decision, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));

  await clock.emit({ cause: 'schedule' });
  expect(e1.calls).toEqual([]);
  expect(compose.inbox().map((entry) => [entry.actionId, entry.status])).toEqual([['a', 'claimed']]);
  expect(dataOf(appended, 'action/result')).toEqual([]);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'pending' },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'pending' });

  decision = { outcome: 'allow' };
  await clock.emit({ cause: 'schedule' });
  expect(e1.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(dataOf(appended, 'action/result')).toEqual([{ actionId: 'a', status: 'accepted' }]);
  expect(lastTurn(appended)).toEqual({ turn: 2, reason: 'completed' });
});

it('fails closed when an ask has no approval gate', async () => {
  const { compose, appended, executors } = loopCompose();
  executors[EXEC1]!.respond = async () => ({ requestId: 'r', status: 'accepted' });
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, risk: async () => ({ verdict: 'ask', request: REQUEST }), now: () => 1_000,
  });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(executors[EXEC1]!.calls).toEqual([]);
  expect(dataOf(appended, 'action/result')).toEqual([{
    actionId: 'a',
    status: 'rejected',
    data: { code: 'authorize-denied', reason: 'approval-timeout' },
    approval: { outcome: 'timeout', decidedBy: 'policy', decidedAt: 1_000, decisionSource: 'timeout', policy: 'human-approval', deadline: 1000 },
  }]);
});

it('contains an executor failure and closes the step and turn', async () => {
  const { compose, appended, executors } = loopCompose();
  executors[EXEC1]!.respond = async () => { throw Object.assign(new Error('venue down'), { retryable: true }); };
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await expect(clock.emit({ cause: 'schedule' })).resolves.toBeUndefined();

  expect(dataOf(appended, 'venue/error')).toEqual([
    { requestId: 'req-paper:binance:usdm-a', code: 'executor-error', retryable: true },
  ]);
  expect(dataOf(appended, 'error/error')).toEqual([{ code: 'executor-error', retryable: true }]);
  expect(dataOf(appended, 'action/result')).toEqual([
    { actionId: 'a', status: 'rejected', data: { message: 'venue down' } },
  ]);
  expect(dataOf(appended, 'step/end')).toEqual([
    { turn: 1, step: 1, status: 'ok' },
    { turn: 1, step: 2, status: 'error' },
  ]);
  expect(lastTurn(appended)).toEqual({ turn: 1, reason: 'error' });
});

it('does not write risk/assess without a gate', async () => {
  const { compose, appended, executors } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);
  await compose.submit(call('order.place', E1, { actionId: 'a', admission: 'immediate' }));
  await clock.emit({ cause: 'schedule' });

  expect(dataOf(appended, 'risk/assess')).toEqual([]);
  expect(executors[EXEC1]!.calls.map((entry) => entry.actionId)).toEqual(['a']);
});
