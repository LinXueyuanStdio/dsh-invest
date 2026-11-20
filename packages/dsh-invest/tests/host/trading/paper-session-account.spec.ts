/**
 * paper Executor Session 自带账户。
 *
 * 全局 paper 账户已移除：新建 paper Executor Session 只给执行器与起始资金，账户由 runtime
 * 就地生成（`paper:<executorSessionId>`），属于这条 Executor Session，不再出现在账户列表里。
 * @module tests/host/trading/paper-session-account
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestRuntime } from './test-runtime.ts';
import { DEFAULT_RISK_LIMITS, parseStrategy } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: ReturnType<typeof createTestRuntime>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-paper-account-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'usdm' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe('paper Executor Session 的账户', () => {
  it('核心只兜底现货;显式 perp 没有 provider 执行器时不注册现货数学的假永续', async () => {
    const local = createTestRuntime({
      root,
      now: () => 1000,
      paperMarkets: () => [
        { venue: 'binance', marketType: 'spot', market: 'spot' },
        { venue: 'binance', marketType: 'coinm', market: 'perp' },
      ],
    });
    const ids = local.executors.list().map((executor) => executor.id);
    expect(ids).toContain('paper:binance:spot');
    expect(ids).not.toContain('paper:binance:coinm');
  });

  it('一个 Executor Session 可以带多个市场的纸面账户，并按 accountId 分别下单', async () => {
    const strategy = parseStrategy({
      id: 'pf1', name: '多市场', slug: 'main', riskRuleId: 'full-access',
      riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] } },
    });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);
    const local = createTestRuntime({
      root, now: () => 2000,
      paperMarkets: () => [
        { venue: 'binance', marketType: 'spot' },
        { venue: 'fake', marketType: 'spot' },
      ],
    });
    const executorSession = await local.createExecutorSession({
      strategyId: 'pf1', name: 'Multi', slug: 'multi',
      execution: {
        kind: 'paper',
        accounts: [
          { executorId: 'paper:binance:spot', initialCash: 1000 },
          { executorId: 'paper:fake:spot', initialCash: 1000 },
        ],
      },
    });
    if (executorSession.execution.kind !== 'paper') throw new Error('not paper');
    expect(executorSession.execution.accounts).toHaveLength(2);
    expect(local.paperAccounts()).toHaveLength(2);
    await local.startExecutorSession(executorSession.id);
    for (const [index, account] of executorSession.execution.accounts.entries()) {
      const placed = await local.placeOrder({
        executorSessionId: executorSession.id, approval: 'allowed-once',
        intent: {
          clientOrderId: `multi-${index}`, executorSessionId: executorSession.id, accountId: account.accountId,
          instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.1, limitPrice: 100, basis: 'test',
        },
      });
      expect(placed).toMatchObject({ ok: true });
    }
    // 两本账各 0.1，合计 0.2；账户列表里仍然看不到它们。
    expect(local.positions(executorSession.execution.accounts[0]!.accountId)).toMatchObject([{ qty: 0.1 }]);
    expect(local.positions(executorSession.execution.accounts[1]!.accountId)).toMatchObject([{ qty: 0.1 }]);
    const report = await local.readSnapshot(executorSession.id, 'result.json') as { metrics?: Record<string, number> };
    expect(report.metrics).toMatchObject({ startingEquity: 2000, equity: 2000, trades: 2 });
    await expect(local.accountSummary(executorSession.execution.accounts[0]!.accountId, executorSession.id)).resolves.toMatchObject({ startingEquity: 1000, dayPnl: 0 });
    await expect(local.accountSummary(executorSession.execution.accounts[1]!.accountId, executorSession.id)).resolves.toMatchObject({ startingEquity: 1000, dayPnl: 0 });
    expect((await local.accounts.read()).items.some((item) => item.mode === 'paper')).toBe(false);
    const state = await local.readSnapshot(executorSession.id, 'checkpoint.json') as { state?: { accounts?: unknown[] } };
    expect(state.state?.accounts).toHaveLength(2);
    const restarted = createTestRuntime({
      root, now: () => 3000,
      paperMarkets: () => [
        { venue: 'binance', marketType: 'spot' },
        { venue: 'fake', marketType: 'spot' },
      ],
    });
    await restarted.recover();
    expect(restarted.positions(executorSession.execution.accounts[0]!.accountId)).toMatchObject([{ qty: 0.1 }]);
    expect(restarted.positions(executorSession.execution.accounts[1]!.accountId)).toMatchObject([{ qty: 0.1 }]);
  });

  it('创建 paper Executor Session 时生成自己的隐藏账户,不需要全局 paper 账户', async () => {
    const strategy = parseStrategy({ id: 'pf1', name: '主组合', slug: 'main', riskRuleId: 'full-access' });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);

    const executorSession = await runtime.createExecutorSession({
      strategyId: 'pf1',
      name: 'Perp',
      execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:usdm', initialCash: 2500, leverage: 3 }] },
    });
    expect(executorSession.execution.kind).toBe('paper');
    if (executorSession.execution.kind !== 'paper') return;
    const accountId = executorSession.execution.accounts[0]!.accountId;
    expect(accountId).toBe(`paper:${executorSession.id}:usdm`);

    // 账户不落 accounts.json，只存在于 Executor Session 的 execution/checkpoint 里。
    expect(executorSession.execution).toMatchObject({
      accounts: [{ executorId: 'paper:binance:usdm', initialCash: 2500, leverage: 3 }],
    });
    const accounts = await runtime.accounts.read();
    expect(accounts.items.find((item) => item.id === accountId)).toBeUndefined();
    const checkpoint = await runtime.readSnapshot(executorSession.id, 'checkpoint.json') as { execution?: Record<string, unknown> };
    expect(checkpoint.execution).toMatchObject({
      kind: 'paper', accounts: [{ executorId: 'paper:binance:usdm', initialCash: 2500, leverage: 3 }],
    });
    expect(runtime.paperAccounts()).toMatchObject([{
      id: accountId, mode: 'paper', executorId: 'paper:binance:usdm', balance: 2500, leverage: 3, label: 'Perp · usdm',
    }]);
    // 这条账户属于 Executor Session：外部不能改/删，否则 checkpoint 与账户会对不上。
    await expect(runtime.createExecutorSession({
      strategyId: 'pf1', name: 'Coinm', execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:coinm', initialCash: 1000 }] },
    })).rejects.toThrow('executor-missing');
    await expect(runtime.updateAccount(accountId, { label: 'changed' })).rejects.toThrow('paper-account-internal');
    await expect(runtime.removeAccount(accountId)).rejects.toThrow('paper-account-internal');
  });
});
