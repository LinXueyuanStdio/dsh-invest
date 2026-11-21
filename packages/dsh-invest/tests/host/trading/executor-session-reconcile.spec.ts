import { expect, it } from 'vitest';
import type { PendingExecutorEvent } from 'dsh-invest-executor';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { TradingExecutor } from '../../../src/host/trading/executors.ts';
import { reconcileExecutorSession } from '../../../src/host/trading/executor-session-reconcile.ts';
import { event, handleOf, TRADING_ACCOUNT } from './helpers/executor-session.ts';

function rig(events: readonly ExecutorEvent[] = [], trading: Partial<TradingExecutor> = {}) {
  const { handle } = handleOf(events);
  const appended: PendingExecutorEvent[] = [];
  return {
    handle,
    appended,
    run: () => reconcileExecutorSession({
      handle,
      openExecution: () => ({ trading: { id: 'paper:binance:usdm', modes: ['paper'], place: async () => ({}), ...trading } as TradingExecutor, tradingAccount: TRADING_ACCOUNT }),
      append: async (entry) => { appended.push(entry); },
      now: () => 1,
      slaMs: 1_000,
    }),
  };
}

it('does nothing for an executor without venue reconciliation hooks', async () => {
  const { run, appended } = rig();
  expect(await run()).toEqual({ checked: 0, drift: 0, resolved: 0, failed: 0 });
  expect(appended).toEqual([]);
});

it('writes started and no drift when the venue agrees', async () => {
  const { run, appended } = rig([], {
    reconcile: async () => ({ ok: true }),
    openOrders: async () => [],
  });
  expect(await run()).toEqual({ checked: 1, drift: 0, resolved: 0, failed: 0 });
  expect(appended.map((entry) => entry.type)).toEqual(['reconcile/started']);
});

it('writes drift + assigned when the venue disagrees, and resolves it later', async () => {
  const { run, appended } = rig([], {
    reconcile: async () => ({ ok: false, message: 'balance mismatch' }),
    openOrders: async () => [],
  });
  expect(await run()).toEqual({ checked: 1, drift: 1, resolved: 0, failed: 0 });
  expect(appended.map((entry) => entry.type)).toEqual(['reconcile/started', 'reconcile/drift', 'reconcile/assigned']);
  expect(appended[1]?.data).toMatchObject({
    executorId: 'paper:binance:usdm', accountId: 'a1',
    diff: [{ field: 'venue', local: 'ok', external: 'balance mismatch' }],
    requiresAgent: true,
  });
  expect(appended[2]?.data).toMatchObject({ taskId: 'task:paper:binance:usdm:0', sourceSeq: 0, slaMs: 1_000, channels: ['agent'] });
});

it('detects a local open order missing at the venue and an external order missing locally', async () => {
  const { run, appended } = rig([
    event(1, 'order/ack', { executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', clientOrderId: 'local-1', status: 'ack', qty: 1, price: 1 }),
  ], {
    openOrders: async () => [{ clientOrderId: 'external-1' }],
  });
  expect(await run()).toEqual({ checked: 1, drift: 1, resolved: 0, failed: 0 });
  expect(appended[1]?.data).toMatchObject({
    diff: [
      { field: 'open-order', local: 'local-1', external: 'missing' },
      { field: 'external-order', local: 'missing', external: 'external-1' },
    ],
  });
});

it('resolves the open assigned task when the next pass is clean', async () => {
  const { run, appended } = rig([
    event(1, 'reconcile/drift', { executorId: 'paper:binance:usdm', accountId: 'a1', diff: [{ field: 'venue', local: 'ok', external: 'x' }], requiresAgent: true }),
    event(2, 'reconcile/assigned', { taskId: 't1', sourceSeq: 1, slaMs: 1, channels: ['agent'] }),
  ], {
    reconcile: async () => ({ ok: true }),
    openOrders: async () => [],
  });
  expect(await run()).toEqual({ checked: 1, drift: 0, resolved: 1, failed: 0 });
  expect(appended.map((entry) => entry.type)).toEqual(['reconcile/started', 'reconcile/resolved']);
  expect(appended[1]?.data).toEqual({ taskId: 't1', executorId: 'paper:binance:usdm', diff: [], resolvedBy: 'system' });
});

it('writes reconcile/failed and keeps going when the venue throws', async () => {
  const { run, appended } = rig([], { reconcile: async () => { throw new Error('network down'); } });
  expect(await run()).toEqual({ checked: 1, drift: 0, resolved: 0, failed: 1 });
  expect(appended.map((entry) => entry.type)).toEqual(['reconcile/started', 'reconcile/failed']);
  expect(appended[1]?.data).toMatchObject({ message: 'network down' });
});
