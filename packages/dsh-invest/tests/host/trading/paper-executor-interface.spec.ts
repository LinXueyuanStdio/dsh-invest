/**
 * 执行器持有 paper 账本时的核心接口行为。
 *
 * 微内核只认 `TradingExecutor`：插件 paper 执行器（例如 Binance 永续，带资金费）
 * 自己持有现金/持仓/模拟成交，核心不得再记第二本纸面账，也不得用成交重放去
 * 「恢复」它。这里用一个最小替身钉住这四条：
 *
 *   · 下单走执行器 `place`；
 *   · 快照按 `snapshotExecutorSession` 点名的 Executor Session 读；
 *   · checkpoint 不写核心的 `state`；
 *   · 重启恢复不触发核心的成交重放。
 * @module tests/host/trading/paper-executor-interface
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { createExecutorRegistry } from '../../../src/host/trading/executors.ts';
import type { ExecutorRegistry, TradingExecutor } from '../../../src/host/trading/executors.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parseStrategy,
  type HoldingView,
  type OrderFill,
  type TradingAccount,
} from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;
let executors: ExecutorRegistry;

const LIMITS = {
  ...DEFAULT_RISK_LIMITS,
  maxOrderNotional: 100_000,
  maxDailyNotional: 100_000,
  maxPositionNotional: 100_000,
  symbolAllowlist: ['BTC/USDT'],
};

const account: TradingAccount = (() => {
  const parsed = parseAccount({
    id: 'a1',
    label: 'plugin paper',
    executorId: 'paper:binance:usdm',
    mode: 'paper',
    balance: 1000,
    leverage: 5,
    defaultRiskRuleId: 'full-access',
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
})();

/**
 * 一个最小的「自己持有账本」的 paper 执行器。
 *
 * 只实现核心用到的面：place / snapshot / snapshotExecutorSession；资金费与保证金属于插件
 * 实现细节，这里刻意没有。
 */
function fakePaperExecutor(): TradingExecutor & { readonly snapshots: string[] } {
  const books = new Map<string, { cash: number; qty: number; avgPrice: number }>();
  const snapshots: string[] = [];
  const view = (executorSessionId: string): { cash: number; positions: readonly HoldingView[]; equity: number } => {
    const book = books.get(executorSessionId) ?? { cash: 1000, qty: 0, avgPrice: 0 };
    const positions: HoldingView[] = book.qty === 0 ? [] : [{
      instrumentId: 'BTC/USDT',
      qty: book.qty,
      avgPrice: book.avgPrice,
      markPrice: book.avgPrice,
      notional: Math.abs(book.qty) * book.avgPrice,
      leverage: 5,
    }];
    return { cash: book.cash, positions, equity: book.cash };
  };
  return {
    id: 'paper:binance:usdm',
    venue: 'binance',
    mode: 'paper',
    modes: ['paper'],
    market: 'perp',
    orderTypes: ['limit', 'market'],
    snapshots,
    async place(intent): Promise<OrderFill> {
      const book = books.get(intent.executorSessionId) ?? { cash: 1000, qty: 0, avgPrice: 0 };
      const price = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      const qty = intent.side === 'buy' ? intent.qty : -intent.qty;
      book.qty += qty;
      book.avgPrice = price;
      book.cash -= price * 0.0005;
      books.set(intent.executorSessionId, book);
      return {
        clientOrderId: intent.clientOrderId,
        accountId: intent.accountId,
        instrumentId: intent.instrumentId,
        side: intent.side,
        qty: intent.qty,
        price,
        notional: intent.qty * price,
        feeNotional: price * 0.0005,
        at: 1000,
      };
    },
    async snapshot(accountIdRun) {
      snapshots.push('account');
      return view('current');
    },
    async snapshotExecutorSession(_account, executorSessionId) {
      snapshots.push(executorSessionId);
      return view(executorSessionId);
    },
    probe: async () => ({ state: 'connected' }),
  } as TradingExecutor & { readonly snapshots: string[] };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-paper-executor-'));
  executors = createExecutorRegistry();
  executors.register(fakePaperExecutor());
  runtime = createTestRuntime({
    root,
    now: () => 1000,
    executors,
    // 核心若没有发现插件执行器，会按这张表补一个内置 paper；这里它必须发现。
    paperMarkets: () => [{ venue: 'binance', marketType: 'usdm' }],
  });
  await runtime.accounts.create(account, 0);
  const strategy = parseStrategy({ id: 'pf1', name: '主组合', slug: 'main', riskRuleId: 'full-access', riskRuleConfig: { limits: LIMITS } });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.strategies.create(strategy.value, 0);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe('执行器持有 paper 账本', () => {
  it('下单、快照都走执行器;checkpoint 不写核心纸面账', async () => {
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:usdm', initialCash: 1000 }] }, name: 'Plugin', slug: 'plugin' });
    await runtime.startExecutorSession(executorSession.id);
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: {
        clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT',
        side: 'buy', type: 'market', qty: 0.01, referencePrice: 60_000, basis: 'sig',
      },
    })).resolves.toMatchObject({ ok: true });

    const summary = await runtime.accountSummary('a1', executorSession.id);
    expect(summary).toMatchObject({ cash: 970, equity: 970 });
    // 账户快照也按「账户当前 Executor Session」问执行器，而不是用它的 `snapshot`（那是另一回事）。
    const fake = executors.get('paper:binance:usdm') as unknown as { snapshots: string[] };
    await runtime.accountSummary('a1');
    expect(fake.snapshots).toContain(executorSession.id);
    expect(fake.snapshots).not.toContain('account');

    const checkpoint = await runtime.readSnapshot(executorSession.id, 'checkpoint.json') as Record<string, unknown>;
    expect(checkpoint).not.toHaveProperty('state');
  });

  it('恢复时不再用核心的成交重放去造第二本账', async () => {
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:usdm', initialCash: 1000 }] }, name: 'Resume', slug: 'resume' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: {
        clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT',
        side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60_000, basis: 'sig',
      },
    });
    await runtime.stopExecutorSession(executorSession.id);

    const next = createTestRuntime({
      root,
      now: () => 2000,
      executors,
      paperMarkets: () => [{ venue: 'binance', marketType: 'usdm' }],
    });
    await next.recover();
    const checkpointPath = join(root, 'strategies', 'main', 'sessions', 'resume', 'checkpoint.json');
    const checkpoint = JSON.parse(await readFile(checkpointPath, 'utf8')) as Record<string, unknown>;
    expect(checkpoint).not.toHaveProperty('state');
    const summary = await next.accountSummary('a1', executorSession.id);
    expect(summary).toMatchObject({ cash: 970, equity: 970 });
  });
});
