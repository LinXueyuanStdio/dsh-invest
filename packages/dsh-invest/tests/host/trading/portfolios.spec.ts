/**
 * 组合视图（host 侧）：account 切片取场所口径，strategy 切片只由自己的成交合并。
 *
 * 这里钉住的是「组合是视图」的三条：没有文件、每次重算、失败不静默。
 */

import { mkdtemp, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createExecutorRegistry } from '../../../src/host/trading/executors.ts';
import { parseAccount, parseStrategy, DEFAULT_RISK_LIMITS, type TradingAccount } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

function account(id = 'a1'): TradingAccount {
  const parsed = parseAccount({
    id, label: id, executorId: 'paper', mode: 'paper', balance: 10_000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 1_000_000, maxDailyNotional: 1_000_000, maxPositionNotional: 1_000_000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

async function seed(acct = account()): Promise<void> {
  await runtime.accounts.create(acct, 0);
  const strategy = parseStrategy({ id: 'pf1', name: '主策略', slug: 'main', riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } } });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.strategies.create(strategy.value, 0);
}

async function fillOnce(): Promise<void> {
  const run = await runtime.createRun({
    strategyId: 'pf1', name: 'Paper', slug: 'paper-book',
    execution: { kind: 'paper', accountId: 'a1' },
  });
  await runtime.startRun(run.id);
  const placed = await runtime.placeOrder({
    runId: run.id, approval: 'allowed-once',
    intent: {
      clientOrderId: 'c1', runId: run.id, accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'limit', qty: 0.1, limitPrice: 50_000, basis: '',
    },
  });
  expect(placed.ok).toBe(true);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-portfolios-'));
  runtime = createTradingRuntime({ root, now: () => 1000 });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('组合视图', () => {
  it('没有成交时两个切片都在，且都是空的', async () => {
    await seed();
    const { portfolios, failures } = await runtime.portfolioViews();
    expect(failures).toEqual([]);
    expect(portfolios.map((view) => view.id)).toEqual(['acct:a1', 'strat:pf1']);
    const accountView = portfolios[0]!;
    expect(accountView.cash).toBe(10_000);
    expect(accountView.exposure).toEqual({ net: 0, gross: 0 });
    expect(accountView.reconciliation).toEqual([]);
    const strategyView = portfolios[1]!;
    expect(strategyView.cash).toBeUndefined();
    expect(strategyView.equity).toBeUndefined();
    expect(strategyView.reconciliation).toBeUndefined();
    expect(strategyView.positions).toEqual([]);
  });

  it('一次成交同时出现在 account 与 strategy 切片，且有对账残差', async () => {
    await seed();
    await fillOnce();
    const { portfolios } = await runtime.portfolioViews();
    const accountView = portfolios.find((view) => view.id === 'acct:a1')!;
    expect(accountView.cash).toBe(5_000);
    expect(accountView.positions).toMatchObject([{ instrumentId: 'BTC/USDT', qty: 0.1, avgPrice: 50_000, markPrice: 50_000, weight: 0.5 }]);
    expect(accountView.exposure).toEqual({ net: 5_000, gross: 5_000 });
    expect(accountView.reconciliation).toEqual([{ instrumentId: 'BTC/USDT', oursQty: 0.1, venueQty: 0.1, diffQty: 0 }]);
    expect(accountView.realizedPnl).toBe(0);

    const strategyView = portfolios.find((view) => view.id === 'strat:pf1')!;
    expect(strategyView.positions).toMatchObject([{ instrumentId: 'BTC/USDT', qty: 0.1, avgPrice: 50_000 }]);
    expect(strategyView.exposure).toEqual({ net: 5_000, gross: 5_000 });
    expect(strategyView.positions[0]?.weight).toBe(1);
  });

  it('回测没有账户，但它的成交进策略切片（调用方声明了标的时）', async () => {
    await seed();
    await runtime.createBacktestRun({
      strategyId: 'pf1', name: 'Backtest', initialCash: 1_000, instrumentId: 'BTC/USDT',
      result: {
        engineId: 'test:engine', initialCash: 1_000, finalEquity: 1_100, pnl: 100, pnlPct: 10,
        maxDrawdownPct: 0, cost: { feeBps: 0, slippageBps: 0, fundingBps: 0, asOf: 1 },
        trades: [{ side: 'buy', time: 10, price: 100, qty: 1, fee: 0 }],
      },
      bars: [{ time: 10, open: 100, high: 100, low: 100, close: 100 }],
    });
    const { portfolios } = await runtime.portfolioViews();
    const strategyView = portfolios.find((view) => view.id === 'strat:pf1')!;
    expect(strategyView.positions).toMatchObject([{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100 }]);
    // sim:<runId> 不属于任何真实账户：account 切片没有这笔。
    expect(portfolios.find((view) => view.id === 'acct:a1')!.positions).toEqual([]);
  });

  it('交易所快照读不到时把失败说出来，不静默跳过', async () => {
    const executors = createExecutorRegistry();
    executors.register({
      id: 'flaky', modes: ['paper'],
      place: async () => ({}),
      snapshot: async () => { throw new Error('venue down'); },
    });
    runtime = createTradingRuntime({ root, now: () => 1000, executors });
    const acct = parseAccount({
      id: 'a1', label: 'a1', executorId: 'flaky', mode: 'paper',
      limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] },
    });
    if (!acct.ok) throw new Error(acct.message);
    await seed(acct.value);
    const { portfolios, failures } = await runtime.portfolioViews();
    expect(failures).toEqual([{ id: 'acct:a1', message: 'venue down' }]);
    expect(portfolios.map((view) => view.id)).toEqual(['strat:pf1']);
  });

  it('形状不对的成交行被跳过，而不是被猜成某个标的', async () => {
    await seed();
    await fillOnce();
    const journal = join(root, 'strategies', 'main', 'runs', 'paper-book', 'transactions.jsonl');
    const lines = [
      { type: 'fill', fill: null },
      { type: 'fill', fill: { instrumentId: '', side: 'buy', qty: 1, price: 1 } },
      { type: 'fill', fill: { instrumentId: 'BTC/USDT', side: 'hold', qty: 1, price: 1 } },
      { type: 'fill', fill: { instrumentId: 'BTC/USDT', side: 'buy', qty: 0, price: 1 } },
      { type: 'fill', fill: { instrumentId: 'BTC/USDT', side: 'buy', qty: 1, price: 0 } },
      { type: 'fill', fill: { instrumentId: 'BTC/USDT', side: 'buy', qty: 1, price: 1, feeNotional: 'x' } },
    ];
    await appendFile(journal, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    const { portfolios, failures } = await runtime.portfolioViews();
    expect(failures).toEqual([]);
    // 最后一行只是手续费缺失（按 0），仍然是一笔真实成交。
    const strategyView = portfolios.find((view) => view.id === 'strat:pf1')!;
    expect(strategyView.positions).toMatchObject([{ instrumentId: 'BTC/USDT', qty: 1.1 }]);
  });

  it('Run 的 journal 坏了只丢这一格，并报告 run 级失败', async () => {
    await seed();
    await fillOnce();
    const run = runtime.listRuns()[0]!;
    await appendFile(join(root, 'strategies', 'main', 'runs', 'paper-book', 'transactions.jsonl'), '{not json}\n');
    const { portfolios, failures } = await runtime.portfolioViews();
    expect(failures).toMatchObject([{ id: `run:${run.id}` }]);
    // 策略切片拿不到这笔成交，但账户切片仍按场所快照给出持仓。
    expect(portfolios.find((view) => view.id === 'strat:pf1')!.positions).toEqual([]);
    expect(portfolios.find((view) => view.id === 'acct:a1')!.positions).toHaveLength(1);
  });
});
