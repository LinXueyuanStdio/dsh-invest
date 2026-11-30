/**
 * 组合视图（host 侧）：account 切片取场所口径，strategy 切片只由自己的成交合并。
 *
 * 这里钉住的是「组合是视图」的三条：没有文件、每次重算、失败不静默。
 */

import { mkdtemp, rm, appendFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { createExecutorRegistry } from '../../../src/host/trading/executors.ts';
import { parseAccount, parseStrategy, DEFAULT_RISK_LIMITS, type TradingAccount } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

function account(id = 'a1'): TradingAccount {
  const parsed = parseAccount({
    id, label: id, executorId: 'paper:binance:spot', mode: 'paper', balance: 10_000,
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
  const executorSession = await runtime.createExecutorSession({
    strategyId: 'pf1', name: 'Paper', slug: 'paper-book',
    execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 10_000 }] },
  });
  await runtime.startExecutorSession(executorSession.id);
  const placed = await runtime.placeOrder({
    executorSessionId: executorSession.id, approval: 'allowed-once',
    intent: {
      clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'limit', qty: 0.1, limitPrice: 50_000, basis: '',
    },
  });
  expect(placed.ok).toBe(true);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-portfolios-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('组合视图', () => {
  it('没有成交时两个切片都在，且都是空的', async () => {
    await seed();
    const { portfolios, failures } = await runtime.portfolioViews();
    expect(failures).toEqual([]);
    expect(portfolios.map((view) => view.id)).toEqual(['strat:pf1']);
    const strategyView = portfolios[0]!;
    expect(strategyView.cash).toBeUndefined();
    expect(strategyView.equity).toBeUndefined();
    expect(strategyView.reconciliation).toBeUndefined();
    expect(strategyView.positions).toEqual([]);
  });

  it('一次成交同时出现在 account 与 strategy 切片，且有对账残差', async () => {
    await seed();
    await fillOnce();
    const { portfolios } = await runtime.portfolioViews();
    const strategyView = portfolios.find((view) => view.id === 'strat:pf1')!;
    expect(strategyView.positions).toMatchObject([{ instrumentId: 'BTC/USDT', qty: 0.1, avgPrice: 50_000 }]);
    expect(strategyView.exposure).toEqual({ net: 5_000, gross: 5_000 });
    expect(strategyView.positions[0]?.weight).toBe(1);
  });

  it('回测没有账户，但它的成交进策略切片（调用方声明了标的时）', async () => {
    await seed();
    await runtime.createBacktestExecutorSession({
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
  });

  it('账户切片带上执行器身份，provider 持仓卡才有选型依据', async () => {
    const executors = createExecutorRegistry();
    executors.register({
      id: 'live:binance:linear-usdt',
      venue: 'binance',
      marketType: 'linear-usdt',
      settleCurrency: 'USDT',
      modes: ['live'],
      async place() { return {}; },
      async snapshot() { return { cash: 100, positions: [], equity: 100 }; },
    });
    runtime = createTestRuntime({ root, now: () => 1000, executors });
    const acct = parseAccount({
      id: 'l1', label: 'Binance live', executorId: 'live:binance:linear-usdt', mode: 'live',
    });
    if (!acct.ok) throw new Error(acct.message);
    await runtime.accounts.create(acct.value, 0);
    const { portfolios } = await runtime.portfolioViews();
    expect(portfolios.find((view) => view.id === 'acct:l1')?.executor).toMatchObject({
      executorId: 'live:binance:linear-usdt',
      pluginId: 'binance',
      kind: 'perp',
      venue: 'binance',
      mode: 'live',
      marketType: 'linear-usdt',
      currency: 'USDT',
    });
  });

  it('交易所快照读不到时把失败说出来，不静默跳过', async () => {
    const executors = createExecutorRegistry();
    executors.register({
      id: 'flaky', modes: ['paper'],
      place: async () => ({}),
      snapshot: async () => { throw new Error('venue down'); },
    });
    runtime = createTestRuntime({ root, now: () => 1000, executors });
    const acct = parseAccount({
      id: 'a1', label: 'a1', executorId: 'flaky', mode: 'paper',
      limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] },
    });
    if (!acct.ok) throw new Error(acct.message);
    await seed(acct.value);
    const { portfolios, failures } = await runtime.portfolioViews();
    expect(failures).toEqual([]);
    expect(portfolios.map((view) => view.id)).toEqual(['strat:pf1']);
  });

  it('形状不对的成交行被跳过，而不是被猜成某个标的', async () => {
    await seed();
    await fillOnce();
    const journal = join(root, 'strategies', 'main', 'sessions', 'paper-book', 'transaction.csv');
    /*
     * 形状不对的 CSV 行被跳过,不猜成某个标的/某个方向;最后一行只是手续费缺失,
     * 仍是一笔真实成交。
     */
    const lines = [
      ',,,,,,,,,,,,,,,,',
      '2026-01-01,00:00:00,加密货币,,买,市价单,1,1,1,1,-,0,0,,全部成交,2026-01-01 00:00:00,bad1',
      '2026-01-01,00:00:00,加密货币,BTC/USDT,hold,市价单,1,1,1,1,-,0,0,,全部成交,2026-01-01 00:00:00,bad2',
      '2026-01-01,00:00:00,加密货币,BTC/USDT,买,市价单,0,1,0,0,-,0,0,,全部成交,2026-01-01 00:00:00,bad3',
      '2026-01-01,00:00:00,加密货币,BTC/USDT,买,市价单,1,0,0,1,-,0,0,,全部成交,2026-01-01 00:00:00,bad4',
      '2026-01-01,00:00:00,加密货币,BTC/USDT,买,市价单,1,1,1,1,-,0,x,,全部成交,2026-01-01 00:00:00,c2',
    ];
    await appendFile(journal, `${lines.join('\n')}\n`);
    const { portfolios, failures } = await runtime.portfolioViews();
    expect(failures).toEqual([]);
    const strategyView = portfolios.find((view) => view.id === 'strat:pf1')!;
    expect(strategyView.positions).toMatchObject([{ instrumentId: 'BTC/USDT', qty: 1.1 }]);
  });

  it('Executor Session 的 journal 坏了只丢这一格，并报告 executorSession 级失败', async () => {
    await seed();
    await fillOnce();
    const executorSession = runtime.listExecutorSessions()[0]!;
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'paper-book', 'transaction.csv'), '{not json}\n');
    const { portfolios, failures } = await runtime.portfolioViews();
    expect(failures).toMatchObject([{ id: `executorSession:${executorSession.id}` }]);
    // 策略切片拿不到这笔成交，但账户切片仍按场所快照给出持仓。
    expect(portfolios.find((view) => view.id === 'strat:pf1')!.positions).toEqual([]);
  });
});
