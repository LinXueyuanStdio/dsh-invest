/**
 * Executor Session 目录的归属：paper 账本、保护单、待审批、审计都跟着 Executor Session 走。
 *
 * 这条用例盯的是**文件位置**，不是记账算法：这些状态曾经全部落在工作区根，
 * 于是「一次 Executor Session 的账本」和「这个工作区的账本」被混成了同一份。
 */

import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { DEFAULT_RISK_LIMITS, parseStrategy } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

function dirOf(executorSessionSlug: string): string {
  return join(root, 'strategies', 'main', 'sessions', executorSessionSlug);
}

async function jsonOf(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
}

async function seed(): Promise<void> {
  const strategy = parseStrategy({
    id: 'pf1', name: 'Main', slug: 'main', riskRuleId: 'full-access',
    riskRuleConfig: {
      limits: {
        ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100_000, maxDailyNotional: 100_000,
        maxPositionNotional: 100_000, symbolAllowlist: ['BTC/USDT'],
      },
    },
  });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.strategies.create(strategy.value, 0);
}

function accountIdOf(executorSession: { execution: { kind: string; accountId?: string; accounts?: readonly { accountId: string }[] } }): string {
  const id = executorSession.execution.accounts?.[0]?.accountId ?? executorSession.execution.accountId;
  if (id === undefined) throw new Error('paper executorSession has no account');
  return id;
}

function paperStateOf(raw: Record<string, unknown>): Record<string, unknown> {
  const state = raw['state'] as Record<string, unknown> | undefined;
  const accounts = state?.['accounts'];
  if (Array.isArray(accounts) && typeof accounts[0] === 'object' && accounts[0] !== null) {
    return (accounts[0] as Record<string, unknown>)['state'] as Record<string, unknown>;
  }
  return state ?? {};
}

async function buy(executorSessionId: string, accountId: string, qty = 0.5): Promise<void> {
  const result = await runtime.placeOrder({
    executorSessionId,
    approval: 'allowed-once',
    intent: {
      clientOrderId: `buy-${executorSessionId}`, executorSessionId, accountId, instrumentId: 'BTC/USDT',
      side: 'buy', type: 'limit', qty, limitPrice: 100, basis: 'test',
    },
  });
  expect(result).toMatchObject({ ok: true });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-layout-'));
  runtime = createTestRuntime({
    root, now: () => 1000,
    // 每种执行器都自带一张纸面账；Executor Session 创建时由 host 生成本 Executor Session 的账户。
    paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
  });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('session-owned files', () => {
  it('keeps current paper state in each executorSession checkpoint instead of a paper.json', async () => {
    await seed();
    const one = await runtime.createExecutorSession({
      strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 1000 }] },
      name: 'One', slug: 'one',
    });
    const oneAccount = accountIdOf(one);
    await runtime.startExecutorSession(one.id);
    await buy(one.id, oneAccount);

    const first = await jsonOf(join(dirOf('one'), 'checkpoint.json'));
    expect(paperStateOf(first)).toMatchObject({
      cash: 950,
      positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
      positionsValue: 50,
      equity: 1000,
    });
    expect(existsSync(join(dirOf('one'), 'paper.json'))).toBe(false);

    // 账本归执行器时，估值由执行器（湖的 bar）负责；运行时的 observePrice 不再
    // 直接改 checkpoint 里的 mark。这里只钉住历史不被改写。
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 120, at: 2 });
    expect(paperStateOf(await jsonOf(join(dirOf('one'), 'checkpoint.json')))).toMatchObject({
      positions: [expect.objectContaining({ markPrice: 100, notional: 50 })],
      positionsValue: 50,
      equity: 1000,
    });

    await runtime.stopExecutorSession(one.id);
    const two = await runtime.createExecutorSession({
      strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 1000 }] },
      name: 'Two', slug: 'two',
    });
    const twoAccount = accountIdOf(two);
    // 每条 Executor Session 有自己的账户：第二条从自己的起始资金开始，不继承第一条的现金/持仓。
    expect(twoAccount).not.toBe(oneAccount);
    expect(paperStateOf(await jsonOf(join(dirOf('two'), 'checkpoint.json')))).toMatchObject({ cash: 1000, positions: [], equity: 1000 });
    await runtime.startExecutorSession(two.id);
    expect(runtime.positions(twoAccount)).toEqual([]);

    // 重启后当前状态直接从 checkpoint 读回；不需要再重放成交。
    const restarted = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await restarted.recover();
    expect(restarted.positions(twoAccount)).toEqual([]);
    // one 已停止，带 executorSessionId 读它自己的账本（markPrice 也从 checkpoint 接回来了）。
    await expect(restarted.accountSummary(oneAccount, one.id)).resolves.toMatchObject({ cash: 950, positionsValue: 50 });

    expect(existsSync(join(root, 'paper.json'))).toBe(false);
  });

  it('keeps protective orders, approvals and the audit trail with the executorSession', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({
      strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 1000 }] },
      name: 'One', slug: 'one',
    });
    await runtime.startExecutorSession(executorSession.id);
    await buy(executorSession.id, accountIdOf(executorSession));
    await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 120, direction: 'above',
    });
    runtime.approvals.open({
      executorSessionId: executorSession.id,
      summary: 'wait for a human',
      order: { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.1, limitPrice: 100 },
    });
    // 审批落盘是事件回调里的旁路写，等它落地。
    await new Promise((resolve) => { setTimeout(resolve, 50); });

    expect(await jsonOf(join(dirOf('one'), 'protective-orders.json'))).toMatchObject({
      schemaVersion: 1,
      orders: [expect.objectContaining({ executorSessionId: executorSession.id })],
    });
    expect(await jsonOf(join(dirOf('one'), 'approvals.json'))).toMatchObject({
      schemaVersion: 1,
      entries: [expect.objectContaining({ executorSessionId: executorSession.id })],
    });

    // 审计按 Executor Session 落：Executor Session 自己的流水在 Executor Session 目录里，工作区那一份只有账户/策略事件。
    expect(await readFile(join(dirOf('one'), 'audit.jsonl'), 'utf8')).toContain('"type":"session.started"');
    const workspaceAudit = await readFile(join(root, 'audit.jsonl'), 'utf8').catch(() => '');
    expect(workspaceAudit).not.toContain('session.started');
    // inbox 仍然是一份完整轨迹。
    expect((await runtime.readAudit()).some((entry) => entry.type === 'session.started')).toBe(true);

    for (const name of ['paper.json', 'protective-orders.json', 'approvals.json', 'portfolios.json']) {
      expect(existsSync(join(root, name))).toBe(false);
    }
  });
});
