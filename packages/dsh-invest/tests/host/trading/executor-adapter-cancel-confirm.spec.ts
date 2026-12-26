import { expect, test } from 'vitest';
import type { ActionCall, ExecutorAccount, PendingExecutorEvent } from 'dsh-invest-executor';
import { adaptTradingExecutor } from '../../../src/host/trading/executor-adapter.ts';
import type { OrderStatusView, TradingAccount } from '../../../src/shared/trading/index.ts';
import type { TradingExecutor } from '../../../src/host/trading/executors.ts';

const account: TradingAccount = {
  id: 'acc-1', label: 'Alpaca Live', executorId: 'live:alpaca:us', mode: 'live',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
};
const executorAccount: ExecutorAccount = {
  accountId: 'acc-1', mode: 'live', venue: 'alpaca', accountRef: 'vault:alpaca-live',
};
const TARGET = { kind: 'executor' as const, executorId: 'live:alpaca:us', accountId: 'acc-1' } as const;
const ORDER = {
  clientOrderId: 'c1', instrument: { venue: 'alpaca', ticker: 'AAPL' },
  side: 'buy' as const, qty: 2, price: 100, filledQty: 0,
};

function adapt(trading: TradingExecutor, events: PendingExecutorEvent[]) {
  return adaptTradingExecutor({
    executorId: 'live:alpaca:us', executorSessionId: 'es_live', pluginId: 'alpaca', kind: 'spot',
    mode: 'live', account: executorAccount, tradingAccount: account, trading,
    append: async (event) => { events.push(event); },
    now: () => 1,
  });
}

function call(name: string, args: unknown): ActionCall {
  return { actionId: 'act-1', name, actor: 'human', admission: 'next-step', target: TARGET, args };
}

/** 先 recover 一次把单的形状记进适配器（resting 的 orderStatus 就要它），再清空事件。 */
async function seeded(executor: ReturnType<typeof adapt>, events: PendingExecutorEvent[]) {
  await executor.recover?.({ orders: [ORDER] });
  events.length = 0;
}

test('撤单受理但回查仍是 open：不写 order/canceled，等同步收口', async () => {
  const events: PendingExecutorEvent[] = [];
  let cancels = 0;
  let statusCalls = 0;
  const executor = adapt({
    id: 'live:alpaca:us', modes: ['live'],
    place: async () => ({ orderId: 'v1' }),
    orderStatus: async () => {
      statusCalls += 1;
      return { status: 'open', filledQty: 0, filledNotional: 0 };
    },
    cancel: async () => { cancels += 1; return true; },
  } as unknown as TradingExecutor, events);
  await seeded(executor, events);
  await executor.submit(call('order.cancel', { clientOrderId: 'c1' }));
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'accepted', data: { cancelled: true } });
  expect(cancels).toBe(1);
  expect(statusCalls).toBeGreaterThan(1);
  expect(events.map((event) => event.type)).not.toContain('order/canceled');
});

test('撤单受理后回查为 canceled 才写终态', async () => {
  const events: PendingExecutorEvent[] = [];
  let cancelled = false;
  const executor = adapt({
    id: 'live:alpaca:us', modes: ['live'],
    place: async () => ({ orderId: 'v1' }),
    orderStatus: async (): Promise<OrderStatusView> => (cancelled
      ? { status: 'canceled', filledQty: 0, filledNotional: 0 }
      : { status: 'open', filledQty: 0, filledNotional: 0 }),
    cancel: async () => { cancelled = true; return true; },
  } as unknown as TradingExecutor, events);
  await seeded(executor, events);
  await executor.submit(call('order.cancel', { clientOrderId: 'c1' }));
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'accepted' });
  expect(events.map((event) => event.type)).toContain('order/canceled');
});

test('撤单受理后回查发现已成交：补记成交并写 filled，不写 canceled', async () => {
  const events: PendingExecutorEvent[] = [];
  let filled = false;
  const executor = adapt({
    id: 'live:alpaca:us', modes: ['live'],
    place: async () => ({ orderId: 'v1' }),
    orderStatus: async (): Promise<OrderStatusView> => (filled
      ? { status: 'filled', filledQty: 2, filledNotional: 200 }
      : { status: 'open', filledQty: 0, filledNotional: 0 }),
    cancel: async () => { filled = true; return true; },
  } as unknown as TradingExecutor, events);
  await seeded(executor, events);
  await executor.submit(call('order.cancel', { clientOrderId: 'c1' }));
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'accepted' });
  const fill = events.find((event) => event.type === 'fill/fill');
  expect(fill?.data).toMatchObject({ qty: 2, price: 100 });
  expect(events.map((event) => event.type)).toContain('order/filled');
  expect(events.map((event) => event.type)).not.toContain('order/canceled');
});

