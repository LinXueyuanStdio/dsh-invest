import { expect, it, vi } from 'vitest';
import { adaptTradingExecutor, redactMessage } from '../../../src/host/trading/executor-adapter.ts';
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import type { TradingAccount } from '../../../src/shared/trading/index.ts';
import type { TradingExecutor } from '../../../src/host/trading/executors.ts';

const account: TradingAccount = {
  id: 'acc-1', label: 'Paper', executorId: 'paper:binance:usdm', mode: 'paper',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
};
const executorAccount = { accountId: 'acc-1', mode: 'paper' as const, venue: 'binance', accountRef: 'vault:binance-paper' };
const TARGET = { kind: 'executor' as const, executorId: 'paper:binance:usdm', accountId: 'acc-1' };

function legacy(overrides: Partial<TradingExecutor> = {}): TradingExecutor {
  return { id: 'paper:binance:usdm', modes: ['paper'], place: async () => ({ orderId: 'o-1' }), ...overrides } as TradingExecutor;
}
function call(name: string, args: unknown, target = TARGET): ActionCall {
  return { actionId: 'act-1', name, actor: 'human', admission: 'next-step', target, args };
}
function adapt(trading: TradingExecutor, options: { mode?: 'paper' | 'live'; append?: (event: PendingExecutorEvent) => Promise<void>; onClose?: () => void } = {}) {
  return adaptTradingExecutor({
    executorId: 'paper:binance:usdm', executorSessionId: 'es_1', pluginId: 'binance', kind: 'perp',
    mode: options.mode ?? 'paper', account: executorAccount, tradingAccount: account, trading,
    ...(options.append === undefined ? {} : { append: options.append }),
    ...(options.onClose === undefined ? {} : { onClose: options.onClose }),
    now: () => 1,
  });
}

it('synthesizes one stable catalog and only invents cancel when the executor supports it', () => {
  const bare = adapt(legacy());
  expect(bare.actions().map((a: { name: string }) => a.name)).toEqual(['order.place']);
  expect(bare.actions()).toBe(bare.actions());
  const withCancel = adapt(legacy({ cancel: async () => true }));
  expect(withCancel.actions().map((a) => a.name)).toEqual(['order.place', 'order.cancel']);
});

it('queues a submit without placing and executes only on pumpOne', async () => {
  const place = vi.fn(async () => ({ orderId: 'o-1' }));
  const executor = adapt(legacy({ place }));
  await expect(executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' })))
    .resolves.toMatchObject({ status: 'queued' });
  expect(place).not.toHaveBeenCalled();
  expect(executor.inbox().map((item) => item.actionId)).toEqual(['act-1']);

  await expect(executor.pumpOne()).resolves.toMatchObject({ actionId: 'act-1', status: 'filled' });
  expect(place).toHaveBeenCalledOnce();
  expect(executor.inbox()).toEqual([]);
});

it('maps a limit place to OrderIntent and a resting return to accepted', async () => {
  const placed: Array<{ intent: unknown; account: unknown }> = [];
  const executor = adapt(legacy({
    place: async (intent, tradingAccount) => {
      placed.push({ intent, account: tradingAccount });
      return { resting: true, clientOrderId: 'c-1' };
    },
  }));
  await executor.submit(call('order.place', {
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', basis: '手动补仓',
  }));
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'accepted' });
  expect(placed[0]!.intent).toMatchObject({
    clientOrderId: 'es_1-act-1', executorSessionId: 'es_1', accountId: 'acc-1', instrumentId: 'BTCUSDT',
    side: 'buy', type: 'limit', limitPrice: 68420, qty: 0.05, basis: '手动补仓',
  });
  expect(placed[0]!.account).toBe(account);
});

it('never places a bad arg or a price-less limit and rejects a foreign target at submit', async () => {
  const place = vi.fn();
  const executor = adapt(legacy({ place }));
  await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1' }));
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'rejected', data: { code: 'bad-args' } });

  await expect(executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '1' }, { kind: 'executor', executorId: 'other', accountId: 'acc-1' })))
    .rejects.toMatchObject({ code: 'foreign-target' });
  expect(place).not.toHaveBeenCalled();
});

