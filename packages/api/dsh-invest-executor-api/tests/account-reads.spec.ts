import { expect, it } from 'vitest';
import { sessionOrders, sessionFills, sessionLedger, type ExecutorSessionView } from '../src/index.ts';

const accountId = 'paper';
const executorId = 'executor';
const sample = { accountId, executorId, clientOrderId: 'example', mode: 'paper', time: 123 };
function snapshot(count: number) {
  return {
    asOfSeq: count,
    accounts: [{ ...sample, currency: 'USD', reads: { ledger: true } }],
    orders: [{ ...sample, qty: '2', filledQty: '2', status: 'filled' }, { ...sample, clientOrderId: 'open', status: 'ack' }],
    fills: Array.from({ length: count }, (_, index) => ({ ...sample, seq: index + 1, fillId: String(index),
      qty: '1', price: String(10 + 2 * index), fee: '0.01' })),
  } as unknown as ExecutorSessionView;
}

it('fences paged fills at the first page and recomputes the weighted average only with full coverage', () => {
  const query = { accountId, limit: 1 };
  const page = sessionFills(snapshot(2), query);
  expect(page.items[0]).toMatchObject({ fillId: '0', feeCurrency: 'USD' });
  const next = sessionFills(snapshot(3), { ...query, cursor: page.nextCursor });
  expect(next.items.map(fill => fill.fillId)).toEqual(['1']);
  expect(next.complete).toBe(true);
  expect(sessionOrders(snapshot(2), query).items[0]).toMatchObject({ avgPrice: '11' });
  expect(sessionOrders(snapshot(1), query).items[0]).not.toHaveProperty('avgPrice');
  expect(sessionOrders(snapshot(2), { accountId, openOnly: true }).items.map(order => order.clientOrderId)).toEqual(['open']);
  expect(() => sessionOrders(snapshot(3), { ...query, cursor: page.nextCursor })).toThrow('book changed');
  expect(() => sessionFills(snapshot(2), { accountId: 'unknown' })).toThrow('unknown account');
});

it('distinguishes unavailable account ledgers from invalid filters', () => {
  const view = snapshot(1);
  const accounts = view.accounts.map(account => ({ ...account, reads: undefined }));
  expect(() => sessionLedger({ ...view, accounts }, { accountId }, []))
    .toThrow(expect.objectContaining({ code: 'ledger-unsupported' }));
});

it('paginates same-millisecond ledger rows by stable identity and omits retransmissions', () => {
  const entries = ['pnl', 'fee'].map(key => ({ ledgerEntryId: key, type: key, amount: '-1', currency: 'USD', time: 123 }));
  const events = [1, 2].map(seq => ({ type: 'plugin:executor-state', seq, data: { accountId, executorId, ledger: entries } }));
  const query = { accountId, limit: 1, from: 123, to: 123 };
  const page = sessionLedger(snapshot(2), query, events);
  expect(page.items[0]?.ledgerEntryId).toBe('pnl');
  const next = sessionLedger(snapshot(2), { ...query, cursor: page.nextCursor }, events);
  expect(next.items[0]?.ledgerEntryId).toBe('fee');
  expect(next.complete).toBe(true);
});

it('matches Paper fill order ids and includes adopted orders during reconciliation', () => {
  const view = snapshot(2);
  expect(sessionOrders(view, { accountId, orderId: 'example' }).items).toHaveLength(1);
  const adopted = { ...view, orders: view.orders.map(order => ({ ...order, status: 'adopted' })) };
  expect(sessionOrders(adopted, { accountId, openOnly: true }).items).toHaveLength(2);
});