test('没有回查能力时仅受理，不能制造已撤终态', async () => {
  const events: PendingExecutorEvent[] = [];
  const executor = adapt({
    id: 'live:alpaca:us', modes: ['live'],
    place: async () => ({ orderId: 'v1' }),
    cancel: async () => true,
  } as unknown as TradingExecutor, events);
  await executor.submit(call('order.cancel', { clientOrderId: 'c1' }));
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'accepted' });
  expect(events.map((event) => event.type)).not.toContain('order/canceled');
});

test.each(['timeout', 'unknown', 'stale'])('撤单后 %s 不制造终态，并保留恢复出的单号', async (failure) => {
  const events: PendingExecutorEvent[] = [];
  let requested: string | undefined;
  const executor = adapt({
    id: account.executorId, modes: ['live'], place: async () => { throw new Error('must not resend'); }, cancel: async (_account, _clientId, venueId) => {
      requested = venueId;
      return true;
    },
    orderStatus: async () => {
      if (failure === 'timeout') throw new Error('timeout');
      return { status: failure === 'unknown' ? 'unknown' : 'canceled', filledQty: 0, filledNotional: 0 };
    },
  }, events);
  await executor.recover?.({ orders: [{ ...ORDER, venueOrderId: 'v1', filledQty: 1, filledNotional: 99 }] });
  await executor.submit(call('order.cancel', { clientOrderId: 'c1' }));
  await executor.pumpOne();
  expect(requested).toBe('v1');
  expect(events.map((event) => event.type)).not.toContain('order/canceled');
});

test('撤单和补成交竞争时只入账净增量，重复查询不会再写一次', async () => {
  const events: PendingExecutorEvent[] = [];
  let canceled = false;
  const executor = adapt({
    id: account.executorId, modes: ['live'], place: async () => { throw new Error('must not resend'); },
    cancel: async () => { canceled = true; return true; },
    orderStatus: async () => canceled
      ? { status: 'canceled', filledQty: 2, filledNotional: 197, feeNotional: 0.75 }
      : { status: 'partial', filledQty: 1, filledNotional: 99, feeNotional: 0.25 },
  }, events);
  await executor.recover?.({ orders: [{ ...ORDER, qty: 3, filledQty: 1, filledNotional: 99, feeNotional: 0.25 }] });
  await executor.submit(call('order.cancel', { clientOrderId: 'c1' }));
  await executor.pumpOne();
  await executor.syncOrders?.({ orders: [{ ...ORDER, qty: 3, filledQty: 1, filledNotional: 99, feeNotional: 0.25 }] });
  expect(events.filter((event) => event.type === 'fill/fill')).toMatchObject([{ data: { qty: 1, price: 98, fee: 0.5 } }]);
});

test('停止实盘会话不撤掉其他会话与手工挂单', async () => {
  const events: PendingExecutorEvent[] = [];
  const canceled: string[] = [];
  const executor = adapt({
    id: account.executorId, modes: ['live'], place: async () => { throw new Error('must not resend'); },
    openOrders: async () => [ORDER, { ...ORDER, clientOrderId: 'elsewhere' }],
    cancel: async (_, id) => { canceled.push(id); return true; },
    orderStatus: async () => ({ status: 'open', filledQty: 0, filledNotional: 0 }),
  }, events);
  await seeded(executor, events);
  await executor.drain?.();
  expect(canceled).toEqual(['c1']);
});

