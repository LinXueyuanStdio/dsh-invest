/**
 * provider 的 paper 执行器 + 核心运行时。
 *
 * 单测 `binance-spot-paper.spec.ts` / `binance-usdm-paper.spec.ts` 只验证执行器自己的账；这里验证**接线**：
 *   · 核心只用 `TradingExecutor` 接口驱动它；
 *   · 账本写进**该 Executor Session 的 checkpoint**（`strategies/<slug>/sessions/<executorSession>/`），
 *     工作区根没有 `paper/` 目录；
 *   · 价格/资金费来自湖（这里是注入的内存数据面），不走网络；
 *   · 重启后核心把 checkpoint 的状态交回执行器，仓位与现金都还在。
 * @module tests/host/trading/paper-runtime
 */

import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime } from '../../../packages/dsh-invest/src/host/trading/runtime.ts';
import { createExecutorRegistry } from '../../../packages/dsh-invest/src/host/trading/executors.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parseStrategy,
} from '../../../packages/dsh-invest/src/shared/trading/index.ts';
import { createBinanceSpotPaperExecutor } from '../src/host/binance-spot-paper.ts';
import { createBinanceUsdmPaperExecutor } from '../src/host/binance-usdm-paper.ts';
import type { PaperBar, PaperFundingRecord } from 'dsh-invest';

const T0 = 1_700_000_000_000;
const HOUR = 3_600_000;

let workspace = '';
let clock = T0;

function bar(price: number): PaperBar {
  return { at: T0, open: price, high: price, low: price, close: price };
}

function workspaceScope(root: string, funding: () => readonly PaperFundingRecord[] | undefined) {
  return {
    root,
    now: () => clock,
    egress: async () => { throw new Error('paper executor should not read egress'); },
    credentialStore: () => { throw new Error('paper executor should not read credentials'); },
    paper: {
      async instrument() { return undefined; },
      async bar() { return bar(60_000); },
      async funding() { return funding(); },
      async fundingCoverage() { return undefined; },
    },
  };
}

async function makeRuntime(
  root: string,
  funding: () => readonly PaperFundingRecord[] | undefined,
  marketType: 'spot' | 'linear-usdt' = 'linear-usdt',
) {
  const executor = marketType === 'spot'
    ? createBinanceSpotPaperExecutor({
      scope: workspaceScope(root, funding),
      id: 'paper:binance:spot',
      venue: 'binance',
      now: () => clock,
    })
    : createBinanceUsdmPaperExecutor({
      scope: workspaceScope(root, funding),
      id: 'paper:binance:linear-usdt',
      venue: 'binance',
      now: () => clock,
      fundingCheckMs: 0,
    });
  const executors = createExecutorRegistry();
  executors.register(executor);
  const runtime = createTradingRuntime({
    root: join(root, '.dsh', 'invest'),
    now: () => clock,
    executors,
  });
  return { executor, runtime };
}

