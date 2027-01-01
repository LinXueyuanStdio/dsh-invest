/**
 * 组合视图（host 侧）：account 切片取执行会话快照，strategy 切片只由自己的成交合并。
 *
 * 这里钉住的是「组合是视图」的三条：没有文件、每次重算、失败不静默。
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ExecutorProjection, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { createExecutorRegistry } from '../../../src/host/trading/executors.ts';
import { parseAccount, parseStrategy, DEFAULT_RISK_LIMITS, type TradingAccount } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

function account(id = 'a1'): TradingAccount {
  const parsed = parseAccount({
    id, label: id, executorId: 'paper:binance:spot', mode: 'paper', balance: 10_000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 1_000_000, maxDailyNotional: 1_000_000, maxPositionNotional: 1_000_000, symbolAllowlist: [{ venue: 'binance', ticker: 'BTC/USDT' }] },
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

async function seed(acct = account()): Promise<void> {
  await runtime.accounts.create(acct, 0);
  const strategy = parseStrategy({ id: 'pf1', name: '主策略', slug: 'main', riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: [{ venue: 'binance', ticker: 'BTC/USDT' }] } } });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.strategies.create(strategy.value, 0);
}


beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-portfolios-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('组合视图', () => {
  it('已经带场所的成交 id 原样保留，不被再拼一次', async () => {
    runtime = createTestRuntime({
      root,
      now: () => 1000,
      instrumentName: ({ venue, ticker }) => venue === 'ccxt.okx' && ticker === 'ETH/USDT' ? 'Ethereum' : undefined,
      executorSessions: async () => [{
        executorSessionId: 'es-2',
        strategyId: 'pf1',
        createdAt: 900,
        accounts: [{ accountId: 'paper:es-2:1', executorId: 'paper:binance:spot', mode: 'paper', venue: 'binance', equity: '110', initialCash: 100 }],
        positions: [],
        fills: [{
          accountId: 'paper:es-2:1', instrument: { venue: 'ccxt.okx', ticker: 'ETH/USDT' },
          side: 'buy' as const, qty: '1', price: '100', fee: '0', time: 950,
        }],
      }],
    });
    await seed();
    const { portfolios } = await runtime.portfolioViews();
    const strategy = portfolios.find((view) => view.id === 'strat:pf1')!;
    expect(strategy.positions.map((position) => position.instrument)).toEqual([{ venue: 'ccxt.okx', ticker: 'ETH/USDT', name: 'Ethereum' }]);
  });


  const accountId = 'l1';
  const executorId = 'live:test:stock';
  const instrument = { venue: 'test', market: 'stock', ticker: 'XYZ' };
  const live: ExecutorProjection = {
    executorSessionId: 'live', createdAt: 900,
    executors: [{ executorId, accountId, venue: 'test', marketType: 'stock', kind: 'stock', pluginId: 'example', mode: 'live', health: 'ok' }],
    accounts: [{ accountId, executorId, venue: 'test', mode: 'live', positionsComplete: true, equity: '100', cash: '80',
      observedAt: 970, realizedPnl: '4', unrealizedPnl: '2' }],
    positions: [{ accountId, instrument, qty: '2', avg: '9', mark: '10', notional: '20' }],
    reconcile: [{ accountId, instrument, status: 'drift', decision: 'halt', policyId: 'halt', driftId: 'd', seq: 2,
      diff: [{ field: 'qty', local: '1', external: '2' }] }],
    fills: [],
  };

  async function setup(views: ExecutorProjection[]) {
    const snapshot = vi.fn(async () => ({ cash: 100, positions: [] }));
    const executors = createExecutorRegistry();
    executors.register({ id: executorId, venue: 'test', marketType: 'stock', modes: ['live'], place: async () => ({}), snapshot });
    runtime = createTestRuntime({ root, executors, executorSessions: async () => views,
      instrumentName: instrument => instrument.market === 'stock' ? '示例' : undefined });
    const parsed = parseAccount({ id: accountId, label: 'Live', executorId, mode: 'live' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    return snapshot;
  }

  it('实盘资产和自选持仓只取常驻执行会话，保留账户、标的、对账与观测时间', async () => {
    const snapshot = await setup([live, { ...live, executorSessionId: 'paper-1', positions: [], createdAt: 999 }]);
    const result = await runtime.portfolioViews();
    expect(result.failures).toEqual([]);
    expect(result.portfolios).toMatchObject([{
      id: 'acct:l1', asOf: 970, equity: 100, cash: 80, realizedPnl: 4, unrealizedPnl: 2,
      executor: { executorId, marketType: 'stock', pluginId: 'example' },
      positions: [{ instrument: { ...instrument, name: '示例' }, qty: 2, weight: 0.2, markPrice: 10 }],
      reconciliation: [{ instrument, oursQty: 1, venueQty: 2, diffQty: 1 }],
    }, { id: 'strat:pf1', positions: [] }]);
    expect(snapshot).not.toHaveBeenCalled();
  });

  it('缺帧、持仓不全、估值缺失均报告失败，不把账户当作空仓', async () => {
    const views: ExecutorProjection[] = [];
    const snapshot = await setup(views);
    for (const view of [undefined, { ...live, accounts: [{ ...live.accounts[0]!, positionsComplete: false }] },
      { ...live, positions: [{ ...live.positions[0]!, mark: undefined }] }]) {
      if (view) views[0] = view;
      expect(await runtime.portfolioViews()).toMatchObject({ failures: [{ id: 'acct:l1' }], portfolios: [{ id: 'strat:pf1' }] });
    }
    expect(snapshot).not.toHaveBeenCalled();
  });

  it('跨会话按时间归因，只计该策略自身成交，NAV 同口径', async () => {
    const buy = { accountId, instrument, qty: '2', price: '7', side: 'buy', time: 910, source: 'session' } as const;
    const sell = { ...buy, qty: '1', price: '9', side: 'sell', time: 920 } as const;
    const session = { ...live, strategyId: 'pf1', accounts: [], positions: [], executorSessionId: 'a' };
    await setup([live, { ...session, fills: [sell, { ...buy, source: 'external' }] },
      { ...session, executorSessionId: 'b', fills: [buy, { ...sell, source: 'reconciled' }] },
      { ...session, executorSessionId: 'c', strategyId: 'other', fills: [buy] }]);
    expect(await runtime.portfolioViews('pf1')).toMatchObject({ portfolios: [{
      id: 'strat:pf1', positions: [{ qty: 1, avgPrice: 7, markPrice: 10 }], realizedPnl: 2, unrealizedPnl: 3,
    }] });
    expect((await runtime.strategyNav('pf1')).points.at(-1)).toMatchObject({ realizedPnl: 2 });
  });

  it('策略会话读取失败不返回虚假的零敞口', async () => {
    await setup([live, { ...live, executorSessionId: 'missing', strategyId: 'pf1', failed: true }]);
    expect(await runtime.portfolioViews('pf1')).toMatchObject({ failures: [{ id: 'strat:pf1' }], portfolios: [] });
    await expect(runtime.strategyNav('pf1')).rejects.toThrow('strategy-session-unavailable');
  });
});
