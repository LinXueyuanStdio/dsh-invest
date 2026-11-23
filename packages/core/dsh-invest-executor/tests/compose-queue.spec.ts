import { expect, it } from 'vitest';
import { actionCallOf, createComposeExecutor, type OwnAction } from '../src/compose.ts';
import type { ApprovalStamp, PendingExecutorEvent } from '../src/contract.ts';
import { account, call, fakeExecutor, ownDesc } from './helpers/fixtures.ts';

const EXEC = 'paper:binance:usdm';
const E1 = { kind: 'executor', executorId: EXEC, accountId: 'a1' } as const;
const APPROVAL: ApprovalStamp = { outcome: 'approved', decidedBy: 'u', decidedAt: 2, decisionSource: 'human', policy: 'human-approval', deadline: 1000 };

function build(execute: OwnAction['execute'] = async () => ({ status: 'accepted', data: { paused: true } })) {
  const appended: PendingExecutorEvent[] = [];
  const executor = fakeExecutor(EXEC, account('a1'));
  const compose = createComposeExecutor({
    ownActions: [{ descriptor: ownDesc('compose.pause'), execute }],
    executors: [executor],
    append: async (event) => { appended.push(event); },
    now: () => 100,
  });
  return { compose, appended, executor };
}

it('queues an executor call in the executor inbox without executing or touching the compose inbox', async () => {
  const { compose, executor, appended } = build();
  await expect(compose.submit(call('order.place', E1, { actionId: 'a' }))).resolves.toEqual({ actionId: 'a', status: 'queued' });
  expect(executor.calls).toEqual([]);
  expect(executor.inbox().map((entry) => entry.actionId)).toEqual(['a']);
  expect(compose.inbox().map((entry) => [entry.actionId, entry.owner])).toEqual([['a', 'executor']]);
  expect(compose.claim('next-step')).toEqual([]);
  expect(appended.map((event) => event.type)).toEqual(['action/call']);
  expect(appended[0]?.data).toMatchObject({ actionId: 'a', name: 'order.place', admission: 'next-step', target: E1 });
  expect(actionCallOf(compose.inbox()[0]!)).toMatchObject({ actionId: 'a', name: 'order.place', target: E1 });
});

it('queues a compose call in the compose inbox and claims only that one', async () => {
  const { compose, executor } = build();
  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  await compose.submit(call('compose.pause', { kind: 'compose' }, { actionId: 'p' }));
  expect(compose.claim('next-step').map((entry) => [entry.actionId, entry.owner])).toEqual([['p', 'compose']]);
  expect(compose.inbox().map((entry) => [entry.actionId, entry.status])).toEqual([['p', 'claimed'], ['a', 'pending']]);
  expect(executor.calls).toEqual([]);
});

it('rejects a missing target, a foreign executor, an unknown action, a bad admission, and a duplicate id', async () => {
  const { compose, appended, executor } = build();
  await expect(compose.submit({ ...call('order.place', E1), target: undefined as never })).rejects.toMatchObject({ code: 'missing-target' });
  await expect(compose.submit(call('order.place', { kind: 'executor', executorId: 'missing', accountId: 'a1' }))).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(compose.submit(call('order.place', { kind: 'executor', executorId: EXEC, accountId: 'a2' }))).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(compose.submit(call('order.unknown', E1))).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.submit(call('compose.unknown', { kind: 'compose' }))).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.submit({ ...call('order.place', E1, { actionId: 'a' }), admission: 'later' as never })).rejects.toMatchObject({ code: 'bad-admission' });
  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  await expect(compose.submit(call('order.place', E1, { actionId: 'a' }))).rejects.toMatchObject({ code: 'duplicate' });
  expect(appended.filter((event) => event.type === 'action/rejected')).toHaveLength(5);
  expect(appended.filter((event) => event.type === 'action/call')).toHaveLength(1);
  expect(executor.inbox()).toHaveLength(1);
});

it('claims inject items at the next-step boundary on both owners', async () => {
  const { compose, executor } = build();
  await compose.submit(call('compose.pause', { kind: 'compose' }, { actionId: 'c', admission: 'inject' }));
  await compose.submit(call('order.place', E1, { actionId: 'e', admission: 'inject' }));
  expect(compose.inbox().map((entry) => [entry.actionId, entry.status])).toEqual([['c', 'pending'], ['e', 'pending']]);
  expect(compose.claim('next-step').map((entry) => entry.actionId)).toEqual(['c']);
  expect(executor.claim('next-step').map((entry) => entry.actionId)).toEqual(['e']);
});