it('maps a market price to referencePrice and never leaks a credential on throw', async () => {
  let intent: Record<string, unknown> | undefined;
  const ok = adapt(legacy({ place: async (value) => { intent = value as unknown as Record<string, unknown>; return { orderId: 'o-2' }; } }));
  await ok.submit(call('order.place', { instrument: 'BTCUSDT', side: 'sell', type: 'market', qty: '0.05', price: '68420' }));
  await expect(ok.pumpOne()).resolves.toMatchObject({ status: 'filled' });
  expect(intent).toMatchObject({ type: 'market', referencePrice: 68420 });
  expect(intent).not.toHaveProperty('limitPrice');

  const failing = adapt(legacy({ place: async () => { throw new Error('place failed apiKey=SECRET'); } }));
  await failing.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '1' }));
  const receipt = await failing.pumpOne();
  expect(receipt).toMatchObject({ status: 'unknown', data: { code: 'venue-error' } });
  expect(JSON.stringify(receipt)).not.toContain('SECRET');
  expect(redactMessage('apiKey=SECRET token:abc')).not.toContain('SECRET');
});

it('stops before the venue when authorize denies or asks', async () => {
  const place = vi.fn();
  const executor = adapt(legacy({ place }));
  await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '1' }));
  await expect(executor.pumpOne(() => ({ outcome: 'ask', request: { policy: 'human-approval', deadline: 1_000, summary: 'order.place BTCUSDT' } })))
    .resolves.toMatchObject({ status: 'pending', data: { code: 'awaiting-approval' } });
  expect(place).not.toHaveBeenCalled();
  expect(executor.inbox().map((item) => item.status)).toEqual(['claimed']);

  await expect(executor.pumpOne(() => ({ outcome: 'deny', reason: 'limit' })))
    .resolves.toMatchObject({ status: 'rejected', data: { code: 'authorize-denied', reason: 'limit' } });
  expect(place).not.toHaveBeenCalled();
});

it('writes venue events through the injected writer only when pumped', async () => {
  const appended: PendingExecutorEvent[] = [];
  const executor = adapt(legacy(), { append: async (event) => { appended.push(event); } });
  await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '1' }));
  expect(appended).toEqual([]);
  await executor.pumpOne();
  expect(appended.map((event) => event.type)).toEqual([
    'venue/call', 'order/intent', 'order/submitted', 'order/filled', 'fill/fill', 'venue/result',
  ]);
  expect(appended[0]?.data).toMatchObject({ requestId: 'req-paper:binance:usdm-act-1', executorId: 'paper:binance:usdm', accountId: 'acc-1', mode: 'paper', actionId: 'act-1' });
  expect(appended[1]?.data).toMatchObject({
    clientOrderId: 'es_1-act-1', status: 'intent', qty: 1, price: 1,
    instrument: 'BTCUSDT', side: 'buy', orderType: 'limit',
  });
  expect(appended[3]?.data).toMatchObject({ clientOrderId: 'es_1-act-1', status: 'filled', orderId: 'o-1' });
  expect(appended[4]?.data).toMatchObject({ fillId: 'es_1-act-1:1:1', orderId: 'o-1', qty: 1, price: 1, fee: 0, source: 'session' });
});

it('writes account and position snapshots after a fill when the executor supports snapshot', async () => {
  const appended: PendingExecutorEvent[] = [];
  const executor = adapt(legacy({
    snapshot: async () => ({ cash: 100, equity: 120, positions: [{ instrumentId: 'BTCUSDT', qty: 0.01, avgPrice: 68000, markPrice: 68000, notional: 680 }] }),
  }), { append: async (event) => { appended.push(event); } });
  await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.01', price: '68000' }));
  await executor.pumpOne();
  expect(appended.map((event) => event.type)).toEqual([
    'venue/call', 'order/intent', 'order/submitted', 'order/filled', 'fill/fill',
    'account/snapshot', 'position/snapshot', 'venue/result',
  ]);
  expect(appended[5]?.data).toMatchObject({ executorId: 'paper:binance:usdm', accountId: 'acc-1', mode: 'paper', cash: 100, equity: 120 });
  expect(appended[6]?.data).toMatchObject({ instrument: 'BTCUSDT', qty: 0.01, avg: 68000 });
});

it('persists the executor state after a fill when the executor owns a ledger', async () => {
  const appended: PendingExecutorEvent[] = [];
  const executor = adapt(legacy({
    readState: () => ({ cash: 90, positions: { BTCUSDT: 1 } }),
    snapshot: async () => ({ cash: 90, equity: 100, positions: [] }),
  }), { append: async (event) => { appended.push(event); } });
  await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '10' }));
  await executor.pumpOne();
  expect(appended.find((event) => event.type === 'plugin:executor-state')?.data).toEqual({
    executorId: 'paper:binance:usdm',
    state: { cash: 90, positions: { BTCUSDT: 1 } },
  });
});

it('rejects testnet and closes once', async () => {
  expect(() => adapt(legacy(), { mode: 'testnet' as never })).toThrow('unsupported-mode');
  const onClose = vi.fn();
  const executor = adapt(legacy(), { onClose });
  await executor.close(); await executor.close();
  expect(onClose).toHaveBeenCalledOnce();
});
