import { expect, it } from 'vitest';
import type { PendingExecutorEvent } from 'dsh-invest-executor';
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import type { ComposedAccount, ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { reconcileSession } from '../../../src/host/trading/executor-session-reconcile.ts';
import type { OpenedExecution } from '../../../src/host/trading/executor-host.ts';

const ACCOUNT: ComposedAccount = {
  executorId: 'paper:binance:spot',
  pluginId: 'binance',
  kind: 'spot',
  mode: 'paper',
  venue: 'binance',
  accountId: 'a1',
  accountRef: 'paper:a1',
  instruments: ['BTC/USDT'],
};

function header(policyId: string): ExecutorSessionHeader {
  return {
    v: 3,
    kind: 'header',
    sessionId: 'exs_1',
    seq: 0,
    createdAt: 1,
    by: 'human',
    timezone: 'UTC',
    restore: 'auto',
    agents: [],
    accounts: [ACCOUNT],
    policies: { reconcile: { version: 1, value: { id: policyId } } },
    generation: 1,
  };
}

const orderIntent: ExecutorEvent = {
  v: 2,
  seq: 1,
  at: 1,
  type: 'order/intent',
  data: {
    clientOrderId: 'c1', status: 'intent', executorId: ACCOUNT.executorId,
    accountId: ACCOUNT.accountId, mode: 'paper', qty: 1, price: 10,
  },
};

function rig(options: {
  policyId?: string;
  events?: readonly ExecutorEvent[];
  openOrders?: ReadonlyArray<unknown>;
  reconcileOk?: boolean;
  snapshot?: { cash: number; positions: readonly unknown[]; equity?: number };
}) {
  const appended: PendingExecutorEvent[] = [];
  const handle = {
    id: 'exs_1',
    header: header(options.policyId ?? 'auto-review'),
    lastSeq: 1,
    state: 'running',
    async *events() { for (const event of options.events ?? [orderIntent]) yield event; },
  } as unknown as ExecutorSessionHandle;
  const trading = {
    async reconcile() {
      return options.reconcileOk === false
        ? { ok: false, message: 'venue-out-of-sync' }
        : { ok: true };
    },
    async openOrders() { return options.openOrders ?? []; },
    ...(options.snapshot === undefined ? {} : { async snapshot() { return options.snapshot; } }),
  };
  const opened = { trading, tradingAccount: {} } as unknown as OpenedExecution;
  return {
    appended,
    run: () => reconcileSession({
      handle,
      append: async (event) => { appended.push(event); },
      openTrading: async () => opened,
      now: () => 5_000,
    }),
  };
}

const typesOf = (appended: readonly PendingExecutorEvent[]): string[] => appended.map((event) => event.type);

it('adopts an external order, ignores a missing local order and resolves with policy decisions', async () => {
  const { appended, run } = rig({ openOrders: [{ id: 'venue-1' }] });
  const report = await run();
  expect(report).toEqual({ checked: 1, drift: 2, resolved: 2, failed: 0 });
  expect(typesOf(appended)).toEqual([
    'reconcile/started',
    'reconcile/snapshot',
    'reconcile/drift',
    'reconcile/resolved',
    'reconcile/drift',
    'order/adopted',
    'reconcile/resolved',
    'reconcile/finished',
  ]);
  const decisions = appended
    .filter((event) => event.type === 'reconcile/resolved')
    .map((event) => (event.data as { decision: string }).decision);
  expect(decisions.sort()).toEqual(['adopt', 'ignore']);
  const adopted = appended.find((event) => event.type === 'order/adopted');
  expect(adopted?.data).toMatchObject({ clientOrderId: 'venue-1', source: 'external' });
});

it('halts on drift: latches the kill switch before resolving', async () => {
  const { appended, run } = rig({ policyId: 'halt', openOrders: [] });
  await run();
  const kill = appended.findIndex((event) => event.type === 'risk/kill-switch');
  const resolved = appended.findIndex((event) => event.type === 'reconcile/resolved');
  expect(kill).toBeGreaterThan(-1);
  expect(kill).toBeLessThan(resolved);
  expect(appended[kill]?.data).toMatchObject({ latched: true });
  expect((appended[resolved]?.data as { decision: string }).decision).toBe('halt');
  expect(appended.some((event) => String(event.type) === 'reconcile/assigned')).toBe(false);
});

it('escalates an unresolved venue mismatch as outstanding', async () => {
  const { appended, run } = rig({ policyId: 'record', reconcileOk: false, openOrders: [] });
  await run();
  const resolved = appended.find((event) => event.type === 'reconcile/resolved');
  expect(resolved?.data).toMatchObject({ decision: 'escalate', outstanding: true, policyId: 'record' });
  const drift = appended.find((event) => event.type === 'reconcile/drift');
  expect(drift?.data).toMatchObject({
    class: 'venue-mismatch', executorId: ACCOUNT.executorId, accountId: ACCOUNT.accountId, policyId: 'record',
  });
});

it('records a venue failure as retryable and finishes the round', async () => {
  const appended: PendingExecutorEvent[] = [];
  const handle = {
    id: 'exs_1',
    header: header('record'),
    lastSeq: 1,
    state: 'running',
    async *events() { yield orderIntent; },
  } as unknown as ExecutorSessionHandle;
  const report = await reconcileSession({
    handle,
    append: async (event) => { appended.push(event); },
    openTrading: async () => { throw new Error('missing'); },
    now: () => 1,
  });
  expect(report.failed).toBe(1);
  expect(typesOf(appended)).toEqual(['reconcile/failed']);
  expect(appended[0]?.data).toMatchObject({ retryable: true, reason: 'open-failed' });
});

it('writes venue positions and balances with the snapshot', async () => {
  const { appended, run } = rig({
    openOrders: [],
    snapshot: { cash: 1000, equity: 1100, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100 }] },
  });
  await run();
  const snapshot = appended.find((event) => event.type === 'reconcile/snapshot');
  expect(snapshot?.data).toMatchObject({
    positions: [{ instrument: 'BTC/USDT', qty: 1, avg: 100 }],
    balances: { cash: 1000, equity: 1100 },
  });
});

it('adopts an external order into the book once per account', async () => {
  const { appended, run } = rig({
    openOrders: [{ id: 'venue-1' }, { id: 'venue-2' }],
    snapshot: { cash: 1000, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100 }] },
  });
  await run();
  expect(appended.filter((event) => event.type === 'order/adopted')).toHaveLength(2);
  expect(appended.filter((event) => event.type === 'book/snapshot')).toHaveLength(1);
  expect(appended.find((event) => event.type === 'book/snapshot')?.data).toMatchObject({
    source: 'venue', positions: [{ instrument: 'BTC/USDT', qty: 1, avg: 100 }],
  });
});
