import { expect, test } from 'vitest';
import {
  assertActionCall,
  assertActionResult,
  assertFillEvent,
  assertOrderEvent,
  assertReconcileResolved,
} from '../src/payloads.ts';

const call = (target: unknown) => ({
  actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target, args: {},
});

test('rejects an action without a target and unknown target kinds', () => {
  expect(() => assertActionCall({
    actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', args: {},
  })).toThrow('target');
  expect(() => assertActionCall(call({ kind: 'host' }))).toThrow('target');
  expect(() => assertActionCall(call({ kind: 'executor', executorId: 'e' }))).toThrow('target');
});

test('accepts compose and executor targets', () => {
  expect(() => assertActionCall(call({ kind: 'compose' }))).not.toThrow();
  expect(() => assertActionCall(call({ kind: 'executor', executorId: 'e', accountId: 'a' }))).not.toThrow();
});

test('rejects unknown action fields and non-lossless args', () => {
  expect(() => assertActionCall({ ...call({ kind: 'compose' }), note: 'x' })).toThrow('invalid-event');
  expect(() => assertActionCall({ ...call({ kind: 'compose' }), args: { qty: Number.NaN } })).toThrow(
    'invalid-event',
  );
});

test('accepts approval only as a result field with its full shape', () => {
  expect(() => assertActionResult({
    actionId: 'a',
    status: 'accepted',
    approval: {
      outcome: 'approved', decidedBy: 'u', decisionSource: 'human',
      policy: 'human-approval', deadline: 1,
    },
  })).not.toThrow();

  expect(() => assertActionResult({ actionId: 'a', status: 'done' })).toThrow('result');
  expect(() => assertActionResult({ actionId: 'a', status: 'accepted', approval: { outcome: 'approved' } })).toThrow(
    'approval',
  );
});

test('keeps order/unknown representable and requires identity fields', () => {
  const order = {
    executorId: 'e', accountId: 'a', mode: 'paper', clientOrderId: 'c', status: 'unknown',
  };
  expect(() => assertOrderEvent(order)).not.toThrow();
  expect(() => assertOrderEvent({ ...order, mode: undefined })).toThrow('mode');
  expect(() => assertOrderEvent({ ...order, status: 'done' })).toThrow('status');
  expect(() => assertOrderEvent({ ...order, status: 'reconciled' })).not.toThrow();

  const detailed = {
    ...order, status: 'partial', instrument: 'BTCUSDT', side: 'buy', orderType: 'limit',
    reduceOnly: true, leverage: 3, filledQty: 0.01, qty: 1, price: 2,
  };
  expect(() => assertOrderEvent(detailed)).not.toThrow();
  expect(() => assertOrderEvent({ ...detailed, side: 'long' })).toThrow('order');
  expect(() => assertOrderEvent({ ...detailed, orderType: 'stop' })).toThrow('order');
  expect(() => assertOrderEvent({ ...detailed, leverage: 0 })).toThrow('leverage');
  expect(() => assertOrderEvent({ ...detailed, filledQty: -1 })).toThrow('filledQty');
});

test('requires fills to be keyed and reconciled events to carry a diff', () => {
  const fill = {
    fillId: 'f', orderId: 'o', executorId: 'e', accountId: 'a', mode: 'paper',
    qty: 1, price: 2, fee: 0, source: 'session',
  };
  expect(() => assertFillEvent(fill)).not.toThrow();
  expect(() => assertFillEvent({ ...fill, source: 'manual' })).toThrow('fill');
  expect(() => assertFillEvent({ ...fill, fillId: '' })).toThrow('fill');

  expect(() => assertReconcileResolved({ taskId: 't1', diff: [], resolvedBy: 'reconcile' })).not.toThrow();
  expect(() => assertReconcileResolved({ diff: [], resolvedBy: 'x' })).toThrow('taskId');
  expect(() => assertReconcileResolved({ taskId: 't1', resolvedBy: 'x' })).toThrow('reconcile');
});
