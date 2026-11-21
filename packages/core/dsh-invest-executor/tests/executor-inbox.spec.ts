import { expect, it } from 'vitest';
import type { PendingExecutorEvent } from '../src/contract.ts';
import { nextInboxItem, ownerOf, restoreInboxItems } from '../src/executor-inbox.ts';
import { account, call, fakeExecutor, item, projected } from './helpers/fixtures.ts';

const EXEC = 'paper:binance:usdm';
const E1 = { kind: 'executor', executorId: EXEC, accountId: 'a1' } as const;
const E2 = { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'a2' } as const;

it('keeps an executor-owned inbox and queues a submit without executing', async () => {
  const executor = fakeExecutor(EXEC, account('a1'));
  await expect(executor.submit(call('order.place', E1, { actionId: 'a' }))).resolves.toMatchObject({ actionId: 'a', status: 'queued' });
  expect(executor.inbox().map((entry) => [entry.actionId, entry.owner, entry.status])).toEqual([['a', 'executor', 'pending']]);
  expect(executor.calls).toEqual([]);
  expect(executor.claim('next-step').map((entry) => entry.status)).toEqual(['claimed']);
  expect(executor.claim('next-step')).toEqual([]);
  expect(executor.inbox()[0]?.status).toBe('claimed');
});

it('pumps one claimed item through the worker and settles it', async () => {
  const executor = fakeExecutor(EXEC, account('a1'));
  await executor.submit(call('order.place', E1, { actionId: 'a' }));
  expect(await executor.pumpOne()).toMatchObject({ actionId: 'a', status: 'accepted' });
  expect(executor.calls.map((entry) => entry.actionId)).toEqual(['a']);
  expect(executor.inbox()).toEqual([]);
  expect(await executor.pumpOne()).toBeUndefined();
});

it('rejects a foreign target, an undeclared action, a bad admission, and a duplicate id', async () => {
  const executor = fakeExecutor(EXEC, account('a1'));
  await expect(executor.submit(call('order.place', E2))).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(executor.submit(call('order.unknown', E1))).rejects.toMatchObject({ code: 'unknown-action' });
  await expect(executor.submit(call('order.place', E1, { admission: 'later' as never }))).rejects.toMatchObject({ code: 'bad-admission' });
  await executor.submit(call('order.place', E1, { actionId: 'a' }));
  await expect(executor.submit(call('order.place', E1, { actionId: 'a' }))).rejects.toMatchObject({ code: 'duplicate' });
});

it('never pumps a pending next-turn item until a turn-start claim', async () => {
  const executor = fakeExecutor(EXEC, account('a1'));
  await executor.submit(call('order.place', E1, { actionId: 't', admission: 'next-turn' }));
  expect(await executor.pumpOne()).toBeUndefined();
  expect(executor.calls).toEqual([]);
  expect(executor.claim('next-step')).toEqual([]);
  expect(executor.claim('next-turn').map((entry) => entry.actionId)).toEqual(['t']);
  expect(await executor.pumpOne()).toMatchObject({ actionId: 't', status: 'accepted' });
});

it('stops before executing when authorize denies or asks', async () => {
  const executor = fakeExecutor(EXEC, account('a1'));
  await executor.submit(call('order.place', E1, { actionId: 'a' }));
  const denied = await executor.pumpOne(() => ({ outcome: 'deny', reason: 'limit' }));
  expect(denied).toMatchObject({ actionId: 'a', status: 'rejected', data: { code: 'authorize-denied', reason: 'limit' } });
  expect(executor.calls).toEqual([]);
  expect(executor.inbox()).toEqual([]);

  await executor.submit(call('order.place', E1, { actionId: 'b' }));
  const asked = await executor.pumpOne(() => ({ outcome: 'ask', request: { policy: 'human-approval', deadline: 1_000, summary: 'order.place BTCUSDT' } }));
  expect(asked).toMatchObject({ actionId: 'b', status: 'pending', data: { code: 'awaiting-approval' } });
  expect(executor.calls).toEqual([]);
  expect(executor.inbox().map((entry) => [entry.actionId, entry.status])).toEqual([['b', 'claimed']]);
  expect(await executor.pumpOne(() => ({ outcome: 'allow' }))).toMatchObject({ actionId: 'b', status: 'accepted' });
});

it('writes venue events around an allowed call and keeps a fault in the receipt', async () => {
  const appended: PendingExecutorEvent[] = [];
  const ok = fakeExecutor(EXEC, account('a1'), { append: async (event) => { appended.push(event); } });
  await ok.submit(call('order.place', E1, { actionId: 'a' }));
  await ok.pumpOne(() => ({ outcome: 'allow' }));
  expect(appended.map((event) => event.type)).toEqual(['venue/call', 'venue/result']);
  expect(appended[0]?.data).toMatchObject({ requestId: 'req-paper:binance:usdm-a', executorId: EXEC, accountId: 'a1', mode: 'paper', actionId: 'a' });
  expect(appended[1]?.data).toMatchObject({ requestId: 'req-paper:binance:usdm-a', status: 'accepted', latencyMs: 0 });

  const failing = fakeExecutor(EXEC, account('a1'), { fail: Object.assign(new Error('venue down'), { retryable: true }) });
  await failing.submit(call('order.place', E1, { actionId: 'f' }));
  const receipt = await failing.pumpOne(() => ({ outcome: 'allow' }));
  expect(receipt).toMatchObject({ status: 'rejected', data: { message: 'venue down' }, failure: { code: 'executor-error', retryable: true, message: 'venue down' } });
  expect(await failing.pumpOne()).toBeUndefined();
});

it('rebuilds each inbox from projected pending items by target', () => {
  const projectedItems = [
    projected('a', E1, { seq: 2 }),
    projected('settled', E1, { seq: 3, status: 'settled', result: 'accepted' }),
    projected('b', E2, { seq: 1 }),
    projected('p', { kind: 'compose' }, { name: 'compose.pause', seq: 4 }),
  ];
  expect(ownerOf(E1)).toBe('executor');
  expect(ownerOf({ kind: 'compose' })).toBe('compose');
  expect(restoreInboxItems(projectedItems, E1).map((entry) => [entry.actionId, entry.owner, entry.seq])).toEqual([['a', 'executor', 1]]);
  expect(restoreInboxItems(projectedItems, { kind: 'compose' }).map((entry) => entry.actionId)).toEqual(['p']);
  expect(fakeExecutor(EXEC, account('a1'), { restore: projectedItems }).inbox().map((entry) => entry.actionId)).toEqual(['a']);
});

it('prefers claimed items, then immediate, then next-step and inject', () => {
  const step = item('s', E1, { admission: 'next-step', seq: 1 });
  const immediate = item('i', E1, { admission: 'immediate', seq: 2 });
  const claimed = item('c', E1, { admission: 'next-step', seq: 3, status: 'claimed' });
  const nextTurn = item('t', E1, { admission: 'next-turn', seq: 0 });
  const inject = item('j', E1, { admission: 'inject', seq: 4 });
  expect(nextInboxItem([step, immediate, claimed, nextTurn])?.actionId).toBe('c');
  expect(nextInboxItem([step, immediate, nextTurn])?.actionId).toBe('i');
  expect(nextInboxItem([step, inject, nextTurn])?.actionId).toBe('s');
  expect(nextInboxItem([inject, nextTurn])?.actionId).toBe('j');
  expect(nextInboxItem([nextTurn])).toBeUndefined();
});
