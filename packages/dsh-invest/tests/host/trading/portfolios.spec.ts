/**
 * 资产页按账户和执行会话读快照；strategy.status 单独读取成交归因。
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
  it('没有成交时直接显示会话持仓，保留持仓的场所和名称', async () => {
    runtime = createTestRuntime({
      root,
      now: () => 1000,
      instrumentName: ({ venue, ticker }) => venue === 'ccxt.okx' && ticker === 'ETH/USDT' ? 'Ethereum' : undefined,
      executorSessions: async () => [{
        executorSessionId: 'es-2',
        strategyId: 'pf1',
        createdAt: 900,
        accounts: [{ accountId: 'paper:es-2:1', executorId: 'paper:binance:spot', mode: 'paper', venue: 'binance', positionsComplete: true }],
        positions: [{
          accountId: 'paper:es-2:1', instrument: { venue: 'ccxt.okx', ticker: 'ETH/USDT' },
          qty: '1', avg: '100', mark: '110',
        }],
        fills: [],
      }],
    });
    await seed();
    const { portfolios } = await runtime.portfolioViews();
    const strategy = portfolios.find((view) => view.id === 'strat:pf1:es-2')!;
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

  function perpSession(id: string, leverage = 5): ExecutorProjection {
    const ref = { venue: 'test', ticker: 'BTC/USDT', market: 'linear-usdt' };
    return {
      executorSessionId: id, strategyId: 'pf1', createdAt: 1000,
      accounts: [{ accountId: id, executorId: 'paper:perp', venue: 'test', mode: 'paper', leverage, marginMode: 'cross' }],
      positions: [{ accountId: id, instrument: ref, qty: '-2', avg: '90', mark: '100', margin: '42', liquidationPrice: '124' }],
      fills: [{ accountId: id, instrument: ref, side: 'sell', qty: '2', price: '90', source: 'session' }],
    };
  }

  it('同策略逐会话显示快照，不抵消反向仓位，也不让重复成交或对账前的成交重建空仓', async () => {
    const own = perpSession('a');
    const account = { ...own.accounts[0]!, positionsComplete: true, observedAt: 1200, realizedPnl: '7' };
    const short = { ...own, title: '趋势', accounts: [account], fills: [] };
    const long = { ...short, executorSessionId: 'b', positions: [{ ...own.positions[0]!, qty: '2', avg: '80', mark: '95' }] };
    const flat = { ...short, executorSessionId: 'c', positions: [], fills: [...own.fills, ...own.fills] };
    const views: ExecutorProjection[] = [short, long, flat];
    await setup(views);
    const read = async () => (await runtime.portfolioViews()).portfolios.filter(p => p.scope.kind === 'strategy');
    expect(await read()).toMatchObject([
      { id: 'strat:pf1:a', scope: { strategyId: 'pf1', executorSessionId: 'a' }, sessionTitle: '趋势', asOf: 1200,
        positions: [{ qty: -2, avgPrice: 90, markPrice: 100, notional: -200, weight: -1, leverage: 5, margin: 42, liquidationPrice: 124 }],
        exposure: { net: -200, gross: 200 }, realizedPnl: 7, unrealizedPnl: -20 },
      { id: 'strat:pf1:b', positions: [{ qty: 2, avgPrice: 80, markPrice: 95, weight: 1 }] },
      { id: 'strat:pf1:c', positions: [], exposure: { net: 0, gross: 0 } },
    ]);
    views[0] = { ...short, accounts: [{ ...account, positionsComplete: false }] };
    views[1] = { ...long, failed: true };
    expect((await read()).map(p => p.id)).toEqual(['strat:pf1:c']);
    expect((await runtime.portfolioViews()).failures.map(f => f.id)).toEqual(expect.arrayContaining(['strat:pf1:a', 'strat:pf1:b']));
  });

  it('策略仓位只取本会话、本账户、同市场的风险字段，持仓设置优先', async () => {
    const own = perpSession('a');
    const row = own.positions[0]!;
    const other = { ...row, leverage: 99, margin: '888' };
    await setup([{
      ...own, positions: [
        { ...other, accountId: 'another' },
        { ...other, instrument: { ...row.instrument, market: 'linear-usdc' } },
        { ...row, leverage: 10, marginMode: 'isolated', margin: '23' },
      ],
    }, { ...perpSession('a'), executorSessionId: 'other', strategyId: 'pf2' }]);
    expect(await runtime.portfolioViews('pf1')).toMatchObject({ portfolios: [{ positions: [{
      qty: -2, leverage: 10, marginMode: 'isolated', margin: 23, liquidationPrice: 124,
    }] }] });
  });

  it('同向策略持仓累加保证金，杠杆和模式只保留一致值，强平价不能跨仓借用', async () => {
    const views = [perpSession('a'), perpSession('b')];
    await setup(views);
    const read = async () => (await runtime.portfolioViews('pf1')).portfolios[0]!.positions[0]!;
    const combined = await read();
    expect(combined).toMatchObject({ qty: -4, leverage: 5, marginMode: 'cross', margin: 84 });
    expect(combined.liquidationPrice).toBeUndefined();
    views[1] = perpSession('b', 10);
    const mixed = await read();
    expect(mixed.leverage).toBeUndefined();
    expect(mixed.margin).toBe(84);
  });

  it('账户仓位含外部成交时只用自身杠杆估算，不能套用整个持仓的保证金或强平价', async () => {
    const own = perpSession('a');
    await setup([{ ...own, positions: [{ ...own.positions[0]!, qty: '-5', margin: '120' }] }]);
    const row = (await runtime.portfolioViews('pf1')).portfolios[0]!.positions[0]!;
    expect(row).toMatchObject({ qty: -2, leverage: 5, marginMode: 'cross' });
    expect(row.margin).toBeUndefined();
    expect(row.liquidationPrice).toBeUndefined();
  });

  it('币本位策略按合约面值和标记价估算保证金，缺面值时不编造', async () => {
    const own = perpSession('a', 4);
    const ref = { venue: 'test', ticker: 'BTC/USD', market: 'inverse-btc' };
    const row = { accountId: 'a', instrument: ref, qty: '-2', avg: '40000', mark: '50000' };
    const views: ExecutorProjection[] = [{
      ...own, positions: [{ ...row, notional: '200' }],
      fills: [{ ...own.fills[0]!, instrument: ref, price: '40000' }],
    }];
    await setup(views);
    const read = async () => (await runtime.portfolioViews('pf1')).portfolios[0]!.positions[0]!;
    const held = await read();
    expect(held).toMatchObject({ qty: -2, leverage: 4, notional: -200, margin: 0.001 });
    expect(held.unrealizedPnl).toBeCloseTo(-0.001, 9);
    views[0] = { ...views[0]!, positions: [row] };
    expect((await read()).margin).toBeUndefined();
  });

  it('无快照时保留永续账户明确设置的杠杆，双向对冲不拼出一份保证金', async () => {
    const own = perpSession('a');
    const views: ExecutorProjection[] = [{ ...own, positions: [] }];
    await setup(views);
    const read = async () => (await runtime.portfolioViews('pf1')).portfolios[0]!.positions[0]!;
    expect(await read()).toMatchObject({ leverage: 5, marginMode: 'cross' });
    const opposite = perpSession('b');
    views.push({ ...opposite, fills: [{ ...opposite.fills[0]!, side: 'buy', qty: '1' }],
      positions: [{ ...opposite.positions[0]!, qty: '1' }] });
    const net = await read();
    expect(net.qty).toBe(-1);
    expect(net.margin).toBeUndefined();
    expect(net.leverage).toBeUndefined();
  });

  it('模拟强平从策略移除已平持仓，不计其他会话的外部成交', async () => {
    const own = perpSession('a');
    const close = { ...own.fills[0]!, mode: 'paper', executorId: 'paper:perp', source: 'external' as const,
      side: 'buy' as const, price: '120', fee: '1', fillId: 'liq:paper:perp:a:BTC/USDT:1:fill' };
    await setup([{ ...own, positions: [], fills: [...own.fills, close, { ...close, fillId: 'liq:paper:perp:b:BTC/USDT:1:fill' }] }]);
    expect(await runtime.portfolioViews('pf1')).toMatchObject({ portfolios: [{ positions: [], realizedPnl: -61 }] });
  });

  it('策略会话读取失败不返回虚假的零敞口', async () => {
    await setup([live, { ...live, executorSessionId: 'missing', strategyId: 'pf1', failed: true }]);
    expect(await runtime.portfolioViews('pf1')).toMatchObject({ failures: [{ id: 'strat:pf1' }], portfolios: [] });
    await expect(runtime.strategyNav('pf1')).rejects.toThrow('strategy-session-unavailable');
  });
});
