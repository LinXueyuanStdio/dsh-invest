import { expect, it } from 'vitest';
import { ComposeError, executorActionKey } from '../src/contract.ts';
import type { ExecutorReceipt, InboxItem } from '../src/contract.ts';

it('keys a variant by owner, name, and target', () => {
  expect(executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } }))
    .toBe('executor:order.place:paper:binance:usdm:a1');
  expect(executorActionKey({ owner: 'compose', name: 'compose.pause', target: { kind: 'compose' } }))
    .toBe('compose:compose.pause:');
});

it('keeps two executor variants distinct', () => {
  const perp = executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } });
  const spot = executorActionKey({ owner: 'executor', name: 'order.place', target: { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'a2' } });
  expect(perp).not.toBe(spot);
});

it('carries a stable compose error code', () => {
  expect(new ComposeError('foreign-target', 'x')).toMatchObject({ code: 'foreign-target', name: 'ComposeError' });
});

it('admits queued and pending receipts while keeping the inbox owner explicit', () => {
  const queued: ExecutorReceipt = { requestId: 'r1', actionId: 'a', status: 'queued' };
  const pending: ExecutorReceipt = { requestId: 'r2', actionId: 'a', status: 'pending' };
  const owner: Pick<InboxItem, 'owner'> = { owner: 'executor' };
  expect([queued.status, pending.status, owner.owner]).toEqual(['queued', 'pending', 'executor']);
});