async function seed(runtime: ReturnType<typeof createTradingRuntime>, executorId = 'paper:binance:linear-usdt', balance = 1000) {
  const strategy = parseStrategy({
    id: 'pf1', name: '主组合', slug: 'main', riskRuleId: 'full-access',
    riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100_000, maxDailyNotional: 100_000, maxPositionNotional: 100_000, symbolAllowlist: ['BTC/USDT', 'BTC/USDT:USDT'] } },
  });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.strategies.create(strategy.value, 0);
  const executorSession = await runtime.createExecutorSession({
    strategyId: 'pf1',
    execution: { kind: 'paper', accounts: [{ executorId, initialCash: balance, leverage: 5 }] },
    name: 'Perp', slug: 'perp',
  });
  if (executorSession.execution.kind !== 'paper') throw new Error('not paper');
  const accountId = executorSession.execution.accounts[0]!.accountId;
  await runtime.startExecutorSession(executorSession.id);
  return { executorSession, accountId };
}

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'dsh-invest-paper-runtime-'));
  clock = T0;
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe('核心 + provider paper 执行器', () => {
  it('账本写进 Executor Session 的 checkpoint,工作区根没有 paper 目录', async () => {
    const { runtime } = await makeRuntime(workspace, () => []);
    const { executorSession, accountId } = await seed(runtime);
    const placed = await runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: {
        clientOrderId: 'c1', executorSessionId: executorSession.id, accountId, instrumentId: 'BTC/USDT:USDT',
        side: 'buy', type: 'market', qty: 0.01, referencePrice: 60_000, basis: 'sig',
      },
    });
    expect(placed).toMatchObject({ ok: true });

    const txs = await runtime.readJournal(executorSession.id, 'transactions');
    const fill = txs.records.find((record) => record['type'] === 'fill')?.['fill'] as Record<string, unknown>;
    expect(fill).toMatchObject({ qty: 0.01, price: 60_000, feeNotional: 0.3 });

    const checkpoint = await runtime.readSnapshot(executorSession.id, 'checkpoint.json') as Record<string, unknown>;
    const state = (checkpoint['state'] as { accounts: Array<{ state: Record<string, unknown> }> }).accounts[0]!.state;
    expect(state).toMatchObject({
      cash: 999.7,
      positions: [{ instrumentId: 'BTC/USDT:USDT', qty: 0.01, avgPrice: 60_000 }],
      kind: 'usdm',
    });
    // 账本不能在 `strategies/<slug>/sessions/<executorSession>/` 之外另起一份。
    await expect(access(join(workspace, '.dsh', 'invest', 'paper'))).rejects.toThrow();
    await expect(access(join(workspace, '.dsh', 'invest', 'strategies', 'main', 'sessions', 'perp', 'checkpoint.json'))).resolves.toBeUndefined();
  });

  it('spot 走自己的执行器:10bps 费用与 Executor Session checkpoint,不碰资金费', async () => {
    const { runtime } = await makeRuntime(workspace, () => [], 'spot');
    const { executorSession, accountId } = await seed(runtime, 'paper:binance:spot', 10_000);
    await runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: {
        clientOrderId: 'spot1', executorSessionId: executorSession.id, accountId, instrumentId: 'BTC/USDT',
        side: 'buy', type: 'market', qty: 0.1, referencePrice: 60_000, basis: 'sig',
      },
    });
    await expect(runtime.accountSummary(accountId, executorSession.id)).resolves.toMatchObject({ cash: 3_994 });
    const checkpoint = await runtime.readSnapshot(executorSession.id, 'checkpoint.json') as { state?: { accounts: Array<{ state: Record<string, unknown> }> } };
    const state = checkpoint.state!.accounts[0]!.state;
    expect(state).toMatchObject({ cash: 3_994, kind: 'spot', fees: 6 });
    expect(state).not.toHaveProperty('funding');
  });

  it('资金费进 Executor Session 的现金/checkpoint,且重启后从 checkpoint 恢复', async () => {
    const settlement = T0 + 8 * HOUR;
    const funding = (): readonly PaperFundingRecord[] => [{ at: settlement, rate: 0.0001, markPrice: 60_000 }];
    const first = await makeRuntime(workspace, funding);
    const { executorSession, accountId } = await seed(first.runtime);
    await first.runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: {
        clientOrderId: 'c1', executorSessionId: executorSession.id, accountId, instrumentId: 'BTC/USDT:USDT',
        side: 'buy', type: 'market', qty: 0.01, referencePrice: 60_000, basis: 'sig',
      },
    });

    clock = settlement + HOUR;
    // 行情 tick 会驱动 `refreshResult`，把结算后的状态写回 checkpoint。
    await first.runtime.observePrice({ instrumentId: 'BTC/USDT:USDT', price: 60_000, at: clock });
    const summary = await first.runtime.accountSummary(accountId, executorSession.id);
    expect(summary.cash).toBeCloseTo(999.64, 10);
    const checkpoint = await first.runtime.readSnapshot(executorSession.id, 'checkpoint.json') as { state?: { accounts: Array<{ state: Record<string, unknown> }> } };
    expect(checkpoint.state!.accounts[0]!.state['cash']).toBeCloseTo(999.64, 10);
    expect(checkpoint.state!.accounts[0]!.state['funding']).toBeCloseTo(0.06, 10);

    // 重启：新执行器实例 + 新 runtime，只能靠 Executor Session 目录里的 checkpoint 恢复。
    const second = await makeRuntime(workspace, funding);
    await second.runtime.recover();
    const restored = await second.runtime.accountSummary(accountId, executorSession.id);
    expect(restored.cash).toBeCloseTo(999.64, 10);
    const positions = await second.executor.snapshotExecutorSession(
      { id: accountId, label: 'paper', executorId: 'paper:binance:linear-usdt', mode: 'paper', balance: 1000, defaultRiskRuleId: 'full-access', createdAt: 1, updatedAt: 1 } as never,
      executorSession.id,
    );
    expect(positions.positions[0]).toMatchObject({ instrumentId: 'BTC/USDT:USDT', qty: 0.01, avgPrice: 60_000 });
  });


  it('paper 条件单由宿主按 tick 触发，成交仍走 paper 执行器', async () => {
    const { runtime } = await makeRuntime(workspace, () => []);
    const { executorSession, accountId } = await seed(runtime);
    const placed = await runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: {
        clientOrderId: 'c-stop', executorSessionId: executorSession.id, accountId, instrumentId: 'BTC/USDT:USDT',
        side: 'buy', type: 'market', qty: 0.01, referencePrice: 60_000, stopPrice: 61_000, stopKind: 'stop', basis: 'sig',
      },
    });
    expect(placed).toMatchObject({ ok: true, order: { resting: true, entryType: 'stop-market', triggerPrice: 61_000 } });

    await runtime.observePrice({ instrumentId: 'BTC/USDT:USDT', price: 60_500, at: T0 });
    let txs = await runtime.readJournal(executorSession.id, 'transactions');
    expect(txs.records.some((record) => record['type'] === 'fill')).toBe(false);

    await runtime.observePrice({ instrumentId: 'BTC/USDT:USDT', price: 61_500, at: T0 + 1 });
    txs = await runtime.readJournal(executorSession.id, 'transactions');
    const fill = txs.records.find((record) => record['type'] === 'fill')?.['fill'] as Record<string, unknown>;
    expect(fill).toMatchObject({ clientOrderId: 'c-stop', qty: 0.01, price: 60_000 });
    expect((await runtime.openOrders(executorSession.id)).some((row) => row.clientOrderId === 'c-stop')).toBe(false);
  });


  it('paper 追踪止损按激活价与高水位触发', async () => {
    const { runtime } = await makeRuntime(workspace, () => []);
    const { executorSession, accountId } = await seed(runtime);
    const placed = await runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: {
        clientOrderId: 'c-trail', executorSessionId: executorSession.id, accountId, instrumentId: 'BTC/USDT:USDT',
        side: 'buy', type: 'market', qty: 0.01, referencePrice: 60_000, trailingStop: { percent: 1.5, activationPrice: 59_000 }, basis: 'sig',
      },
    });
    expect(placed).toMatchObject({ ok: true, order: { entryType: 'trailing-stop', resting: true } });
    await runtime.observePrice({ instrumentId: 'BTC/USDT:USDT', price: 59_000, at: T0 + 1 });
    await runtime.observePrice({ instrumentId: 'BTC/USDT:USDT', price: 60_000, at: T0 + 2 });
    const txs = await runtime.readJournal(executorSession.id, 'transactions');
    expect(txs.records.some((record) => record['type'] === 'fill')).toBe(true);
  });


  it('paper 条件单可以撤掉，撤掉后行情再穿也不成交', async () => {
    const { runtime } = await makeRuntime(workspace, () => []);
    const { executorSession, accountId } = await seed(runtime);
    await runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: {
        clientOrderId: 'c-cancel', executorSessionId: executorSession.id, accountId, instrumentId: 'BTC/USDT:USDT',
        side: 'buy', type: 'market', qty: 0.01, referencePrice: 60_000, stopPrice: 61_000, basis: 'sig',
      },
    });
    expect(await runtime.cancelOrder(executorSession.id, 'c-cancel')).toBe(true);
    await runtime.observePrice({ instrumentId: 'BTC/USDT:USDT', price: 62_000, at: T0 + 1 });
    const txs = await runtime.readJournal(executorSession.id, 'transactions');
    expect(txs.records.some((record) => record['type'] === 'fill')).toBe(false);
  });
});