test.each([
  ['timeout', undefined],
  ['echo', { ...ORDER, venueOrderId: 'v1' }],
  ['wrong-owner', { ...ORDER, resting: true, accountId: 'other', venueOrderId: 'v1' }],
  ['missing-cost', { ...ORDER, resting: true, filledQty: 1, venueOrderId: 'v1' }],
  ['overfill', { ...ORDER, resting: true, filledQty: 3, filledNotional: 300, venueOrderId: 'v1' }],
] as const)('实盘 %s 未经确认不能产生受理、成交或终态', async (_, response) => {
  const events: PendingExecutorEvent[] = [];
  let before: string[] = [];
  const executor = adapt({
    id: account.executorId, modes: ['live'],
    async place() {
      before = events.map(event => event.type);
      if (!response) throw new Error('timeout');
      return response;
    },
  }, events);
  await executor.submit(call('order.place', { ...ORDER, type: 'limit' }));
  const receipt = await executor.pumpOne();
  expect(before.filter(t => t.startsWith('order/'))).toEqual(['order/intent']);
  expect(receipt).toMatchObject({ status: 'unknown' });
  expect(events.map(e => e.type).filter(t => /^(order|fill)\//.test(t))).toEqual(['order/intent', 'order/unknown']);
});

test('实盘挂单和即时成交各只确认一次，受理事件带上游编号', async () => {
  for (const resting of [true, false]) {
    const events: PendingExecutorEvent[] = [];
    const executor = adapt({
      id: account.executorId, modes: ['live'],
      async place() {
        return { ...ORDER, resting, accountId: account.id, venueOrderId: 'v1',
          ...(resting ? {} : { filledQty: 2, notional: 200 }) };
      },
    }, events);
    await executor.submit(call('order.place', { ...ORDER, type: 'limit' }));
    expect(await executor.pumpOne()).toMatchObject({ status: resting ? 'accepted' : 'filled' });
    expect(events.filter(event => event.type === 'order/ack')).toMatchObject([{ data: { venueOrderId: 'v1' } }]);
    expect(events.filter(event => event.type === 'fill/fill')).toHaveLength(resting ? 0 : 1);
  }
});

test('实盘同步按会话原单和券商单号查证，计入挂单列表中消失的成交，不代管同账户其他委托', async () => {
  const events: PendingExecutorEvent[] = [];
  let filled = 0;
  const queries: string[] = [];
  const executor = adapt({
    id: account.executorId, modes: ['live'], place: async () => { throw Error('unexpected order'); },
    openOrders: async () => [{ ...ORDER, clientOrderId: 'other', venueOrderId: 'manual' }],
    async orderStatus(_, order) {
      queries.push(order.clientOrderId + '/' + order.venueOrderId);
      return { status: filled === 2 ? 'filled' : filled ? 'partial' : 'open', filledQty: filled, filledNotional: filled * 99 };
    },
  }, events);
  await executor.recover?.({ orders: [{ ...ORDER, venueOrderId: 'v1' }] });
  events.length = 0;
  for (const count of [1, 1, 2, 2]) {
    filled = count;
    await executor.submit({ ...call('order.sync', {}), actionId: 's-' + queries.length });
    await executor.pumpOne();
  }
  expect(queries).toEqual(['c1/v1', 'c1/v1', 'c1/v1', 'c1/v1']);
  expect(events.filter(e => e.type === 'fill/fill').map(e => e.data)).toMatchObject([
    { clientOrderId: 'c1', qty: 1, price: 99 }, { clientOrderId: 'c1', qty: 1, price: 99 },
  ]);
  expect(events.filter(e => e.type === 'order/filled')).toHaveLength(1);
});

test('仅有平台单号的挂单仍可恢复并按归属撤单，不信任其他订单复用的客户标签', async () => {
  const events: PendingExecutorEvent[] = [];
  const canceled: unknown[] = [];
  const executor = adapt({
    id: account.executorId, modes: ['live'], place: async () => { throw Error('unexpected order'); },
    openOrders: async () => [{ venueOrderId: 'v1' }, { venueOrderId: 'other', clientOrderId: 'c1' }],
    cancel: async (_, id, venueId) => { canceled.push([id, venueId]); return true; },
    orderStatus: async () => { throw Error('unavailable'); },
  }, events);
  await executor.recover?.({ orders: [{ ...ORDER, venueOrderId: 'v1' }] });
  expect(events.map(e => e.type)).toContain('order/ack');
  await executor.drain?.();
  expect(canceled).toEqual([['c1', 'v1']]);
});

test('实盘改价按平台单号匹配，未同步的成交或其他会话的挂单不可修改', async () => {
  const events: PendingExecutorEvent[] = [];
  const modified: string[] = [];
  let filledQty = 0;
  const executor = adapt({
    id: account.executorId, modes: ['live'], place: async () => { throw Error('unexpected order'); },
    openOrders: async () => [
      { ...ORDER, clientOrderId: undefined, venueOrderId: 'v1', filledQty, type: 'limit' },
      { ...ORDER, clientOrderId: 'other', venueOrderId: 'v2' },
    ],
    async modify(_, order) {
      modified.push(order.venueOrderId!);
      return { status: 'open', filledQty: 0, filledNotional: 0, venueOrderId: order.venueOrderId };
    },
    orderStatus: async () => ({ status: 'open', filledQty: 0, filledNotional: 0, venueOrderId: 'v1' }),
  }, events);
  await executor.recover?.({ orders: [{ ...ORDER, venueOrderId: 'v1' }] });
  for (const [id, fills, expected] of [['other', 0, 'rejected'], ['c1', 1, 'rejected'], ['c1', 0, 'accepted']] as const) {
    filledQty = fills;
    await executor.submit({ ...call('order.modify', { clientOrderId: id, price: 98 }), actionId: id + fills });
    await expect(executor.pumpOne()).resolves.toMatchObject({ status: expected });
  }
  expect(modified).toEqual(['v1']);
});
