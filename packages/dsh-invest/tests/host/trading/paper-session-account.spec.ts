/**
 * paper Run 自带账户。
 *
 * 全局 paper 账户已移除：新建 paper Run 只给执行器与起始资金，账户由 runtime
 * 就地生成（`paper:<runId>`），属于这条 Run，不再出现在账户列表里。
 * @module tests/host/trading/paper-run-account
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

describe('paper Run 的账户', () => {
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

  it('一个 Run 可以带多个市场的纸面账户，并按 accountId 分别下单', async () => {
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
    const run = await local.createRun({
      strategyId: 'pf1', name: 'Multi', slug: 'multi',
      execution: {
        kind: 'paper',
        accounts: [
          { executorId: 'paper:binance:spot', initialCash: 1000 },
          { executorId: 'paper:fake:spot', initialCash: 1000 },
        ],
      },
    });
    if (run.execution.kind !== 'paper') throw new Error('not paper');
    expect(run.execution.accounts).toHaveLength(2);
    expect(local.paperAccounts()).toHaveLength(2);
    await local.startRun(run.id);
    for (const [index, account] of run.execution.accounts.entries()) {
      const placed = await local.placeOrder({
        runId: run.id, approval: 'allowed-once',
        intent: {
          clientOrderId: `multi-${index}`, runId: run.id, accountId: account.accountId,
          instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.1, limitPrice: 100, basis: 'test',
        },
      });
      expect(placed).toMatchObject({ ok: true });
    }
    // 两本账各 0.1，合计 0.2；账户列表里仍然看不到它们。
    expect(local.positions(run.execution.accounts[0]!.accountId)).toMatchObject([{ qty: 0.1 }]);
    expect(local.positions(run.execution.accounts[1]!.accountId)).toMatchObject([{ qty: 0.1 }]);
    const report = await local.readSnapshot(run.id, 'result.json') as { metrics?: Record<string, number> };
    expect(report.metrics).toMatchObject({ startingEquity: 2000, equity: 2000, trades: 2 });
    await expect(local.accountSummary(run.execution.accounts[0]!.accountId, run.id)).resolves.toMatchObject({ startingEquity: 1000, dayPnl: 0 });
    await expect(local.accountSummary(run.execution.accounts[1]!.accountId, run.id)).resolves.toMatchObject({ startingEquity: 1000, dayPnl: 0 });
    expect((await local.accounts.read()).items.some((item) => item.mode === 'paper')).toBe(false);
    const state = await local.readSnapshot(run.id, 'checkpoint.json') as { state?: { accounts?: unknown[] } };
    expect(state.state?.accounts).toHaveLength(2);
    const restarted = createTestRuntime({
      root, now: () => 3000,
      paperMarkets: () => [
        { venue: 'binance', marketType: 'spot' },
        { venue: 'fake', marketType: 'spot' },
      ],
    });
    await restarted.recover();
    expect(restarted.positions(run.execution.accounts[0]!.accountId)).toMatchObject([{ qty: 0.1 }]);
    expect(restarted.positions(run.execution.accounts[1]!.accountId)).toMatchObject([{ qty: 0.1 }]);
  });

  it('创建 paper Run 时生成自己的隐藏账户,不需要全局 paper 账户', async () => {
    const strategy = parseStrategy({ id: 'pf1', name: '主组合', slug: 'main', riskRuleId: 'full-access' });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);

    const run = await runtime.createRun({
      strategyId: 'pf1',
      name: 'Perp',
      execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:usdm', initialCash: 2500, leverage: 3 }] },
    });
    expect(run.execution.kind).toBe('paper');
    if (run.execution.kind !== 'paper') return;
    const accountId = run.execution.accounts[0]!.accountId;
    expect(accountId).toBe(`paper:${run.id}:usdm`);

    // 账户不落 accounts.json，只存在于 Run 的 execution/checkpoint 里。
    expect(run.execution).toMatchObject({
      accounts: [{ executorId: 'paper:binance:usdm', initialCash: 2500, leverage: 3 }],
    });
    const accounts = await runtime.accounts.read();
    expect(accounts.items.find((item) => item.id === accountId)).toBeUndefined();
    const checkpoint = await runtime.readSnapshot(run.id, 'checkpoint.json') as { execution?: Record<string, unknown> };
    expect(checkpoint.execution).toMatchObject({
      kind: 'paper', accounts: [{ executorId: 'paper:binance:usdm', initialCash: 2500, leverage: 3 }],
    });
    expect(runtime.paperAccounts()).toMatchObject([{
      id: accountId, mode: 'paper', executorId: 'paper:binance:usdm', balance: 2500, leverage: 3, label: 'Perp · usdm',
    }]);
    // 这条账户属于 Run：外部不能改/删，否则 checkpoint 与账户会对不上。
    await expect(runtime.createRun({
      strategyId: 'pf1', name: 'Coinm', execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:coinm', initialCash: 1000 }] },
    })).rejects.toThrow('executor-missing');
    await expect(runtime.updateAccount(accountId, { label: 'changed' })).rejects.toThrow('paper-account-internal');
    await expect(runtime.removeAccount(accountId)).rejects.toThrow('paper-account-internal');
  });
});