it('keeps next-turn items out of next-step and defers the executor one to its own claim', async () => {
  const { compose, executor } = build();
  await compose.submit(call('compose.pause', { kind: 'compose' }, { actionId: 'c', admission: 'next-turn' }));
  await compose.submit(call('order.place', E1, { actionId: 't', admission: 'next-turn' }));
  expect(compose.claim('next-step')).toEqual([]);
  expect(compose.claim('next-turn').map((entry) => entry.actionId)).toEqual(['c']);
  expect(executor.claim('next-step')).toEqual([]);
  expect(executor.claim('next-turn').map((entry) => entry.actionId)).toEqual(['t']);
});

it('runs a claimed compose action once and refuses a settled item', async () => {
  const { compose, appended } = build();
  const pause = call('compose.pause', { kind: 'compose' }, { actionId: 'p' });
  await compose.submit(pause);
  compose.claim('next-step');
  await expect(compose.runOwn(pause)).resolves.toEqual({ status: 'accepted', data: { paused: true } });
  expect(appended.filter((event) => event.type === 'action/result')).toHaveLength(1);
  expect(appended.at(-1)?.data).toMatchObject({ actionId: 'p', status: 'accepted', data: { paused: true } });
  await expect(compose.runOwn(pause)).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.runOwn(call('order.place', E1))).rejects.toMatchObject({ code: 'foreign-target' });
});

it('records one result per actionId, including an item an executor already settled', async () => {
  const { compose, appended, executor } = build();
  await compose.submit(call('order.place', E1, { actionId: 'a' }));
  await executor.pumpOne();
  expect(executor.inbox()).toEqual([]);
  await compose.recordResult('a', { requestId: 'r1', status: 'filled', data: { filledQty: 1 } }, APPROVAL);
  expect(appended.at(-1)?.data).toMatchObject({ actionId: 'a', status: 'accepted', data: { filledQty: 1 }, approval: APPROVAL });
  await expect(compose.recordResult('a', { requestId: 'r2', status: 'accepted' })).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.recordResult('missing', { requestId: 'r', status: 'accepted' })).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(compose.recordResult('a', { requestId: 'r3', status: 'queued' })).rejects.toMatchObject({ code: 'bad-admission' });
});

it('restores a pending compose item and still accepts the result of a restored executor item', async () => {
  const appended: PendingExecutorEvent[] = [];
  const projectedExecutorItem = { actionId: 'x', name: 'order.place', target: E1, actor: 'human' as const, admission: 'next-step' as const, args: {}, status: 'pending' as const, seq: 1, time: 1 };
  const restoredExecutor = fakeExecutor(EXEC, account('a1'), { restore: [projectedExecutorItem] });
  const compose = createComposeExecutor({
    ownActions: [{ descriptor: ownDesc('compose.pause'), execute: async () => ({ status: 'accepted' }) }],
    executors: [restoredExecutor],
    append: async (event) => { appended.push(event); },
    restore: [projectedExecutorItem],
    now: () => 100,
  });
  expect(compose.inbox().map((entry) => entry.actionId)).toEqual(['x']);
  await restoredExecutor.pumpOne();
  await compose.recordResult('x', { requestId: 'r', status: 'accepted' });
  expect(appended.at(-1)?.data).toEqual({ actionId: 'x', status: 'accepted' });
});

it('appends through the single seam and closes every executor once', async () => {
  const { compose, appended, executor } = build();
  await compose.append({ type: 'turn/start', data: { turn: 1 } });
  expect(appended.at(-1)?.type).toBe('turn/start');

  await Promise.all([compose.close(), compose.close()]);
  expect(executor.closed).toBe(1);
  expect(() => compose.claim('next-step')).toThrow('closed');
  await expect(compose.submit(call('order.place', E1))).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.runOwn(call('compose.pause', { kind: 'compose' }))).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.recordResult('a', { requestId: 'r', status: 'accepted' })).rejects.toMatchObject({ code: 'closed' });
  await expect(compose.append({ type: 'title/title', data: {} })).rejects.toMatchObject({ code: 'closed' });
  expect(compose.actions().length).toBe(3);
  expect(compose.inbox()).toEqual([]);
});
