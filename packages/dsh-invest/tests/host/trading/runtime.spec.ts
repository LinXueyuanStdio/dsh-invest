import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { createRiskRuleRegistry } from '../../../src/host/trading/risk.ts';
import { createFileStore } from '../../../src/host/trading/file-store.ts';
import type { Signal } from '../../../src/shared/trading/index.ts';
import {
  DEFAULT_RISK_LIMITS,
  orderPrice,
  parseAccount,
  parseStrategy,
  type RiskRuleConfig,
  type TradingAccount,
} from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

const TEST_LIMITS = { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] };

/** 外部账户的最小快照:测试用的假执行器没有真实venue,但不能退到 paper 的 10_000。 */
const SNAPSHOT = async () => ({ cash: 10_000, positions: [] });

function account(id = 'a1', mode: TradingAccount['mode'] = 'paper', balance = 1000): TradingAccount {
  const parsed = parseAccount({
    id, label: id, executorId: mode === 'paper' ? 'paper:binance:spot' : 'hyperliquid', mode, balance, defaultRiskRuleId: 'full-access',
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

async function seedInto(target: TradingRuntime, acct = account(), config: RiskRuleConfig = { limits: TEST_LIMITS }): Promise<void> {
  await target.accounts.create(acct, 0);
  // 账户不是策略的属性:策略只带自己的决策配置,账户由 Executor Session 的 execution 绑定。
  const strategy = parseStrategy({ id: 'pf1', name: '主组合', slug: 'main', riskRuleId: 'full-access', riskRuleConfig: config });
  if (!strategy.ok) throw new Error(strategy.message);
  await target.strategies.create(strategy.value, 0);
}

function external(id: string, executorId: string, mode: TradingAccount['mode'] = 'testnet'): TradingAccount {
  const parsed = parseAccount({ ...account(id, mode), executorId });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

async function seed(acct = account(), config: RiskRuleConfig = { limits: TEST_LIMITS }): Promise<void> {
  await seedInto(runtime, acct, config);
}

/** 把 checkpoint 的当前状态拿掉，模拟升级前写下的旧 checkpoint。 */
async function dropCheckpointState(slug: string): Promise<void> {
  const path = join(root, 'strategies', 'main', 'sessions', slug, 'checkpoint.json');
  const checkpoint = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  delete checkpoint['state'];
  await writeFile(path, `${JSON.stringify(checkpoint)}\n`);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-runtime-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe('trading runtime', () => {

  it('按 venue × marketType 注册 paper 执行器', () => {
    const local = createTestRuntime({
      root,
      now: () => 1000,
      paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }, { venue: 'tencent', marketType: 'stock' }, { venue: 'binance', marketType: 'spot' }],
    });
    const ids = local.executors.list().map((executor) => executor.id);
    expect(ids).toEqual(expect.arrayContaining(['paper:binance:spot', 'paper:tencent:stock']));
    expect(ids).not.toContain('paper');
    expect(local.executors.get('paper:binance:spot')?.venue).toBe('binance');
    expect(local.executors.get('paper:tencent:stock')?.modes).toEqual(['paper']);
  });

  it('ccxt paper id 带实现层，不与 native paper 混淆', () => {
    const local = createTestRuntime({
      root,
      now: () => 1000,
      paperMarkets: () => [
        { venue: 'bybit', marketType: 'linear-usdt', implementation: 'ccxt' },
        { venue: 'binance', marketType: 'usdm' },
      ],
    });
    expect(local.executors.get('paper:ccxt:bybit:linear-usdt')?.mode).toBe('paper');
    expect(local.executors.get('paper:binance:usdm')?.mode).toBe('paper');
    expect(local.executors.get('paper:bybit:linear-usdt')).toBeUndefined();
  });

  it('paper 市价用历史 bar 收盘价，缺数据拒绝成交', async () => {
    const historical = createTestRuntime({
      root,
      now: () => 1000,
      paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      paperBar: async (venue, marketType, instrumentId) => (venue === 'binance' && marketType === 'spot' && instrumentId === 'BTC/USDT'
        ? { at: 900, open: 100, high: 120, low: 90, close: 110 }
        : undefined),
    });
    await seedInto(historical, account(), { limits: { ...TEST_LIMITS, symbolAllowlist: ['BTC/USDT', 'ETH/USDT'] } });
    const executorSession = await historical.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Historical', slug: 'historical' });
    await historical.startExecutorSession(executorSession.id);
    await expect(historical.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'h1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 1, referencePrice: 100, basis: '' },
    })).resolves.toMatchObject({ ok: true });
    expect((await historical.readJournal(executorSession.id, 'transactions')).records[0]).toMatchObject({ intent: { referencePrice: 110 } });
    await expect(historical.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'h2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'ETH/USDT', side: 'buy', type: 'market', qty: 1, referencePrice: 100, basis: '' },
    })).resolves.toMatchObject({ ok: false, message: 'history-not-installed' });
  });

  it('creates a paper executor session with its own files and current state in the checkpoint', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'BTC 突破', slug: 'btc-breakout' });
    expect(executorSession.status).toBe('created');
    const dir = join(root, 'strategies', 'main', 'sessions', 'btc-breakout');
    expect((await readdir(dir)).sort()).toEqual([
      'README.md', 'audit.jsonl', 'checkpoint.json', 'events.jsonl', 'position.csv', 'result.json', 'session.log', 'transaction.csv',
    ]);
    const checkpoint = await runtime.readSnapshot(executorSession.id, 'checkpoint.json');
    expect(checkpoint).toMatchObject({
      status: 'created',
      riskRuleId: 'full-access',
      state: { accounts: [{ accountId: 'a1', state: { cash: 1000, positions: [], positionsValue: 0, equity: 1000 } }] },
    });
    expect(checkpoint).not.toHaveProperty('positions');
    expect(checkpoint).not.toHaveProperty('orders');
  });

  it('accepts an account without a balance and a executorSession without a slug', async () => {
    const parsed = parseAccount({
      id: 'a1', label: 'a1', executorId: 'paper:binance:spot', mode: 'paper',
      limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
    });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 10_000 }] }, name: 'No Slug' });
    expect(executorSession.slug).toBe('no-slug');
    await runtime.startExecutorSession(executorSession.id);
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: true });
    await expect(runtime.accountSummary('a1')).resolves.toMatchObject({ cash: 9400, equity: 10000, pnl: 0 });
    await expect(runtime.accountSummary('missing')).rejects.toThrow('account-not-found');
  });

  it('非 paper 账户缺执行器时失败,不拿 paper 的 10_000 充当真实权益', async () => {
    await runtime.accounts.create(external('live1', 'missing-executor', 'live'), 0);
    await expect(runtime.accountSummary('live1')).rejects.toThrow(/executor-missing/);
    await expect(runtime.accountPositions('live1')).rejects.toThrow(/executor-missing/);
  });

  it('enforces position and daily limits with live paper exposure', async () => {
    await seed(account(), { limits: { ...TEST_LIMITS, maxPositionNotional: 600, maxDailyOrders: 10 } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'limit', slug: 'limit' });
    await runtime.startExecutorSession(executorSession.id);
    const buy = (id: string) => runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: id, executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await expect(buy('c1')).resolves.toMatchObject({ ok: true });
    await expect(buy('c2')).resolves.toMatchObject({ ok: false, code: 'max-position-notional' });
  });

  it('enforces the rule config snapshot and refuses an empty allowlist', async () => {
    await seed();
    const capped = await runtime.createExecutorSession({
      strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'strategy cap', slug: 'strategy-cap',
      riskRuleConfig: { limits: { ...TEST_LIMITS, maxOrderNotional: 500 } },
    });
    await runtime.startExecutorSession(capped.id);
    const place = (executorSessionId: string, id: string, limitPrice: number, instrumentId = 'BTC/USDT') => runtime.placeOrder({
      executorSessionId, approval: 'allowed-once',
      intent: { clientOrderId: id, executorSessionId, accountId: 'a1', instrumentId, side: 'buy', type: 'limit', qty: 0.01, limitPrice, basis: '' },
    });
    await expect(place(capped.id, 'cap-1', 60000)).resolves.toMatchObject({ ok: false, code: 'max-order-notional' });
    await expect(place(capped.id, 'cap-2', 40000)).resolves.toMatchObject({ ok: true });

    await runtime.stopExecutorSession(capped.id);
    const open = await runtime.createExecutorSession({
      strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'empty allowlist', slug: 'empty-allowlist',
      riskRuleConfig: { limits: { ...TEST_LIMITS, symbolAllowlist: [] } },
    });
    await runtime.startExecutorSession(open.id);
    await expect(place(open.id, 'open-1', 60000)).resolves.toMatchObject({ ok: false, code: 'symbol-not-allowed' });
  });

  it('does not reprice executor-owned paper from runtime marks', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'mark', slug: 'mark' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 60000, at: 1 });
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    const before = await runtime.readSnapshot(executorSession.id, 'result.json') as { metrics: { equity: number; pnl: number } };
    expect(before.metrics).toMatchObject({ equity: 1000, pnl: 0 });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 66000, at: 2 });
    const after = await runtime.readSnapshot(executorSession.id, 'result.json') as { metrics: { equity: number; pnl: number; exposurePct: number } };
    // 账本归执行器时，定价由执行器（湖的 bar）负责；运行时的 observePrice 不再
    // 直接改它的现金/持仓估值。
    expect(after.metrics.equity).toBe(1000);
    expect(after.metrics.pnl).toBe(0);
  });

  it('rejects a reduce-only order without a position', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'reduce', slug: 'reduce' });
    await runtime.startExecutorSession(executorSession.id);
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '', reduceOnly: true },
    })).resolves.toMatchObject({ ok: false, code: 'reduce-only-no-position' });
  });

  it('denies new orders after the drawdown limit', async () => {
    await seed(account(), { limits: { ...TEST_LIMITS, maxDrawdownPct: 1, maxDailyLoss: 1000, maxPositionNotional: 100000 } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'drawdown', slug: 'drawdown' });
    await runtime.startExecutorSession(executorSession.id);
    const buy = (id: string) => runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: id, executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 60000, at: 1 });
    await expect(buy('c1')).resolves.toMatchObject({ ok: true });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 50000, at: 2 });
    await expect(buy('c2')).resolves.toMatchObject({ ok: false, code: 'max-drawdown' });
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c3', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', type: 'limit', qty: 0.01, limitPrice: 50000, basis: '', reduceOnly: true },
    })).resolves.toMatchObject({ ok: true });
  });

  it('uses the day-start equity for the daily loss limit', async () => {
    let clock = Date.UTC(2026, 0, 1, 12);
    const local = createTestRuntime({ root, now: () => clock, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await seedInto(local, account(), { limits: { ...TEST_LIMITS, maxDailyLoss: 50, maxDrawdownPct: 100, maxDailyOrders: 10, maxPositionNotional: 100000 } });
    const executorSession = await local.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'daily', slug: 'daily' });
    await local.startExecutorSession(executorSession.id);
    await local.observePrice({ instrumentId: 'BTC/USDT', price: 60000, at: clock });
    await local.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    clock += 24 * 60 * 60 * 1000;
    await local.observePrice({ instrumentId: 'BTC/USDT', price: 50000, at: clock });
    await expect(local.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 50000, basis: '' },
    })).resolves.toMatchObject({ ok: false, code: 'max-daily-loss' });
  });

  it('denies new orders after consecutive losing closes', async () => {
    await seed(account(), { limits: { ...TEST_LIMITS, pauseAfterConsecutiveLosses: 1, maxDrawdownPct: 100, maxDailyLoss: 1000 } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'streak', slug: 'streak' });
    await runtime.startExecutorSession(executorSession.id);
    const place = (id: string, side: 'buy' | 'sell') => runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: id, executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side, type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 60000, at: 1 });
    await expect(place('c1', 'buy')).resolves.toMatchObject({ ok: true });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 50000, at: 2 });
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', type: 'limit', qty: 0.01, limitPrice: 50000, basis: '' },
    })).resolves.toMatchObject({ ok: true });
    await expect(place('c3', 'buy')).resolves.toMatchObject({ ok: false, code: 'consecutive-losses' });
  });

  it('reports a winning close in the win rate', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'win', slug: 'win' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 60000, at: 1 });
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 66000, at: 2 });
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', type: 'limit', qty: 0.01, limitPrice: 66000, basis: '' },
    });
    const report = await runtime.readSnapshot(executorSession.id, 'result.json') as { metrics: { winRate: number; trades: number } };
    expect(report.metrics).toMatchObject({ winRate: 100, trades: 2 });
  });
  it('keeps a partial position open after a losing close', async () => {
    await seed(account(), { limits: { ...TEST_LIMITS, maxDrawdownPct: 100, maxDailyLoss: 1000 } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'partial', slug: 'partial' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 60000, at: 1 });
    const place = (id: string, side: 'buy' | 'sell', qty: number) => runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: id, executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side, type: 'limit', qty, limitPrice: side === 'buy' ? 60000 : 50000, basis: '' },
    });
    await expect(place('c1', 'buy', 0.01)).resolves.toMatchObject({ ok: true });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 50000, at: 2 });
    await expect(place('c2', 'sell', 0.005)).resolves.toMatchObject({ ok: true });
    expect(runtime.positions('a1')[0]?.qty).toBe(0.005);
  });

  it('enforces the daily order count', async () => {
    await seed(account(), { limits: { ...TEST_LIMITS, maxDailyOrders: 1, maxPositionNotional: 100000, maxDailyNotional: 100000 } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'orders', slug: 'orders' });
    await runtime.startExecutorSession(executorSession.id);
    const buy = (id: string) => runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: id, executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await expect(buy('c1')).resolves.toMatchObject({ ok: true });
    await expect(buy('c2')).resolves.toMatchObject({ ok: false, code: 'max-daily-orders' });
  });

  it('enforces the daily notional cap', async () => {
    await seed(account(), { limits: { ...TEST_LIMITS, maxDailyOrders: 10, maxPositionNotional: 100000, maxDailyNotional: 600 } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'notional', slug: 'notional' });
    await runtime.startExecutorSession(executorSession.id);
    const buy = (id: string) => runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: id, executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await expect(buy('c1')).resolves.toMatchObject({ ok: true });
    await expect(buy('c2')).resolves.toMatchObject({ ok: false, code: 'max-daily-notional' });
  });

  it('starts a paper executorSession, places an order, pauses and stops', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'BTC 突破', slug: 'btc-breakout' });
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'early', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: false, code: 'session-not-running' });
    await expect(runtime.reconcileExecutorSession(executorSession.id)).resolves.toEqual({ ok: true });
    expect((await runtime.readAudit()).some((entry) => entry.type === 'session.reconciled')).toBe(true);
    await expect(runtime.startExecutorSession(executorSession.id)).resolves.toMatchObject({ status: 'running' });
    const result = await runtime.placeOrder({
      executorSessionId: executorSession.id,
      approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: 'sig' },
    });
    expect(result).toMatchObject({ ok: true });
    expect(runtime.positions('a1')).toHaveLength(1);
    const journal = await runtime.readJournal(executorSession.id, 'transactions');
    expect(journal.records.map((record) => record.type)).toEqual(['intent', 'fill']);
    const report = await runtime.readSnapshot(executorSession.id, 'result.json') as { metrics: { trades: number; equity: number; exposurePct: number } };
    expect(report.metrics.trades).toBe(1);
    expect(report.metrics.equity).toBe(1000);
    expect(report.metrics.exposurePct).toBe(60);
    await expect(runtime.pauseExecutorSession(executorSession.id)).resolves.toMatchObject({ status: 'paused' });
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: 'sig' },
    })).resolves.toMatchObject({ ok: false, code: 'session-not-running' });
    await expect(runtime.stopExecutorSession(executorSession.id)).resolves.toMatchObject({ status: 'stopped' });
    expect((await runtime.readAudit()).map((entry) => entry.type)).toEqual(expect.arrayContaining(['session.started', 'session.paused', 'session.stopped']));
  });

  /*
   * 启动失败的 Executor Session 停在 `created`,而 createExecutorSession 的 session-active 检查按「未 stopped」判:
   * 没有这条停止通道,一次被拒绝的实盘启动就会把这个账户永久占住。
   */
  it('stops a created executorSession and frees the account', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'stuck', slug: 'stuck' });
    await expect(runtime.stopExecutorSession(executorSession.id)).resolves.toMatchObject({ status: 'stopped' });
    await expect(runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'next', slug: 'next' })).resolves.toMatchObject({ status: 'created' });
    // 停掉之后不能再启动。
    await expect(runtime.startExecutorSession(executorSession.id)).rejects.toThrow('session-not-startable');
    expect((await runtime.readAudit()).map((entry) => entry.type)).toContain('session.stopped');
  });

  it('restores paper positions and cash after a host restart', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'paper', slug: 'paper' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    expect(runtime.positions('a1')[0]).toMatchObject({ qty: 0.01 });
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.positions('a1')[0]).toMatchObject({ qty: 0.01, avgPrice: 60000 });
    await expect(next.removeAccount('a1')).rejects.toThrow('session-active');
    await next.startExecutorSession(executorSession.id);
    const duplicate = await next.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    expect(duplicate).toMatchObject({ ok: true, duplicate: true });
    expect((await next.readJournal(executorSession.id, 'transactions')).records).toHaveLength(2);
    await next.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await next.stopExecutorSession(executorSession.id);
    await expect(next.removeAccount('a1')).resolves.toBeDefined();
    expect(next.positions('a1')).toEqual([]);
  });

  it('does not replay executor-owned paper state from journals', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'rebuild', slug: 'rebuild' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', type: 'limit', qty: 0.004, limitPrice: 50000, basis: '' },
    });
    await dropCheckpointState('rebuild');
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    // checkpoint 没有 state 时不拿成交重放去造第二本账；执行器自己没状态就是空仓。
    expect(next.positions('a1')).toEqual([]);
  });

  it('replays a flat account from journals when the checkpoint has no state', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'flat', slug: 'flat' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.005, limitPrice: 60000, basis: '' },
    });
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.005, limitPrice: 60000, basis: '' },
    });
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c3', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await dropCheckpointState('flat');
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.positions('a1')).toEqual([]);
  });

  it('rejects a corrupt paper state in the checkpoint', async () => {
    await seed();
    await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'corrupt', slug: 'corrupt' });
    const path = join(root, 'strategies', 'main', 'sessions', 'corrupt', 'checkpoint.json');
    const checkpoint = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    checkpoint['state'] = { accounts: [{ accountId: 'a1', state: { cash: 'bad', positions: [] } }] };
    await writeFile(path, `${JSON.stringify(checkpoint)}\n`);
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await expect(next.recover()).rejects.toThrow('paper-corrupt');
  });

  it('recovers executorSessions after a host restart and marks running as interrupted', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await runtime.startExecutorSession(executorSession.id);
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.listExecutorSessions()).toHaveLength(1);
    expect(next.status(executorSession.id).status).toBe('interrupted');
    // 重启后原操作者会话已经不在了:清空它,别把 Executor Session 锁在一个不存在的会话上。
    expect(next.status(executorSession.id).sessionId).toBe('');
    // 谁 resume 谁成为操作者。
    await expect(next.startExecutorSession(executorSession.id, undefined, undefined, 's-new')).resolves.toMatchObject({ status: 'running', sessionId: 's-new' });
    await next.pauseExecutorSession(executorSession.id);
    const third = createTestRuntime({ root, now: () => 3000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await third.recover();
    expect(third.status(executorSession.id).status).toBe('paused');
    await third.recover();
    expect(third.listExecutorSessions()).toHaveLength(1);
  });

  it('stops an interrupted executorSession so the account is usable again', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await runtime.startExecutorSession(executorSession.id);
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.status(executorSession.id).status).toBe('interrupted');
    // 未 stopped 的 Executor Session 占着账户:interrupted 若不能 stop,这条账户就再也开不出新 Executor Session。
    await expect(next.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'two', slug: 'two' })).rejects.toThrow('session-active');
    await expect(next.stopExecutorSession(executorSession.id)).resolves.toMatchObject({ status: 'stopped' });
    await expect(next.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'two', slug: 'two' })).resolves.toMatchObject({ status: 'created' });
  });

  it('backfills strategyId for legacy executorSession checkpoints, and skips executorSessions whose strategy is gone', async () => {
    await seed();
    const legacyDir = join(root, 'strategies', 'main', 'sessions', 'legacy');
    await mkdir(legacyDir, { recursive: true });
    await writeFile(join(legacyDir, 'checkpoint.json'), JSON.stringify({
      schemaVersion: 1, executorSessionId: 'run_legacy', slug: 'legacy', name: 'legacy',
      execution: { kind: 'backtest', initialCash: 1000 }, sessionId: '',
      status: 'stopped', riskRuleId: 'full-access', createdAt: 1,
    }));
    const orphanDir = join(root, 'strategies', 'ghost', 'sessions', 'orphan');
    await mkdir(orphanDir, { recursive: true });
    await writeFile(join(orphanDir, 'checkpoint.json'), JSON.stringify({
      schemaVersion: 1, executorSessionId: 'run_orphan', slug: 'orphan', name: 'orphan',
      execution: { kind: 'backtest', initialCash: 1000 }, sessionId: '',
      status: 'stopped', riskRuleId: 'full-access', createdAt: 1,
    }));
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.listExecutorSessions().map((executorSession) => executorSession.id)).toEqual(['run_legacy']);
    expect(next.status('run_legacy').strategyId).toBe('pf1');
  });

  it('rethrows non-ENOENT filesystem errors during recovery', async () => {
    await writeFile(join(root, 'strategies'), 'not a directory', 'utf8');
    await expect(createTestRuntime({ root, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] }).recover()).rejects.toThrow();
    const second = join(root, 'second');
    await mkdir(join(second, 'strategies', 'main', 'sessions', 'bad'), { recursive: true });
    await mkdir(join(second, 'strategies', 'main', 'sessions', 'bad', 'checkpoint.json'), { recursive: true });
    await expect(createTestRuntime({ root: second, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] }).recover()).rejects.toThrow();
    // 旧布局 sessions/ 下有一个普通文件:它不是策略目录,跳过而不是让启动失败。
    const third = join(root, 'third');
    await mkdir(join(third, 'sessions'), { recursive: true });
    await writeFile(join(third, 'sessions', 'stray.txt'), 'not a directory', 'utf8');
    await expect(createTestRuntime({ paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }], root: third }).recover()).resolves.toBeUndefined();
  });

  it('falls back to the account limits for a checkpoint without a risk snapshot', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'No snapshot', slug: 'no-snapshot' });
    const snapshot = await runtime.readSnapshot(executorSession.id, 'checkpoint.json') as Record<string, unknown>;
    // 旧版本 checkpoint 没有 riskLimitsSnapshot:那一份的生效上限就是账户自己的上限。
    const { riskLimitsSnapshot: _dropped, ...without } = snapshot;
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'no-snapshot', 'checkpoint.json'), `${JSON.stringify(without)}\n`);

    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    await next.startExecutorSession(executorSession.id);
    await expect(next.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'legacy-c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: true });
  });

  it('drops malformed marks instead of losing the whole NAV series', async () => {
    // mark 源由装配侧注入(行情缓存);坏条目在这里被逐条丢掉,而不是让整条曲线消失。
    const withMarks = createTestRuntime({
      root,
      paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      marks: async () => [
        { at: Number.NaN, price: 1 },
        { at: 1, price: 0 },
        { at: 5, price: 100 },
      ],
    });
    await seedInto(withMarks);
    const executorSession = await withMarks.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Nav', slug: 'nav' });
    await withMarks.startExecutorSession(executorSession.id);
    await withMarks.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'nav-c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 100, basis: '' },
    });
    const { points } = await withMarks.strategyNav('pf1');
    // 坏 mark(NaN / 非正价)被丢掉,合法那条留下;成交点也还在(时间取真实时钟)。
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ at: 5, net: 0, unrealizedPnl: 0 });
  });

  it('skips a executorSession whose journal is corrupt instead of failing the whole series', async () => {
    await seed();
    const good = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Good', slug: 'good' });
    await runtime.startExecutorSession(good.id);
    await runtime.placeOrder({
      executorSessionId: good.id, approval: 'allowed-once',
      intent: { clientOrderId: 'good-c1', executorSessionId: good.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 100, basis: '' },
    });
    // 第二个账户上放一条**坏 journal** 的 Executor Session:读取它会抛,序列只该丢这一条。
    await runtime.accounts.create(account('a2'), 1);
    const bad = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a2', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Bad', slug: 'bad' });
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'bad', 'transaction.csv'), '{not a csv header}\n', 'utf8');
    const { points } = await runtime.strategyNav('pf1');
    expect(points.map((point) => point.at)).toEqual([1000]);
    expect(bad.id).toBeTruthy();
  });

  it('no longer writes a marks.jsonl into the workspace', async () => {
    await seed();
    await expect(runtime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1 })).resolves.toBeDefined();
    // mark 历史归行情缓存(按源/标的/周期分文件的 parquet),工作区根目录不再多一个文件。
    expect(existsSync(join(root, 'marks.jsonl'))).toBe(false);
  });

  it('degrades to a fill-only NAV series when the mark source throws', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Nav', slug: 'nav' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'nav-fill', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 100, basis: '' },
    });
    const warned: string[] = [];
    const broken = createTestRuntime({
      root,
      paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      marks: async () => { throw new Error('cache-down'); },
      warn: (message) => warned.push(message),
    });
    await broken.recover();
    const { points } = await broken.strategyNav('pf1');
    // 读不到 mark:只剩成交点,而不是让整条序列失败、也不是拿假价格补齐。
    expect(points.map((point) => point.at)).toEqual([1000]);
    expect(warned.join('\n')).toContain('cache-down');
    expect(executorSession.id).toBeTruthy();
  });

  it('replaces the allocation table only when ids and shares are valid', async () => {
    await seed();
    const valid = { strategyId: 'pf1', accountId: 'a1', instrumentId: 'BTC/USDT', share: 0.6 };
    await expect(runtime.allocations.read()).resolves.toEqual({ items: [], revision: 0 });
    await expect(runtime.replaceAllocations([valid], 0)).resolves.toMatchObject({ revision: 1, items: [valid] });
    await expect(runtime.allocations.read()).resolves.toMatchObject({ revision: 1, items: [valid] });

    // 未知策略/账户、坏份额、重复与超额都整体拒绝；失败不改变已落盘的表。
    for (const bad of [
      [{ ...valid, strategyId: 'missing' }],
      [{ ...valid, accountId: 'missing' }],
      [{ ...valid, share: 0 }],
      [valid, valid],
      [valid, { ...valid, strategyId: 'pf1', share: 0.5 }],
    ]) {
      await expect(runtime.replaceAllocations(bad, 1)).rejects.toThrow();
    }
    await expect(runtime.allocations.read()).resolves.toMatchObject({ revision: 1, items: [valid] });
  });

  it('derives a strategy NAV series from fills and sampled marks', async () => {
    let clock = 1000;
    const samples: { at: number; price: number }[] = [];
    const timed = createTestRuntime({ root, now: () => clock, marks: async () => samples, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await timed.accounts.create(account(), 0);
    const parsed = parseStrategy({ id: 'pf1', name: 'NAV', slug: 'main', riskRuleConfig: { limits: TEST_LIMITS } });
    if (!parsed.ok) throw new Error(parsed.message);
    await timed.strategies.create(parsed.value, 0);
    const executorSession = await timed.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'NAV Executor Session' });
    await timed.startExecutorSession(executorSession.id);

    clock = 10_000;
    await timed.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'nav-c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 100, basis: '' },
    });
    clock = 20_000;
    // mark 由行情缓存提供(这里直接给样本);运行时不再自己采样落盘。
    samples.push({ at: 20_000, price: 110 });
    clock = 30_000;
    await timed.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'nav-c2', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', type: 'limit', qty: 1, limitPrice: 120, basis: '' },
    });

    const { points } = await timed.strategyNav('pf1');
    expect(points.map((point) => point.at)).toEqual([10_000, 20_000, 30_000]);
    expect(points[0]).toMatchObject({ net: 100, gross: 100, realizedPnl: 0, unrealizedPnl: 0 });
    // mark 110:持仓 1 @100 → 未实现 +10。
    expect(points[1]).toMatchObject({ net: 110, unrealizedPnl: 10 });
    // 平仓 @120:已实现 +20,持仓归零。
    expect(points[2]).toMatchObject({ net: 0, gross: 0, realizedPnl: 20, unrealizedPnl: 0 });

    // 范围过滤与未知策略。
    expect((await timed.strategyNav('pf1', { from: 20_000 })).points.map((point) => point.at)).toEqual([20_000, 30_000]);
    await expect(timed.strategyNav('missing')).rejects.toThrow('strategy-not-found');
  });

  it('recovers an empty workspace and skips executorSessions without a checkpoint', async () => {
    await expect(createTestRuntime({ root, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] }).recover()).resolves.toBeUndefined();
    await mkdir(join(root, 'strategies', 'main', 'sessions', 'empty'), { recursive: true });
    const next = createTestRuntime({ root, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await expect(next.recover()).resolves.toBeUndefined();
    expect(next.listExecutorSessions()).toEqual([]);
  });

  it('rejects a corrupt checkpoint and a non-object checkpoint', async () => {
    await mkdir(join(root, 'strategies', 'main', 'sessions', 'bad'), { recursive: true });
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'bad', 'checkpoint.json'), '{ bad', 'utf8');
    await expect(createTestRuntime({ root, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] }).recover()).rejects.toThrow('session-corrupt');
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'bad', 'checkpoint.json'), 'null', 'utf8');
    await expect(createTestRuntime({ root, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] }).recover()).rejects.toThrow('session-corrupt');
  });

  it('emits signals through admission and keeps an audit trail', async () => {
    await seed();
    const delivered: string[] = [];
    const rt = createTestRuntime({
      root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      wakeup: () => ({
        status: () => 'idle',
        async deliver(_sessionId, _route, signal) { delivered.push(signal.id); return true; },
      }),
    });
    const executorSession = await rt.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one', sessionId: 's1' });
    await rt.attachStrategy('pf1', 's1');
    await rt.startExecutorSession(executorSession.id);
    const signal: Signal = {
      id: 'sig1', executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'bar.close', at: 1000,
      pointer: { fromSeq: 1, toSeq: 2 }, digest: 'close', dedupeKey: 'k', cooldownMs: 0, severity: 'attention',
    };
    await expect(rt.emitSignal(signal)).resolves.toMatchObject({ delivery: 'delivered', effectiveRoute: 'followup' });
    expect(delivered).toEqual(['sig1']);
    expect((await rt.readJournal(executorSession.id, 'events')).records.some((record) => record.type === 'signal')).toBe(true);
    expect((await rt.readJournal(executorSession.id, 'audit')).records.some((record) => record.type === 'admission')).toBe(true);
    const absent = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await expect(absent.emitSignal({ ...signal, id: 'sig2' })).resolves.toMatchObject({ delivery: 'queued', reason: 'agent_absent' });
  });

  it('emits fill and rejection signals after an order', async () => {
    await seed();
    const kinds: string[] = [];
    const rt = createTestRuntime({
      root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      wakeup: () => ({ status: () => 'idle', async deliver(_s, _r, signal) { kinds.push(signal.kind); return true; } }),
    });
    const executorSession = await rt.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one', sessionId: 's1' });
    await rt.startExecutorSession(executorSession.id);
    await rt.attachStrategy('pf1', 's1');
    const order = { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy' as const, type: 'limit' as const, qty: 0.01, limitPrice: 60000, basis: '' };
    await expect(rt.placeOrder({ executorSessionId: executorSession.id, intent: order, approval: 'allowed-once' })).resolves.toMatchObject({ ok: true });
    await expect(rt.placeOrder({ executorSessionId: executorSession.id, intent: { ...order, clientOrderId: 'c2', qty: 10 }, approval: 'allowed-once' })).resolves.toMatchObject({ ok: false });
    await expect(rt.placeOrder({ executorSessionId: executorSession.id, intent: { ...order, clientOrderId: 'c3' }, approval: 'allowed-once', dryRun: true })).resolves.toMatchObject({ ok: true });
    expect(kinds).toContain('order.fill');
    expect(kinds).toContain('order.rejected');
  });

  it('挂单不冒充成交：受理为挂单不发 order.fill', async () => {
    const delivered: string[] = [];
    const rt = createTestRuntime({
      root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      wakeup: () => ({ status: () => 'idle', async deliver(_s, _r, signal) { delivered.push(signal.kind); return true; } }),
    });
    rt.executors.register({
      snapshot: SNAPSHOT,
      id: 'restsim', modes: ['testnet'], market: 'perp',
      async place(intent) {
        return {
          resting: true, clientOrderId: intent.clientOrderId, accountId: intent.accountId,
          instrumentId: intent.instrumentId, side: intent.side, type: 'limit' as const,
          qty: intent.qty, price: 60000, filledQty: 0, createdAt: 1000,
        };
      },
    });
    const account = parseAccount({ ...external('r1', 'restsim'), defaultRiskRuleId: 'full-access' });
    if (!account.ok) throw new Error(account.message);
    await rt.accounts.create(account.value, 0);
    const strategy = parseStrategy({ id: 'pf-rest', name: 'rest', slug: 'rest', riskRuleId: 'full-access', riskRuleConfig: { limits: TEST_LIMITS } });
    if (!strategy.ok) throw new Error(strategy.message);
    await rt.strategies.create(strategy.value, 0);
    const executorSession = await rt.createExecutorSession({ strategyId: 'pf-rest', execution: { kind: 'testnet', accountId: 'r1' }, name: 'rest', slug: 'rest-session' });
    await rt.startExecutorSession(executorSession.id);

    await expect(rt.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: true, order: { resting: true } });
    expect(delivered).not.toContain('order.fill');
  });

  it('同一原因反复被拒只叫醒一次（按原因合并，不按订单号）', async () => {
    await seed();
    const delivered: string[] = [];
    const rt = createTestRuntime({
      root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      wakeup: () => ({
        status: () => 'idle',
        async deliver(_sessionId, _route, signal) { delivered.push(signal.digest); return true; },
      }),
    });
    const executorSession = await rt.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one', sessionId: 's1' });
    await rt.attachStrategy('pf1', 's1');
    await rt.startExecutorSession(executorSession.id);
    const order = { executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy' as const, type: 'limit' as const, qty: 10, limitPrice: 60000, basis: '' };
    await expect(rt.placeOrder({ executorSessionId: executorSession.id, intent: { ...order, clientOrderId: 'c1' }, approval: 'allowed-once' })).resolves.toMatchObject({ ok: false });
    await expect(rt.placeOrder({ executorSessionId: executorSession.id, intent: { ...order, clientOrderId: 'c2' }, approval: 'allowed-once' })).resolves.toMatchObject({ ok: false });
    // 两次都是同一个原因（超额），窗口内只该有一条通知：按 coid 去重会让每条都叫一次。
    expect(delivered.filter((digest) => digest.startsWith('rejected'))).toHaveLength(1);
  });

  it('observes prices through triggers and only fires for running executorSessions', async () => {
    await seed();
    const delivered: string[] = [];
    const rt = createTestRuntime({
      root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      wakeup: () => ({ status: () => 'idle', async deliver(_s, _r, signal) { delivered.push(signal.id); return true; } }),
    });
    const executorSession = await rt.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one', sessionId: 's1' });
    await expect(rt.addTrigger({
      id: 't1', executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'price.cross',
      threshold: 100, direction: 'above', cooldownMs: 0,
    })).resolves.toMatchObject({ id: 't1' });
    expect(rt.listTriggers(executorSession.id)).toHaveLength(1);
    await expect(rt.observePrice({ instrumentId: 'BTC/USDT', price: 99, at: 1 })).resolves.toEqual([]);
    await rt.attachStrategy('pf1', 's1');
    await rt.startExecutorSession(executorSession.id);
    const acks = await rt.observePrice({ instrumentId: 'BTC/USDT', price: 101, at: 2 });
    expect(acks).toHaveLength(1);
    expect(acks[0]).toMatchObject({ delivery: 'delivered', effectiveRoute: 'steer' });
    expect(delivered).toHaveLength(1);
    await rt.detachStrategy('pf1');
    await rt.observePrice({ instrumentId: 'BTC/USDT', price: 99, at: 3 });
    const detachedAcks = await rt.observePrice({ instrumentId: 'BTC/USDT', price: 101, at: 4 });
    expect(detachedAcks).toHaveLength(1);
    expect(detachedAcks[0]).not.toMatchObject({ delivery: 'delivered' });
    expect(delivered).toHaveLength(1);
    await expect(rt.removeTrigger('t1')).resolves.toBe(true);
    await expect(rt.addTrigger({ id: 't2', executorSessionId: 'missing', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 1, direction: 'above', cooldownMs: 0 })).rejects.toThrow('session-not-found');
  });

  it('persists triggers across a restart', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await runtime.addTrigger({ id: 't1', executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above', cooldownMs: 0 });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 99, at: 1 });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 101, at: 2 });
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.listTriggers(executorSession.id)).toMatchObject([{ id: 't1', threshold: 100 }]);
    expect((await runtime.readAudit()).some((entry) => entry.type === 'trigger.added')).toBe(true);
    expect(next.listTriggerStates(executorSession.id)).toMatchObject([{ id: 't1', fireCount: 1, lastFiredAt: 2, recentFires: [2] }]);
    await next.removeTrigger('t1');
    expect((await next.readAudit()).some((entry) => entry.type === 'trigger.removed')).toBe(true);
    const third = createTestRuntime({ root, now: () => 3000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await third.recover();
    expect(third.listTriggers(executorSession.id)).toEqual([]);
    await expect(third.removeTrigger('missing')).resolves.toBe(false);
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'one', 'triggers.json'), '{bad');
    await expect(createTestRuntime({ root, now: () => 4000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] }).recover()).rejects.toThrow();
  });

  it('recovers a trigger file without state fields', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'legacy', slug: 'legacy' });
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'legacy', 'triggers.json'), JSON.stringify({
      schemaVersion: 1,
      triggers: [{ id: 't1', executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above', cooldownMs: 0 }],
    }));
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.listTriggers(executorSession.id)).toHaveLength(1);
    expect(next.listTriggerStates(executorSession.id)).toEqual([{ id: 't1', fireCount: 0 }]);
  });

  it('persists pending approvals across a restart', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'appr', slug: 'appr' });
    const pending = runtime.approvals.open({ executorSessionId: executorSession.id, summary: 'buy BTC', order: { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 2 } });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    const restarted = createTestRuntime({ root, now: () => 3000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await restarted.recover();
    expect(restarted.approvals.list()).toEqual([expect.objectContaining({ id: pending.id, status: 'pending' })]);
  });

  it('rejects restarting a running executorSession, lists executorSessions and reads the log', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await runtime.startExecutorSession(executorSession.id);
    await expect(runtime.startExecutorSession(executorSession.id)).rejects.toThrow('session-not-startable');
    expect(runtime.listExecutorSessions()).toHaveLength(1);
    await expect(runtime.readLog(executorSession.id)).resolves.toContain('session.started');
  });

  it('tests a paper account and records the probe', async () => {
    await seed();
    await expect(runtime.testAccount('a1')).resolves.toMatchObject({ ok: true, state: 'connected' });
    expect((await runtime.accounts.read()).items[0]?.state).toBe('connected');
    expect((await runtime.readAudit()).some((entry) => entry.type === 'account.tested')).toBe(true);
    await expect(runtime.testAccount('missing')).resolves.toMatchObject({ ok: false, code: 'account-not-found' });
  });

  it('reports missing and failing executor probes', async () => {
    await seed();
    const custom = parseAccount({ ...account(), id: 'a2', executorId: 'custom' });
    if (!custom.ok) throw new Error(custom.message);
    await runtime.accounts.create(custom.value, 1);
    await expect(runtime.testAccount('a2')).resolves.toMatchObject({ ok: false, code: 'executor-missing' });
    runtime.executors.register({ id: 'custom', modes: ['paper'], async place() { return {}; }, async probe() { throw new Error('offline'); } });
    await expect(runtime.testAccount('a2')).resolves.toMatchObject({ ok: false, code: 'probe-failed' });
    runtime.executors.register({ id: 'silent', modes: ['paper'], async place() { return {}; } });
    const silent = parseAccount({ ...account(), id: 'a3', executorId: 'silent' });
    if (!silent.ok) throw new Error(silent.message);
    await runtime.accounts.create(silent.value, 2);
    await expect(runtime.testAccount('a3')).resolves.toMatchObject({ ok: false, code: 'probe-unsupported' });
  });


  it('reports missing strategy and invalid paper execution', async () => {
    await seed();
    await expect(runtime.createExecutorSession({
      strategyId: 'missing',
      execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 1000 }] },
      name: 'x',
    })).rejects.toThrow('strategy-not-found');
    await expect(runtime.createExecutorSession({
      strategyId: 'pf1',
      execution: { kind: 'paper' } as never,
      name: 'x',
    })).rejects.toThrow('accounts-required');
  });

  it('removes an idle account and audits it without touching strategies', async () => {
    await seed();
    await expect(runtime.readAudit()).resolves.toEqual([]);
    await expect(runtime.removeAccount('a1')).resolves.toMatchObject({ revision: expect.any(Number) });
    expect((await runtime.accounts.read()).items).toHaveLength(0);
    // 删账户不改策略:它们之间没有边,策略里也没有 accountIds 可以更新。
    const strategies = (await runtime.strategies.read()).items;
    expect(strategies).toHaveLength(1);
    expect(strategies[0] !== undefined && Object.hasOwn(strategies[0], 'accountIds')).toBe(false);
    expect((await runtime.readAudit()).some((entry) => entry.type === 'account.removed')).toBe(true);
    const store = createFileStore({ root });
    await store.append('audit.jsonl', '{bad}\n{"type":"kept"}\n');
    expect((await runtime.readAudit()).map((entry) => entry.type)).toContain('kept');
    await expect(runtime.removeAccount('a1')).rejects.toThrow('account-not-found');
  });

  it('refuses to remove an account with an active executorSession or open position', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await expect(runtime.removeAccount('a1')).rejects.toThrow('session-active');
    await runtime.startExecutorSession(executorSession.id);
    await runtime.attachStrategy('pf1', '');
    const order = { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy' as const, type: 'limit' as const, qty: 0.01, limitPrice: 60000, basis: '' };
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: order, approval: 'allowed-once' });
    await runtime.stopExecutorSession(executorSession.id);
    await expect(runtime.removeAccount('a1')).rejects.toThrow('position-open');
  });

  it('removes an empty strategy and audits it even when the strategy file is absent', async () => {
    // seed 直接写集合存储:没有经过 createStrategy,所以也没有默认 strategy.md。
    await seed();
    await expect(runtime.removeStrategy('pf1', 1)).resolves.toMatchObject({ revision: 2 });
    expect((await runtime.strategies.read()).items).toHaveLength(0);
    expect((await runtime.readAudit()).some((entry) => entry.type === 'strategy.removed')).toBe(true);
    await expect(runtime.removeStrategy('pf1', 2)).rejects.toThrow('strategy-not-found');
  });

  it('removes the strategy document with the strategy and refuses strategies with executorSessions', async () => {
    await seed();
    await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await expect(runtime.removeStrategy('pf1', 1)).rejects.toThrow('strategy-has-sessions');

    const temp = parseStrategy({ id: 'pf2', name: 'Temp', slug: 'temp' });
    if (!temp.ok) throw new Error(temp.message);
    const created = await runtime.createStrategy(temp.value, 1);
    const store = createFileStore({ root });
    await expect(store.readText('strategies/temp/strategy.md')).resolves.toContain('# Temp');
    await expect(runtime.removeStrategy('pf2', created.revision)).resolves.toMatchObject({ revision: created.revision + 1 });
    // 文档跟着实体一起消失:否则同 slug 再建会读到上一份正文。
    await expect(store.readText('strategies/temp/strategy.md')).rejects.toThrow();
    // 删除后 revision 已经前进,用旧值再来一次就是 stale。
    await expect(runtime.removeStrategy('pf1', created.revision)).rejects.toThrow('stale-revision');
  });

  it('compensates the strategy when its strategy document cannot be created', async () => {
    const pf = parseStrategy({ id: 'pf9', name: 'P9', slug: 'nine' });
    if (!pf.ok) throw new Error(pf.message);
    // 把目标文件先占成目录:ensureStrategyDocument 的读取会抛 EISDIR,创建必须回滚。
    await mkdir(join(root, 'strategies', 'nine', 'strategy.md'), { recursive: true });
    await expect(runtime.createStrategy(pf.value, 0)).rejects.toThrow();
    expect((await runtime.strategies.read()).items).toEqual([]);
    expect((await runtime.readAudit()).some((entry) => entry.type === 'strategy.created')).toBe(false);
  });

  it('rethrows the document failure even when the compensation delete also fails', async () => {
    const pf = parseStrategy({ id: 'pf9', name: 'P9', slug: 'nine' });
    if (!pf.ok) throw new Error(pf.message);
    await mkdir(join(root, 'strategies', 'nine', 'strategy.md'), { recursive: true });
    // 补偿本身失败时不能把原始错误换成「删除失败」;实体仍在是已知的坏结果。
    const remove = vi.spyOn(runtime.strategies, 'remove').mockRejectedValueOnce(new Error('compensation down'));
    await expect(runtime.createStrategy(pf.value, 0)).rejects.toThrow();
    expect(remove).toHaveBeenCalledWith('pf9', 1);
    expect((await runtime.strategies.read()).items).toHaveLength(1);
  });

  it('does not fail create or remove when the audit append is unwritable (M2)', async () => {
    // audit.jsonl 被占成目录:旁路审计写入必然失败,但 create/remove 仍然成立。
    await mkdir(join(root, 'audit.jsonl'), { recursive: true });
    const pf = parseStrategy({ id: 'pf9', name: 'P9', slug: 'nine' });
    if (!pf.ok) throw new Error(pf.message);
    const created = await runtime.createStrategy(pf.value, 0);
    expect(created.revision).toBe(1);
    expect((await runtime.strategies.read()).items).toHaveLength(1);
    // 删除成功就是成功:审计写不进去不能被报成回滚失败。
    await expect(runtime.removeStrategy('pf9', created.revision)).resolves.toMatchObject({ revision: 2 });
    expect((await runtime.strategies.read()).items).toHaveLength(0);
  });

  it('audits account and strategy creation', async () => {
    const acc = parseAccount({ ...account(), id: 'a9' });
    if (!acc.ok) throw new Error(acc.message);
    await runtime.createAccount(acc.value, 0);
    const pf = parseStrategy({ id: 'pf9', name: 'P9', slug: 'nine' });
    if (!pf.ok) throw new Error(pf.message);
    await runtime.createStrategy(pf.value, 0);
    const types = (await runtime.readAudit()).map((entry) => entry.type);
    expect(types).toEqual(expect.arrayContaining(['account.created', 'strategy.created']));
  });

  it('updates an account risk mode and limits, rejecting unknown ids', async () => {
    await seed();
    await expect(runtime.updateAccount('a1', { defaultRiskRuleId: 'human-approval' })).resolves.toMatchObject({ value: { defaultRiskRuleId: 'human-approval' } });
    expect((await runtime.accounts.read()).items[0]?.defaultRiskRuleId).toBe('human-approval');
    expect((await runtime.readAudit()).some((entry) => entry.type === 'account.updated')).toBe(true);
    await expect(runtime.updateAccount('missing', { label: 'x' })).rejects.toThrow('account-not-found');
  });

  /*
   * 旧的「策略挂账户 / 设活动账户」动作已删除:账户只由 Executor Session 的 execution 绑定。
   * 这里钉住替代它们的两条不变量 —— 回测不占账户,同一账户不能有两条未停止的
   * 实盘类 Executor Session。
   */
  it('runs a backtest beside an active executor session but not two live-class executor sessions on one account', async () => {
    await seed();
    const paper = await runtime.createExecutorSession({
      strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'paper', slug: 'paper',
    });
    const backtest = await runtime.createBacktestExecutorSession({
      strategyId: 'pf1', name: 'sim', initialCash: 1000, bars: [],
      result: {
        engineId: 'builtin:simple', initialCash: 1000, finalEquity: 1000, pnl: 0, pnlPct: 0,
        maxDrawdownPct: 0, trades: [], cost: { feeBps: 0, slippageBps: 0, fundingBps: 0, asOf: 1000 },
      },
    });
    expect(backtest.executorSession.execution).toEqual({ kind: 'backtest', initialCash: 1000, engineId: 'builtin:simple' });
    // 回测没有账户,不参与 session-active 检查。
    expect(runtime.listExecutorSessions().map((item) => item.id)).toEqual([paper.id, backtest.executorSession.id]);
    await expect(runtime.createExecutorSession({
      strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'second', slug: 'second',
    })).rejects.toThrow('session-active');
  });

  it('attaches and detaches a strategy session', async () => {
    await seed();
    await expect(runtime.attachStrategy('pf1', 's1')).resolves.toMatchObject({ value: { attachedSessionId: 's1' } });
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBe('s1');
    await expect(runtime.attachStrategy('pf1', 's1')).resolves.toMatchObject({ value: { attachedSessionId: 's1' } });
    await expect(runtime.attachStrategy('pf1', 's2')).rejects.toThrow('strategy-in-use');
    await expect(runtime.detachStrategy('pf1')).resolves.toMatchObject({ revision: expect.any(Number) });
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBeUndefined();
    expect((await runtime.readAudit()).map((entry) => entry.type)).toEqual(expect.arrayContaining(['strategy.attached', 'strategy.detached']));
    await expect(runtime.attachStrategy('missing', 's1')).rejects.toThrow('strategy-not-found');
    await expect(runtime.detachStrategy('missing')).rejects.toThrow('strategy-not-found');
  });

  it('requires the executorSession strategy to be attached to its session before ordering', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one', sessionId: 's1' });
    await runtime.startExecutorSession(executorSession.id);
    const order = { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy' as const, type: 'limit' as const, qty: 0.01, limitPrice: 60000, basis: '' };
    await expect(runtime.placeOrder({ executorSessionId: executorSession.id, intent: order, approval: 'allowed-once' })).resolves.toMatchObject({ ok: false, code: 'strategy-unattached' });
    await runtime.attachStrategy('pf1', 's1');
    await expect(runtime.placeOrder({ executorSessionId: executorSession.id, intent: order, approval: 'allowed-once' })).resolves.toMatchObject({ ok: true });
  });

  it('latches and resets the kill switch with an audit trail', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.setKillSwitch(executorSession.id, true);
    const order = { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy' as const, type: 'limit' as const, qty: 0.01, limitPrice: 60000, basis: '' };
    await expect(runtime.placeOrder({ executorSessionId: executorSession.id, intent: order, approval: 'allowed-once' })).resolves.toMatchObject({ ok: false, code: 'kill-switch' });
    expect((await runtime.readJournal(executorSession.id, 'audit')).records.some((record) => record.type === 'session.kill_switch')).toBe(true);
    expect((await runtime.readAudit()).some((entry) => entry.type === 'session.kill_switch')).toBe(true);
    const restarted = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await restarted.recover();
    expect(restarted.status(executorSession.id).killSwitch).toBe(true);
    await restarted.startExecutorSession(executorSession.id);
    await expect(restarted.placeOrder({ executorSessionId: executorSession.id, intent: order, approval: 'allowed-once' })).resolves.toMatchObject({ ok: false, code: 'kill-switch' });
    await runtime.setKillSwitch(executorSession.id, false);
    await expect(runtime.placeOrder({ executorSessionId: executorSession.id, intent: order, approval: 'allowed-once' })).resolves.toMatchObject({ ok: true });
    await expect(runtime.setKillSwitch('missing', true)).rejects.toThrow('session-not-found');
  });

  it('refuses to create a paper executorSession whose executor is missing', async () => {
    await seed();
    await expect(runtime.createExecutorSession({
      strategyId: 'pf1',
      execution: { kind: 'paper', accounts: [{ executorId: 'paper:missing', initialCash: 1000 }] },
      name: 'two', slug: 'two',
    })).rejects.toThrow('executor-missing');
  });

  it('runs a plugin risk rule selected by the strategy', async () => {
    await seed();
    const registry = createRiskRuleRegistry();
    registry.register({ id: 'test:deny', evaluate: () => ({ decision: 'deny' as const, code: 'plugin-deny', detail: 'nope' }) });
    const rt = createTestRuntime({ root, now: () => 1000, riskRules: registry, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    const selected = parseStrategy({ id: 'pf2', name: 'Selected', slug: 'selected', riskRuleId: 'test:deny' });
    if (!selected.ok) throw new Error(selected.message);
    await rt.strategies.create(selected.value, 1);
    const executorSession = await rt.createExecutorSession({ strategyId: 'pf2', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await rt.startExecutorSession(executorSession.id);
    const order = { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy' as const, type: 'limit' as const, qty: 0.01, limitPrice: 60000, basis: '' };
    await expect(rt.placeOrder({ executorSessionId: executorSession.id, intent: order, approval: 'allowed-once' })).resolves.toMatchObject({ ok: false, code: 'plugin-deny' });
  });

  it('rejects a second unfinished executor session on the same account', async () => {
    await seed();
    await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'one', slug: 'one' });
    await expect(runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'two', slug: 'two' })).rejects.toThrow('session-active');
  });

  it('reports a missing strategy when placing an order', async () => {
    await seed();
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'gone', slug: 'gone' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.strategies.remove('pf1', 1);
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: false, code: 'strategy-not-found' });
  });

  it('refuses to remove an external account with open positions', async () => {
    runtime.executors.register({
      id: 'simpos', modes: ['testnet'],
      async place() { return {}; },
      async snapshot() { return { cash: 100, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 10, markPrice: 10, notional: 10 }] }; },
    });
    const external = parseAccount({ ...account(), id: 'simpos1', executorId: 'simpos', mode: 'testnet' });
    if (!external.ok) throw new Error(external.message);
    await runtime.accounts.create(external.value, 0);
    await expect(runtime.removeAccount('simpos1')).rejects.toThrow('position-open');
  });

  it('allows removing an account when positions cannot be read, with an audit note', async () => {
    runtime.executors.register({
      id: 'simbad', modes: ['testnet'],
      async place() { return {}; },
      async snapshot() { throw new Error('offline'); },
    });
    const external = parseAccount({ ...account(), id: 'simbad1', executorId: 'simbad', mode: 'testnet' });
    if (!external.ok) throw new Error(external.message);
    await runtime.accounts.create(external.value, 0);
    await expect(runtime.removeAccount('simbad1')).resolves.toMatchObject({ revision: expect.any(Number) });
    expect((await runtime.readAudit()).some((entry) => entry.type === 'account.removed' && entry.unverified === true)).toBe(true);
  });

  it('uses an executor snapshot for external account views', async () => {
    runtime.executors.register({
      id: 'sim', modes: ['testnet', 'live'],
      async place() { return {}; },
      async snapshot() { return { cash: 5000, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 90, markPrice: 100, notional: 100 }] }; },
      async openOrders() { return [{ id: 'o1' }]; },
      async cancel() { return true; },
      async reconcile() { return { ok: true }; },
    });
    await seed(external('sim1', 'sim'), { limits: { ...TEST_LIMITS, maxPositionNotional: 150 } });
    await expect(runtime.accountSummary('sim1')).resolves.toMatchObject({ cash: 5000, positionsValue: 100, equity: 5100 });
    await expect(runtime.accountPositions('sim1')).resolves.toMatchObject([{ instrumentId: 'BTC/USDT', notional: 100 }]);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: false, code: 'max-position-notional' });
    await expect(runtime.openOrders(executorSession.id)).resolves.toEqual([{ clientOrderId: 'o1', filledQty: 0, status: 'venue' }]);
    await expect(runtime.cancelOrder(executorSession.id, 'o1')).resolves.toBe(true);
    await expect(runtime.reconcileExecutorSession(executorSession.id)).resolves.toEqual({ ok: true });
    await expect(runtime.openOrders(executorSession.id)).resolves.toEqual([{ clientOrderId: 'o1', filledQty: 0, status: 'venue' }]);
  });

  /*
   * 实盘/测试网的挂单表以**交易所**为准。
   *
   * 从前这里是「先铺本地账本、再用交易所补」，于是本地账本成了事实源 ——
   * `coid_543f5c4a34e5`（11-01 的 -4120 硬拒）交易所从来没有过这张单，
   * 却在挂单表里活了三天。
   */
  it('does not list a local order the venue does not have', async () => {
    let venueRows: unknown[] = [];
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'sim', modes: ['testnet', 'live'],
      async place() {
        return {
          resting: true, clientOrderId: 'c1', accountId: 'sim1', instrumentId: 'BTC/USDT',
          side: 'buy', type: 'limit', qty: 0.01, price: 60000, filledQty: 0, filledNotional: 0,
          venueOrderId: 'v1', createdAt: 1000,
        };
      },
      async openOrders() { return venueRows; },
      async reconcile() { return { ok: true }; },
      async cancel() { return true; },
    });
    const parsed = parseAccount({ ...account(), id: 'sim1', executorId: 'sim', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    // 本地账本说它挂着，交易所说没有 → 它不该出现在挂单表里。
    await expect(runtime.openOrders(executorSession.id)).resolves.toEqual([]);
    // 交易所也列出来时才出现，且用的是本地那一行（信息更全）。
    venueRows = [{ clientOrderId: 'c1', side: 'buy', origQty: '0.01', price: '60000', executedQty: '0', orderId: 77 }];
    await expect(runtime.openOrders(executorSession.id)).resolves.toMatchObject([{ clientOrderId: 'c1', instrumentId: 'BTC/USDT', qty: 0.01 }]);
  });

  it('marks local rows stale when the venue cannot be read', async () => {
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'sim', modes: ['testnet', 'live'],
      async place() {
        return {
          resting: true, clientOrderId: 'c1', accountId: 'sim1', instrumentId: 'BTC/USDT',
          side: 'buy', type: 'limit', qty: 0.01, price: 60000, filledQty: 0, filledNotional: 0,
          venueOrderId: 'v1', createdAt: 1000,
        };
      },
      async openOrders() { throw new Error('offline'); },
      async reconcile() { return { ok: true }; },
      async cancel() { return true; },
    });
    const parsed = parseAccount({ ...account(), id: 'sim1', executorId: 'sim', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    // 读不到交易所：本地照常给出，但**必须自己说出来**它没核对过。
    await expect(runtime.openOrders(executorSession.id)).resolves.toMatchObject([{ clientOrderId: 'c1', stale: true }]);
  });

  it('closes a local order the venue says does not exist', async () => {
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'sim', modes: ['testnet', 'live'],
      async place() {
        return {
          resting: true, clientOrderId: 'c1', accountId: 'sim1', instrumentId: 'BTC/USDT',
          side: 'buy', type: 'limit', qty: 0.01, price: 60000, filledQty: 0, filledNotional: 0,
          venueOrderId: 'v1', createdAt: 1000,
        };
      },
      // 交易所从未有过这张单 —— 与 `-4120` 之后再同步的形状一致。
      async orderStatus() { throw new Error('binance-error--2013: Order does not exist.'); },
      // 交易所上另有一张别人的单：用它把「c1 被终止」与「交易所列表为空」区分开。
      async openOrders() { return [{ clientOrderId: 'v2', side: 'sell', origQty: '2', price: '50', executedQty: '0' }]; },
      async reconcile() { return { ok: true }; },
      async cancel() { return true; },
    });
    const parsed = parseAccount({ ...account(), id: 'sim1', executorId: 'sim', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    // 交易所明确说"不存在" → 本地记录终止，且**不算同步失败**（那是"没问到"，不是"没有"）。
    await expect(runtime.syncExecutorSession(executorSession.id)).resolves.toEqual({ synced: 0, failures: [] });
    // c1 消失，交易所上那张 v2 仍在。
    await expect(runtime.openOrders(executorSession.id)).resolves.toMatchObject([{ clientOrderId: 'v2', status: 'venue' }]);
    // 再同步一次仍然安静：它已经是终态，不会每轮都报一次失败。
    await expect(runtime.syncExecutorSession(executorSession.id)).resolves.toEqual({ synced: 0, failures: [] });
  });

  it('keeps a local order open when the venue read merely failed', async () => {
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'sim', modes: ['testnet', 'live'],
      async place() {
        return {
          resting: true, clientOrderId: 'c1', accountId: 'sim1', instrumentId: 'BTC/USDT',
          side: 'buy', type: 'limit', qty: 0.01, price: 60000, filledQty: 0, filledNotional: 0,
          venueOrderId: 'v1', createdAt: 1000,
        };
      },
      // 网络/限流这类错误是"没问到"，**不是**"没有"。把这也当成不存在，
      // 会把一张真挂着的单悄悄从账上抹掉。
      async orderStatus() { throw new Error('ECONNRESET'); },
      async openOrders() { return []; },
      async reconcile() { return { ok: true }; },
      async cancel() { return true; },
    });
    const parsed = parseAccount({ ...account(), id: 'sim1', executorId: 'sim', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await expect(runtime.syncExecutorSession(executorSession.id)).resolves.toMatchObject({ synced: 0, failures: [{ clientOrderId: 'c1' }] });
    expect((await runtime.readJournal(executorSession.id, 'transactions')).records.some(
      (record) => record['type'] === 'order-closed',
    )).toBe(false);
  });

  /*
   * 远程状态必须落进 `position.csv`，而且**由宿主自己驱动**。
   *
   * 从前 `position.csv` 只有一个生产者：`refreshResult`，而它由行情 tick
   * （`observePrice`）驱动 —— 浏览器没开、market-watch 没订到标的时，
   * 台账就一直停在最后一次成交那一刻。2026-11-04 实测三份数互不一致：
   * 交易所 cash 12.089 / CSV 10.410 / agent 口头 8.400。
   *
   * 浏览器只能订阅宿主的产物，不能反过来当数据的生产者。所以采样改由
   * runtime 自己的定时器驱动；`reconcileExecutorSession` 也顺手采一次。
   */
  it('writes the remote snapshot into position.csv on reconcile, without any browser', async () => {
    let cash = 5000;
    runtime.executors.register({
      id: 'sim', modes: ['testnet', 'live'],
      async snapshot() { return { cash, positions: [] }; },
      async place() { return { resting: true }; },
      async cancel() { return true; },
      async reconcile() { return { ok: true }; },
    });
    const parsed = parseAccount({ ...account(), id: 'sim1', executorId: 'sim', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    // 交易所那边余额变了（入金、外部成交、他人的仓位……都算），本地一无所知。
    cash = 12.08928997;
    await runtime.reconcileExecutorSession(executorSession.id);
    const curve = await runtime.executorSessionEquity(executorSession.id, { sample: false });
    expect(curve.points.length).toBeGreaterThan(0);
    expect(curve.points[curve.points.length - 1]?.cash).toBeCloseTo(12.08928997, 6);
  });

  it('samples on a host-side timer without any browser tick', async () => {
    let cash = 100;
    const local = createTestRuntime({ root, now: () => Date.now(), executors: runtime.executors, sampleIntervalMs: 20, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    local.executors.register({
      id: 'sim2', modes: ['testnet', 'live'],
      async snapshot() { return { cash, positions: [] }; },
      async place() { return { resting: true }; },
      async cancel() { return true; },
    });
    const parsed = parseAccount({ ...account(), id: 'sim2', executorId: 'sim2', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    await local.recover();
    const executorSession = await local.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim2' }, name: 'sim2', slug: 'sim2' });
    await local.startExecutorSession(executorSession.id);
    // 一次 observePrice 都没调用 —— 完全没有浏览器、没有行情推送。
    cash = 777;
    await new Promise((resolve) => setTimeout(resolve, 120));
    const curve = await local.executorSessionEquity(executorSession.id, { sample: false });
    expect(curve.points.some((point) => Math.abs(point.cash - 777) < 1e-6)).toBe(true);
    local.dispose();
  });

  /*
   * 用户数据流：**别人在远程下的单，本地台账也要立刻知道。**
   *
   * 拉取（`snapshot` / `openOrders`）只能定期发现变化；真正让「远程操作 → 本地」
   * 连起来的是交易所的私有推送。这里用一个会捕获回调的假执行器验证：
   * 回调一触发，`position.csv` 必须出现交易所的新余额。
   */
  it('writes the remote snapshot when the venue pushes an account event', async () => {
    let cash = 500;
    const listeners: Array<(event: { kind: 'account' | 'order'; at: number; clientOrderId?: string }) => void> = [];
    const local = createTestRuntime({ root, now: () => Date.now(), executors: runtime.executors, sampleIntervalMs: 0, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    local.executors.register({
      id: 'sim3', modes: ['testnet', 'live'],
      async snapshot() { return { cash, positions: [] }; },
      async place() { return { resting: true }; },
      async cancel() { return true; },
      watch(_account, onEvent) {
        listeners.push(onEvent);
        return () => { listeners.length = 0; };
      },
    });
    const parsed = parseAccount({ ...account(), id: 'sim3', executorId: 'sim3', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    await local.recover();
    const executorSession = await local.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim3' }, name: 'sim3', slug: 'sim3' });
    await local.startExecutorSession(executorSession.id);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(listeners.length).toBeGreaterThan(0);
    // 交易所侧余额变了，随后推送一条 ACCOUNT_UPDATE 的等价物。
    cash = 987.65;
    listeners[0]!({ kind: 'account', at: Date.now() });
    await new Promise((resolve) => setTimeout(resolve, 80));
    const curve = await local.executorSessionEquity(executorSession.id, { sample: false });
    expect(curve.points.some((point) => Math.abs(point.cash - 987.65) < 1e-6)).toBe(true);
    local.dispose();
  });

  /*
   * 保护单在交易所成交后，**本地那条记录也必须跟着走**。
   *
   * 2026-11-05 05:48 实测：CL 的交易所侧止损成交、仓位平掉、
   * `trade.open_orders` 也空了 —— 而 `protective.list` 仍报 "armed"。
   * 那张单在交易所上早就不存在了；本地看不出来的不一致，就是 11-01 那个
   * 幽灵挂单的同一类问题，只是这次发生在保护单上。
   */
  it('marks the local protective order when the venue fills it', async () => {
    const protectiveOrders: Array<{ status: string; triggerPrice: number; direction: string; side: 'buy' | 'sell'; qty: number; instrumentId: string; clientOrderId: string }> = [];
    runtime.executors.register({
      id: 'sim', modes: ['testnet', 'live'], orderTypes: ['limit', 'market'],
      // 空头持仓：止损是买入，方向才合法（`protective-side-mismatch` 守着这条）。
      async snapshot() {
        return {
          cash: 1000,
          positions: [{ instrumentId: 'SOXL/USDT', qty: -1, avgPrice: 87, markPrice: 87, notional: 87, leverage: 10 }],
        };
      },
      async place() { return { resting: true }; },
      async cancel() { return true; },
      async orderStatus(_account, order) {
        // 交易所侧：这张保护单已经全部成交。
        return { status: 'filled', filledQty: order.qty, filledNotional: order.qty * 88, venueOrderId: 'v1' };
      },
    });
    // live 走限价保护单，会**留在交易所上**；testnet 走市价、立即成交，没有可同步的挂单。
    const parsed = parseAccount({ ...account(), id: 'sim1', executorId: 'sim', mode: 'live' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'live', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id, 'allowed-once');
    const protective = await runtime.addProtectiveOrder({ executorSessionId: executorSession.id, instrumentId: 'SOXL/USDT', side: 'buy', qty: 1, triggerPrice: 88, direction: 'above', approval: 'allowed-once' } as never);
    protectiveOrders.push(protective as unknown as (typeof protectiveOrders)[number]);
    await runtime.syncOrder(executorSession.id, protective.clientOrderId);
    const listed = runtime.listProtectiveOrders(executorSession.id);
    expect(listed.map((item) => item.status)).toEqual(['triggered']);
  });

  it('策略的逐标的杠杆优先于账户建议值，并落到订单意图上', async () => {
    const seen: Array<number | undefined> = [];
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'levsim', modes: ['testnet'], market: 'perp',
      async place(intent) {
        seen.push(intent.leverage);
        return {
          clientOrderId: intent.clientOrderId, accountId: intent.accountId, instrumentId: intent.instrumentId,
          side: intent.side, qty: intent.qty, price: 60000, notional: intent.qty * 60000, at: 1000,
        };
      },
    });
    const perp = parseAccount({ ...account('lev1', 'testnet'), executorId: 'levsim', leverage: 10 });
    if (!perp.ok) throw new Error(perp.message);
    await runtime.accounts.create(perp.value, 0);
    const strategy = parseStrategy({
      id: 'pf-lev', name: 'lev', slug: 'lev', riskRuleId: 'full-access',
      riskRuleConfig: { limits: { ...TEST_LIMITS, symbolAllowlist: ['BTC/USDT', 'ETH/USDT'] } },
      symbolLeverage: { 'BTC/USDT': { leverage: 20, maxLeverage: 30 }, 'ETH/USDT': { maxLeverage: 5 } },
    });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf-lev', execution: { kind: 'testnet', accountId: 'lev1' }, name: 'lev', slug: 'lev-session' });
    await runtime.startExecutorSession(executorSession.id);

    const order = { executorSessionId: executorSession.id, accountId: 'lev1', side: 'buy' as const, type: 'limit' as const, qty: 0.01, limitPrice: 60000, basis: '' };
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { ...order, clientOrderId: 'c1', instrumentId: 'BTC/USDT' },
    })).resolves.toMatchObject({ ok: true });
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { ...order, clientOrderId: 'c2', instrumentId: 'ETH/USDT' },
    })).resolves.toMatchObject({ ok: true });

    // BTC 用策略的 20（不是账户的 10）；ETH 只设了上限 5，把账户的 10 压到 5。
    expect(seen).toEqual([20, 5]);
  });

  it('prefers an executor-reported equity over cash plus notional (derivatives)', async () => {
    runtime.executors.register({
      id: 'simperp', modes: ['testnet'],
      async place() { return {}; },
      // 永续:现金是钱包余额,仓位是敞口;权益不能由两者相加得到。
      async snapshot() {
        return {
          cash: 1000,
          equity: 1015,
          positions: [{ instrumentId: 'BTC/USDT', qty: -1, avgPrice: 60000, markPrice: 61000, notional: 61000 }],
        };
      },
    });
    const base = account();
    const external = parseAccount({ ...base, id: 'perp1', executorId: 'simperp', mode: 'testnet' });
    if (!external.ok) throw new Error(external.message);
    await runtime.accounts.create(external.value, 0);
    await expect(runtime.accountSummary('perp1')).resolves.toMatchObject({
      cash: 1000, positionsValue: 61000, equity: 1015, pnl: 15,
    });
  });

  it('does not resend an unknown order after a restart', async () => {
    let calls = 0;
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'flaky', modes: ['testnet'],
      async place() { calls += 1; throw new Error('fetch failed'); },
    });
    const base = account();
    await runtime.accounts.create(external('flaky1', 'flaky'), 0);
    const strategy = parseStrategy({ id: 'pfflaky', name: 'Flaky', slug: 'flaky', riskRuleConfig: { limits: TEST_LIMITS } });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pfflaky', execution: { kind: 'testnet', accountId: 'flaky1' }, name: 'flaky', slug: 'flaky' });
    await runtime.startExecutorSession(executorSession.id);
    const intentInput = {
      executorSessionId: executorSession.id, approval: 'allowed-once' as const,
      intent: { clientOrderId: 'unknown-1', executorSessionId: executorSession.id, accountId: 'flaky1', instrumentId: 'BTC/USDT', side: 'buy' as const, type: 'limit' as const, qty: 0.01, limitPrice: 60000, basis: '' },
    };
    await expect(runtime.placeOrder(intentInput)).resolves.toMatchObject({ ok: false, code: 'order-unknown' });
    expect(calls).toBe(1);

    const restarted = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await restarted.recover();
    restarted.executors.register({ id: 'flaky', modes: ['testnet'], snapshot: SNAPSHOT, async place() { calls += 1; throw new Error('fetch failed'); } });
    await restarted.startExecutorSession(executorSession.id);
    await expect(restarted.placeOrder(intentInput)).resolves.toMatchObject({ ok: false, code: 'order-unknown' });
    expect(calls).toBe(1);
    await expect(restarted.resolveUnknownOrder(executorSession.id, 'unknown-1')).resolves.toMatchObject({ id: executorSession.id });
    await expect(restarted.placeOrder(intentInput)).resolves.toMatchObject({ ok: false, code: 'order-unknown' });
    expect(calls).toBe(2);
  });

  it('writes external account snapshots into the executorSession result', async () => {
    runtime.executors.register({
      id: 'simx', modes: ['testnet'],
      async place(intent) { return { clientOrderId: intent.clientOrderId, accountId: 'sim2', instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty, price: orderPrice(intent), notional: intent.qty * orderPrice(intent), feeNotional: 1, at: 1 }; },
      async snapshot() { return { cash: 500, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }] }; },
    });
    await runtime.accounts.create(external('sim2', 'simx'), 0);
    const strategy = parseStrategy({ id: 'pf2', name: 'P2', slug: 'second', riskRuleConfig: { limits: TEST_LIMITS } });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf2', execution: { kind: 'testnet', accountId: 'sim2' }, name: 'ext', slug: 'ext' });
    await runtime.startExecutorSession(executorSession.id);
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim2', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: true });
    /*
     * testnet/live 的初始资金是**启动时账户里真实的权益**(500 现金 + 100 持仓)，
     * 不是账户配置的 1000，更不是凭空出现的 10_000。下单后权益仍是 600 → PnL 0。
     */
    await expect(runtime.readSnapshot(executorSession.id, 'result.json')).resolves.toMatchObject({
      metrics: { startingEquity: 600, equity: 600, pnl: 0, fees: 1, exposurePct: 100 / 600 * 100 },
    });
  });

  it('records account equity history and uses real funds as the executorSession baseline', async () => {
    let clock = 1000;
    const rt = createTestRuntime({ root, now: () => clock, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    rt.executors.register({
      id: 'simeq', modes: ['testnet'],
      async place() { return {}; },
      async snapshot() { return { cash: 500, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }] }; },
    });
    const external = parseAccount({ ...account(), id: 'eq1', executorId: 'simeq', mode: 'testnet', balance: 1000 });
    if (!external.ok) throw new Error(external.message);
    await rt.accounts.create(external.value, 0);
    const strategy = parseStrategy({ id: 'pfeq', name: 'EQ', slug: 'eqs', riskRuleConfig: { limits: TEST_LIMITS } });
    if (!strategy.ok) throw new Error(strategy.message);
    await rt.strategies.create(strategy.value, 0);
    const executorSession = await rt.createExecutorSession({ strategyId: 'pfeq', execution: { kind: 'testnet', accountId: 'eq1' }, name: 'eq', slug: 'eq-session' });
    clock = 2000;
    await rt.startExecutorSession(executorSession.id);
    clock = 3000;
    const history = await rt.executorSessionEquity(executorSession.id);
    // 曲线从启动时的真实权益(500 现金 + 100 持仓)开始,不是账户配置的 1000。
    expect(history.points[0]).toMatchObject({ at: 2000, equity: 600 });
    expect(history.points.at(-1)).toMatchObject({ at: 3000, equity: 600, cash: 500, positionsValue: 100 });
    expect(history.points.length).toBeGreaterThanOrEqual(2);
    await expect(rt.accountSummary('eq1', executorSession.id)).resolves.toMatchObject({
      startingEquity: 600, equity: 600, pnl: 0,
    });
    // 纯读不追加采样点。
    const before = history.points.length;
    const again = await rt.executorSessionEquity(executorSession.id, { sample: false });
    expect(again.points).toHaveLength(before);
    /*
     * 回填分页:限一页时先拿最近一条,hasMore 告诉页面还有更早的;再用 before
     * 往前读,读完 hasMore 变 false。回填请求不采样(不会多写一个当前点)。
     */
    const latestPage = await rt.executorSessionEquity(executorSession.id, { sample: false, limit: 1 });
    expect(latestPage.points).toHaveLength(1);
    expect(latestPage.hasMore).toBe(true);
    expect(latestPage.points[0]!.at).toBe(history.points.at(-1)!.at);
    const olderPage = await rt.executorSessionEquity(executorSession.id, { sample: false, limit: 10, before: latestPage.points[0]!.at });
    expect(olderPage.points.length).toBeGreaterThan(0);
    expect(olderPage.points.every((point) => point.at < latestPage.points[0]!.at)).toBe(true);
    expect(olderPage.hasMore).toBe(false);
    const total = await rt.executorSessionEquity(executorSession.id, { sample: false });
    expect(total.hasMore).toBe(false);
    // 回测没有账户权益。
    const backtest = await rt.createBacktestExecutorSession({
      strategyId: 'pfeq', name: 'backtest-eq', initialCash: 1000, bars: [],
      result: {
        engineId: 'builtin:simple', initialCash: 1000, finalEquity: 1000, pnl: 0, pnlPct: 0,
        maxDrawdownPct: 0, trades: [],
        cost: { feeBps: 0, slippageBps: 0, fundingBps: 0, asOf: 1 },
      },
    });
    await expect(rt.executorSessionEquity(backtest.executorSession.id)).resolves.toEqual({ executorSessionId: backtest.executorSession.id, points: [], hasMore: false });
  });

  it('recomputes equity from position snapshots and historical marks', async () => {
    let clock = 1000;
    const rt = createTestRuntime({
      root,
      paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }],
      now: () => clock,
      marks: async () => [{ at: 2500, price: 120 }],
    });
    rt.executors.register({
      id: 'sim-mark', modes: ['testnet'],
      async place() { return {}; },
      async snapshot() { return { cash: 500, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }] }; },
    });
    const external = parseAccount({ ...account(), id: 'mark1', executorId: 'sim-mark', mode: 'testnet', balance: 1000 });
    if (!external.ok) throw new Error(external.message);
    await rt.accounts.create(external.value, 0);
    const strategy = parseStrategy({ id: 'pfmark', name: 'MARK', slug: 'marks', riskRuleConfig: { limits: TEST_LIMITS } });
    if (!strategy.ok) throw new Error(strategy.message);
    await rt.strategies.create(strategy.value, 0);
    const executorSession = await rt.createExecutorSession({ strategyId: 'pfmark', execution: { kind: 'testnet', accountId: 'mark1' }, name: 'mark', slug: 'mark-session' });
    clock = 2000;
    await rt.startExecutorSession(executorSession.id);
    clock = 3000;
    const history = await rt.executorSessionEquity(executorSession.id);
    // 3000 的持仓 1 个,价格取 2500 的历史 mark 120 → 500 + 120,不是快照里的 110。
    expect(history.points.at(-1)).toMatchObject({ at: 3000, cash: 500, positionsValue: 120, equity: 620 });
    // 持仓没变、台账不再写新行:4000 的当前点仍要用行情 + 最后持仓算出来。
    clock = 4000;
    const live = await rt.executorSessionEquity(executorSession.id, { minIntervalMs: 999_999 });
    expect(live.points.at(-1)).toMatchObject({ at: 4000, cash: 500, positionsValue: 120, equity: 620 });
  });

  it('refuses to start a testnet executorSession when reconciliation fails', async () => {
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'badrec', modes: ['testnet'],
      async place() { return {}; },
      async reconcile() { return { ok: false, message: 'venue mismatch' }; },
    });
    const external = parseAccount({ ...account(), id: 'bad1', executorId: 'badrec', mode: 'testnet' });
    if (!external.ok) throw new Error(external.message);
    await runtime.accounts.create(external.value, 0);
    const strategy = parseStrategy({ id: 'pfbad', name: 'Bad', slug: 'badrec' });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pfbad', execution: { kind: 'testnet', accountId: 'bad1' }, name: 'bad', slug: 'bad' });
    await expect(runtime.startExecutorSession(executorSession.id)).rejects.toThrow('reconcile-failed');
  });

  it('rejects an execution kind that disagrees with the account mode', async () => {
    await seed();
    await expect(runtime.createExecutorSession({
      strategyId: 'pf1', execution: { kind: 'live', accountId: 'a1' }, name: 'lying', slug: 'lying',
    })).rejects.toThrow('mode-mismatch');
  });

  it('refuses to start a live account on a paper executor', async () => {
    const live = parseAccount({ ...account(), id: 'live1', executorId: 'paper:binance:spot', mode: 'live' });
    if (!live.ok) throw new Error(live.message);
    await seed(live.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'live', accountId: 'live1' }, name: 'live', slug: 'live-paper' });
    await expect(runtime.startExecutorSession(executorSession.id, 'allowed-once')).rejects.toThrow('mode-unsupported');
    await expect(runtime.testAccount('live1')).resolves.toMatchObject({ ok: false, code: 'mode-unsupported' });
  });

  it('requires a session-level approval for live autonomous', async () => {
    await seed(account('live1', 'live'));
    runtime.executors.register({ id: 'hyperliquid', modes: ['testnet', 'live'], async place() { return {}; } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'live', accountId: 'live1' }, name: 'live', slug: 'live-one', riskRuleId: 'full-access' });
    await expect(runtime.startExecutorSession(executorSession.id)).rejects.toThrow('approval-rejected');
    await expect(runtime.startExecutorSession(executorSession.id, 'allowed-once')).resolves.toMatchObject({ status: 'running' });
  });

  it('does not require session-level approval for live human-approval', async () => {
    await seed(account('live1', 'live'));
    runtime.executors.register({ id: 'hyperliquid', modes: ['testnet', 'live'], async place() { return {}; } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'live', accountId: 'live1' }, name: 'live', slug: 'live-two', riskRuleId: 'human-approval' });
    await expect(runtime.startExecutorSession(executorSession.id)).resolves.toMatchObject({ status: 'running' });
  });

  it('rejects a strategy that references an unregistered rule', async () => {
    const parsed = parseStrategy({ id: 'pf1', name: 'P', slug: 'main', riskRuleId: 'deny:test' });
    if (!parsed.ok) throw new Error(parsed.message);
    await expect(runtime.createStrategy(parsed.value, 0)).rejects.toThrow('risk-rule-missing');
    await expect(runtime.strategies.read()).resolves.toMatchObject({ items: [] });
  });

  it('freezes the selected rule on a executorSession', async () => {
    runtime.riskRules.register({ id: 'deny:test', version: '2', evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }) });
    await seed();
    const parsed = parseStrategy({ id: 'pf2', name: 'P2', slug: 'policy', riskRuleId: 'deny:test' });
    if (!parsed.ok) throw new Error(parsed.message);
    await runtime.createStrategy(parsed.value, 1);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf2', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Policy executorSession' });
    expect(executorSession.riskRuleId).toBe('deny:test');
    const backtest = await runtime.createExecutorSession({ strategyId: 'pf2', execution: { kind: 'backtest', initialCash: 1000 }, name: 'Backtest' });
    expect(backtest.riskRuleId).toBe('deny:test');
  });

  it('falls back to a surviving rule when the selected one disappeared', async () => {
    const remove = runtime.riskRules.register({ id: 'deny:test', evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }) });
    const parsed = parseStrategy({ id: 'pf4', name: 'P4', slug: 'policy4', riskRuleId: 'deny:test' });
    if (!parsed.ok) throw new Error(parsed.message);
    await runtime.accounts.create(account(), 0);
    await runtime.createStrategy(parsed.value, 0);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf4', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Fallback' });
    remove();
    // 一个不存在的 fallback 仍然要拒绝，不能悄悄换成任何规则。
    await expect(runtime.startExecutorSession(executorSession.id, undefined, 'missing:rule')).rejects.toThrow('risk-rule-missing');
    const started = await runtime.startExecutorSession(executorSession.id, undefined, 'full-access');
    expect(started.riskRuleId).toBe('full-access');
    expect(await runtime.readAudit(10)).toContainEqual(expect.objectContaining({ type: 'session.risk-rule-fallback', executorSessionId: executorSession.id, from: 'deny:test', to: 'full-access' }));
  });

  it('refuses to create an execution executorSession when the selected rule disappeared', async () => {
    const remove = runtime.riskRules.register({ id: 'deny:test', evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }) });
    const parsed = parseStrategy({ id: 'pf3', name: 'P3', slug: 'policy3', riskRuleId: 'deny:test' });
    if (!parsed.ok) throw new Error(parsed.message);
    await runtime.accounts.create(account(), 0);
    await runtime.createStrategy(parsed.value, 0);
    remove();
    await expect(runtime.createExecutorSession({ strategyId: 'pf3', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Gone' }))
      .rejects.toThrow('risk-rule-missing');
  });

  it('keeps a resting order across a restart and syncs only the delta', async () => {
    let status: 'partial' | 'filled' = 'partial';
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'sim', modes: ['testnet', 'live'],
      async place() {
        return {
          resting: true, clientOrderId: 'c1', accountId: 'sim1', instrumentId: 'BTC/USDT',
          side: 'buy', type: 'limit', qty: 0.01, price: 60000, filledQty: 0.004,
          filledNotional: 240, venueOrderId: 'v1', createdAt: 1000,
        };
      },
      async orderStatus() {
        return status === 'partial'
          ? { status, filledQty: 0.006, filledNotional: 360, venueOrderId: 'v1' }
          : { status, filledQty: 0.01, filledNotional: 600, feeNotional: 0.06, venueOrderId: 'v1' };
      },
      /*
       * 真交易所会把它还挂着的单列出来。从前这里是 `return []`，而挂单表以本地
       * 账本为准，所以测试照样绿 —— 那正好掩盖了"交易所没有的单也会被列出"这个 bug。
       */
      async openOrders() {
        return status === 'partial'
          ? [{ clientOrderId: 'c1', side: 'buy', origQty: '0.01', price: '60000', executedQty: '0.004', orderId: 1 }]
          : [];
      },
      async cancel() { return true; },
    });
    const base = account();
    const parsed = parseAccount({ ...base, id: 'sim1', executorId: 'sim', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    const placed = await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    expect(placed).toMatchObject({ ok: true, order: { clientOrderId: 'c1', filledQty: 0.004 } });
    expect(await runtime.openOrders(executorSession.id)).toMatchObject([{ clientOrderId: 'c1', filledQty: 0.004, status: 'partial' }]);

    // CSV 一行一单:同步只更新这张单的累计成交量(0.006),不是把 0.006 再叠一次。
    await expect(runtime.syncOrder(executorSession.id, 'c1')).resolves.toMatchObject({ clientOrderId: 'c1', filledQty: 0.006, status: 'partial' });
    let fills = (await runtime.readJournal(executorSession.id, 'transactions')).records.filter((record) => record['type'] === 'fill');
    expect(fills.map((record) => (record['fill'] as Record<string, unknown>)['qty'])).toEqual([0.006]);
    await expect(runtime.syncOrder(executorSession.id, 'c1')).resolves.toMatchObject({ filledQty: 0.006 });
    fills = (await runtime.readJournal(executorSession.id, 'transactions')).records.filter((record) => record['type'] === 'fill');
    expect(fills).toHaveLength(1);

    status = 'filled';
    await expect(runtime.syncExecutorSession(executorSession.id)).resolves.toEqual({ synced: 1, failures: [] });
    expect(await runtime.openOrders(executorSession.id)).toEqual([]);
    expect((await runtime.readJournal(executorSession.id, 'transactions')).records.some((record) => record['type'] === 'fill')).toBe(true);
    // 终态之后再同步是空操作：不再问交易所，也不重复写账。
    await expect(runtime.syncExecutorSession(executorSession.id)).resolves.toEqual({ synced: 0, failures: [] });
    await expect(runtime.syncOrder(executorSession.id, 'c1')).resolves.toMatchObject({ status: 'filled' });

    // 重启后仍知道这张单：从 journal 重建，不依赖内存。
    const restarted = createTestRuntime({ root, now: () => 1000, executors: runtime.executors, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await restarted.recover();
    expect(await restarted.openOrders(executorSession.id)).toEqual([]);
    await restarted.startExecutorSession(executorSession.id);
    await expect(restarted.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: true, duplicate: true });
  });

  it('counts resting notional against the daily limit', async () => {
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'sim', modes: ['testnet'],
      async place(intent) {
        return {
          resting: true, clientOrderId: intent.clientOrderId, accountId: 'sim1', instrumentId: 'BTC/USDT',
          side: 'buy', type: 'limit', qty: intent.qty, price: 60000, filledQty: 0, createdAt: 1,
        };
      },
      async openOrders() { return []; },
    });
    await seed(external('sim1', 'sim'), { limits: { ...TEST_LIMITS, maxDailyNotional: 1000, maxDailyOrders: 10 } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    const place = (id: string) => runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: id, executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    await expect(place('c1')).resolves.toMatchObject({ ok: true });
    // 第一张 600 在挂；第二张再加 600 就超过 1000 的日上限。
    await expect(place('c2')).resolves.toMatchObject({ ok: false, code: 'max-daily-notional' });
  });

  it('denies an order that would exceed the account leverage cap', async () => {
    runtime.executors.register({
      id: 'sim', modes: ['testnet'],
      async place() { return { status: 'FILLED' }; },
      async snapshot() {
        return {
          cash: 1000, equity: 1000,
          positions: [{ instrumentId: 'BTC/USDT', qty: 0.035, avgPrice: 60000, markPrice: 60000, notional: 2100 }],
        };
      },
    });
    await seed(external('sim1', 'sim'), { limits: { ...TEST_LIMITS, maxLeverage: 2, maxPositionNotional: 100000, maxDailyNotional: 100000, maxOrderNotional: 100000 } });
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.001, limitPrice: 60000, basis: '' },
    })).resolves.toMatchObject({ ok: false, code: 'max-leverage' });
  });

  it('reports sync failures per order and cancels a resting order into the journal', async () => {
    let failing = false;
    let canceled = false;
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'sim', modes: ['testnet'],
      async place() {
        return {
          resting: true, clientOrderId: 'c1', accountId: 'sim1', instrumentId: 'BTC/USDT',
          side: 'buy', type: 'limit', qty: 0.01, price: 60000, filledQty: 0, venueOrderId: 'v1', createdAt: 1,
        };
      },
      async orderStatus() {
        if (failing) throw new Error('exchange offline');
        return { status: 'open', filledQty: 0, filledNotional: 0 };
      },
      async openOrders() {
        return [
          ...(canceled ? [] : [{ clientOrderId: 'c1', side: 'BUY', origQty: '0.01', price: '60000', executedQty: '0', orderId: 1 }]),
          { id: 'v2', side: 'SELL', origQty: '2', price: '50', executedQty: '0.5', orderId: 9 },
          null, { id: '' }, { clientOrderId: '' },
          { clientOrderId: 'v3', side: 'BUY', qty: '3', price: '1.5', filledQty: '1', orderId: 'abc' },
        ];
      },
      async cancel() { return true; },
    });
    const base = account();
    const parsed = parseAccount({ ...base, id: 'sim1', executorId: 'sim', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    expect(await runtime.openOrders(executorSession.id)).toEqual([
      { clientOrderId: 'c1', instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, price: 60000, filledQty: 0, status: 'open', venueOrderId: 'v1' },
      { clientOrderId: 'v2', side: 'sell', qty: 2, price: 50, filledQty: 0.5, status: 'venue', venueOrderId: '9' },
      { clientOrderId: 'v3', side: 'buy', qty: 3, price: 1.5, filledQty: 1, status: 'venue', venueOrderId: 'abc' },
    ]);

    failing = true;
    await expect(runtime.syncExecutorSession(executorSession.id)).resolves.toEqual({ synced: 0, failures: [{ clientOrderId: 'c1', message: 'exchange offline' }] });
    failing = false;

    await expect(runtime.cancelOrder(executorSession.id, 'c1')).resolves.toBe(true);
    // 交易所那边撤掉了：挂单表跟着它走，c1 不再出现。
    canceled = true;
    expect(await runtime.openOrders(executorSession.id)).toEqual([
      { clientOrderId: 'v2', side: 'sell', qty: 2, price: 50, filledQty: 0.5, status: 'venue', venueOrderId: '9' },
      { clientOrderId: 'v3', side: 'buy', qty: 3, price: 1.5, filledQty: 1, status: 'venue', venueOrderId: 'abc' },
    ]);
    expect((await runtime.readJournal(executorSession.id, 'transactions')).records.some((record) => record['type'] === 'order-closed' && record['resolution'] === 'canceled')).toBe(true);
    await expect(runtime.syncOrder(executorSession.id, 'missing')).rejects.toThrow('order-not-found');
  });

  it('keeps local open orders when the exchange list fails, and skips executors without a status query', async () => {
    let listFails = false;
    runtime.executors.register({
      snapshot: SNAPSHOT,
      id: 'sim', modes: ['testnet'],
      async place() {
        return {
          resting: true, clientOrderId: 'c1', accountId: 'sim1', instrumentId: 'BTC/USDT',
          side: 'buy', type: 'limit', qty: 0.01, price: 60000, filledQty: 0, venueOrderId: 'v1', createdAt: 1,
        };
      },
      async openOrders() {
        if (listFails) throw new Error('down');
        return [];
      },
      async cancel() { return false; },
    });
    const base = account();
    const parsed = parseAccount({ ...base, id: 'sim1', executorId: 'sim', mode: 'testnet' });
    if (!parsed.ok) throw new Error(parsed.message);
    await seed(parsed.value);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'sim1' }, name: 'sim', slug: 'sim' });
    await runtime.startExecutorSession(executorSession.id);
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: 'sim1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '' },
    });
    listFails = true;
    expect(await runtime.openOrders(executorSession.id)).toMatchObject([{ clientOrderId: 'c1' }]);
    // 执行器没有 orderStatus：同步是空操作，不报错也不改账。
    await expect(runtime.syncExecutorSession(executorSession.id)).resolves.toEqual({ synced: 0, failures: [] });
    await expect(runtime.syncOrder(executorSession.id, 'c1')).resolves.toMatchObject({ clientOrderId: 'c1', status: 'open' });
    await expect(runtime.cancelOrder(executorSession.id, 'c1')).resolves.toBe(false);
  });
});
