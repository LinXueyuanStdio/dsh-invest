import { expect, it } from 'vitest';
import { projectInbox } from '../src/inbox.ts';
import { ProjectionError } from '../src/projection.ts';
import { actionCall, ev } from './helpers/events.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;
const E2 = { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a2' } as const;

it('groups inbox by target and never invents a claim event', () => {
  const state = projectInbox([
    actionCall(1, 'a', E1),
    actionCall(2, 'b', E2),
    ev(3, 'action/result', { actionId: 'a', status: 'accepted' }),
  ]);
  expect(state.byExecutor['paper:binance:usdm']?.map((item) => item.actionId)).toEqual(['a']);
  expect(state.byExecutor['live:longbridge:stock']?.map((item) => item.actionId)).toEqual(['b']);
  expect(state.items.find((item) => item.actionId === 'a')).toMatchObject({ status: 'settled', result: 'accepted', args: { qty: 1 } });
  expect(state.items.find((item) => item.actionId === 'b')).toMatchObject({ status: 'pending' });
});

it('keeps compose actions out of executor buckets', () => {
  const state = projectInbox([actionCall(1, 'pause', { kind: 'compose' }, { name: 'compose.pause' })]);
  expect(state.compose.map((item) => item.actionId)).toEqual(['pause']);
  expect(state.byExecutor).toEqual({});
});

it('keeps a rejected unknown action instead of dropping it', () => {
  const state = projectInbox([ev(1, 'action/rejected', { actionId: 'x', name: 'order.place', target: E1, actor: 'agent', admission: 'next-step', args: {}, code: 'unknown-action' })]);
  expect(state.items[0]).toMatchObject({ actionId: 'x', status: 'settled', result: 'rejected', seq: 1 });
});

it('ignores a duplicate call and a result for an unknown action', () => {
  const state = projectInbox([actionCall(1, 'a', E1), actionCall(2, 'a', E1), ev(3, 'action/result', { actionId: 'missing', status: 'accepted' })]);
  expect(state.items).toHaveLength(1);
  expect(state.items[0]?.seq).toBe(1);
});

it('rejects an action call without a target', () => {
  expect(() => projectInbox([ev(1, 'action/call', { actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', args: {} })]))
    .toThrow(ProjectionError);
});
