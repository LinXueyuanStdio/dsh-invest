import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProtectiveOrderStore } from '../../../src/host/trading/protective.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { createExecutorRegistry } from '../../../src/host/trading/executors.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, parseStrategy, protectiveCrossed, protectiveLimitPrice, protectiveOrderType, protectiveSellLimit, type OrderIntent, type TradingAccount, type ExecutorSession } from '../../../src/shared/trading/index.ts';

const order = {
  id: 'p1', executorSessionId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell' as const,
  qty: 1, triggerPrice: 120, direction: 'above' as const, ocoGroup: 'g1',
  clientOrderId: 'c1', createdAt: 1, status: 'armed' as const,
};

describe('protectiveLimitPrice', () => {
  it('卖单往下让、买单往上让，方向反了就是开仓而不是平仓', () => {
    expect(protectiveLimitPrice(100, 'sell', 50)).toBeCloseTo(99.5, 6);
    expect(protectiveLimitPrice(100, 'buy', 50)).toBeCloseTo(100.5, 6);
    expect(protectiveLimitPrice(100, 'buy', 0)).toBe(100);
    // 与旧助手保持一致：卖单仍然复用同一套限幅。
    expect(protectiveLimitPrice(100, 'sell', 20_000)).toBeCloseTo(10, 6);
    expect(protectiveLimitPrice(100, 'buy', 20_000)).toBeCloseTo(190, 6);
  });
});

describe('protectiveSellLimit', () => {
  it('discounts by the slippage cap and keeps a floor', () => {
    expect(protectiveSellLimit(100, 50)).toBeCloseTo(99.5, 6);
    expect(protectiveSellLimit(100, 0)).toBe(100);
    expect(protectiveSellLimit(100, Number.NaN)).toBe(100);
    expect(protectiveSellLimit(100, 20_000)).toBeCloseTo(10, 6);
  });
});

describe('protectiveCrossed', () => {
  it('fires on level breach, not on a crossing', () => {
    const up = { triggerPrice: 120, direction: 'above' as const };
    expect(protectiveCrossed(up, 121)).toBe(true);
    expect(protectiveCrossed(up, 120)).toBe(true);
    expect(protectiveCrossed(up, 119)).toBe(false);
    // 非有限值仍然拒绝：NaN 不是「到达了某个价位」。
    expect(protectiveCrossed(up, Number.NaN)).toBe(false);
    expect(protectiveCrossed({ triggerPrice: Number.NaN, direction: 'above' }, 121)).toBe(false);
    const down = { triggerPrice: 80, direction: 'below' as const };
    // 已经在线下方就该触发 —— 旧口径在这里答 false，正是 SOXL 那次静默失效的形状。
    expect(protectiveCrossed(down, 79)).toBe(true);
    expect(protectiveCrossed(down, 80)).toBe(true);
    expect(protectiveCrossed(down, 81)).toBe(false);
  });
});

describe('protectiveOrderType', () => {
  it('picks limit on live and market elsewhere', () => {
    expect(protectiveOrderType('live', ['limit', 'market'])).toBe('limit');
    expect(protectiveOrderType('live', ['market'])).toBeUndefined();
    expect(protectiveOrderType('live', undefined)).toBe('limit');
    expect(protectiveOrderType('paper', ['limit', 'market'])).toBe('market');
    expect(protectiveOrderType('testnet', undefined)).toBeUndefined();
  });
});

describe('protective order store', () => {
  it('adds, lists, cancels and snapshots', () => {
    const store = createProtectiveOrderStore();
    store.add(order);
    expect(store.list('r1')).toEqual([order]);
    expect(store.cancel('p1')).toBe(true);
    expect(store.snapshot()).toEqual([{ ...order, status: 'cancelled' }]);
  });

  it('rejects every invalid order field', () => {
    const store = createProtectiveOrderStore();
    expect(() => store.add({ ...order, id: ' ' })).toThrow('protective order is invalid');
    expect(() => store.add({ ...order, qty: 0 })).toThrow('protective order is invalid');
    expect(() => store.add({ ...order, triggerPrice: 0 })).toThrow('protective order is invalid');
    expect(() => store.add({ ...order, direction: 'sideways' as never })).toThrow('protective order is invalid');
    expect(() => store.add({ ...order, status: 'waiting' as never })).toThrow('protective order is invalid');
  });

  it('returns false/undefined for missing or non-armed operations', () => {
    const store = createProtectiveOrderStore();
    expect(store.cancel('missing')).toBe(false);
    expect(store.mark('missing', 'failed')).toBeUndefined();
    expect(store.cancelGroup('', 'p1')).toBe(0);
    expect(store.cancelGroup('unknown', 'p1')).toBe(0);
    store.add(order);
    expect(store.cancel('p1')).toBe(true);
    expect(store.cancel('p1')).toBe(false);
  });

  it('rejects duplicate ids/clientOrderIds and corrupt restores', () => {
    const store = createProtectiveOrderStore();
    store.add(order);
    expect(() => store.add(order)).toThrow('protective-duplicate');
    expect(() => store.add({ ...order, id: 'p2' })).toThrow('protective-duplicate');
    const corrupt = createProtectiveOrderStore();
    expect(() => corrupt.restore([{ ...order, qty: 0 }])).toThrow('protective snapshot corrupt');
    expect(() => corrupt.restore([order, { ...order }])).toThrow('protective snapshot corrupt');
  });

  it('cancels the OCO sibling but not the trigger', () => {
    const store = createProtectiveOrderStore();
    store.add(order);
    store.add({ ...order, id: 'p2', triggerPrice: 80, direction: 'below', clientOrderId: 'c2' });
    expect(store.cancelGroup('g1', 'p1')).toBe(1);
    expect(store.get('p1')?.status).toBe('armed');
    expect(store.get('p2')?.status).toBe('cancelled');
  });
});

let root = '';
let runtime: TradingRuntime;

function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  const parsed = parseAccount({
    id: 'a1', label: 'a1', executorId: 'paper:binance:spot', mode: 'paper', balance: 1000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
    ...overrides,
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

const buyIntent = (executorSessionId: string, qty = 0.5): OrderIntent => ({
  clientOrderId: `buy-${executorSessionId}`, executorSessionId, accountId: 'a1', instrumentId: 'BTC/USDT',
  side: 'buy', type: 'limit', qty, limitPrice: 100, basis: 'seed',
});

async function seed(accountOverrides: Partial<TradingAccount> = {}): Promise<ExecutorSession> {
  const acct = account(accountOverrides);
  await runtime.accounts.create(acct, 0);
  const strategy = parseStrategy({
    id: 'pf1', name: 'Strategy', slug: 'main', riskRuleId: accountOverrides.defaultRiskRuleId ?? 'full-access',
    riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } },
  });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.strategies.create(strategy.value, 0);
  const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: acct.id, executorId: acct.executorId, initialCash: acct.balance ?? 10_000 }] }, name: 'Protective', slug: 'protective' });
  await runtime.startExecutorSession(executorSession.id, 'allowed-once');
  return runtime.status(executorSession.id);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-protective-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('runtime protective orders', () => {
  it('arms a protective order for a paper position and rejects too much qty', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    const armed = await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 120, direction: 'above', ocoGroup: 'g1',
    });
    expect(armed).toMatchObject({ executorSessionId: executorSession.id, status: 'armed', qty: 0.5 });
    await expect(runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 121, direction: 'above', ocoGroup: 'g1',
    })).resolves.toMatchObject({ status: 'armed' });
    await expect(runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.6,
      triggerPrice: 130, direction: 'above',
    })).rejects.toThrow('protective-qty-exceeds-position');
    expect(runtime.listProtectiveOrders(executorSession.id)).toHaveLength(2);
  });

  it('空头的保护单是买单；方向写反直接拒（反向会变成开仓）', async () => {
    runtime.executors.register({
      id: 'shortsim', modes: ['testnet'], market: 'perp', orderTypes: ['limit', 'market'] as const,
      async place() { return {}; },
      async snapshot() {
        return {
          cash: 1000,
          positions: [{ instrumentId: 'BTC/USDT', qty: -1, avgPrice: 60000, markPrice: 60000, notional: 60000 }],
        };
      },
    });
    const short = account({ id: 'sh1', executorId: 'shortsim', mode: 'testnet' });
    await runtime.accounts.create(short, 0);
    const strategy = parseStrategy({
      id: 'pf-sh', name: 'Short', slug: 'short', riskRuleId: 'full-access',
      riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } },
    });
    if (!strategy.ok) throw new Error(strategy.message);
    await runtime.strategies.create(strategy.value, 0);
    const executorSession = await runtime.createExecutorSession({ strategyId: 'pf-sh', execution: { kind: 'testnet', accountId: 'sh1' }, name: 'sh', slug: 'short-session' });
    await runtime.startExecutorSession(executorSession.id);

    await expect(runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 62000, direction: 'above',
    })).rejects.toThrow('protective-side-mismatch');

    await expect(runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.5,
      triggerPrice: 62000, direction: 'above',
    })).resolves.toMatchObject({ side: 'buy', status: 'armed' });
  });

  it('cancels armed protective orders once the fill leaves the position flat', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id, 0.5), approval: 'allowed-once' });
    const armed = await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 90, direction: 'below',
    });
    expect(armed.status).toBe('armed');

    // 还有一半仓位:保护单必须继续挂着(它保护的是剩下的那一半)。
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: {
        clientOrderId: 'sell-part', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT',
        side: 'sell', type: 'limit', qty: 0.25, limitPrice: 110, basis: 'exit',
      },
    });
    expect(runtime.listProtectiveOrders(executorSession.id)[0]?.status).toBe('armed');

    // 平到 0:没有保护对象了,这张单必须在同一笔成交里被撤掉 —— 否则它会在下一次
    // 开仓后把新仓位平掉(实测踩过一次:reduce-only-no-position)。
    await runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: {
        clientOrderId: 'sell-all', executorSessionId: executorSession.id, accountId: 'a1', instrumentId: 'BTC/USDT',
        side: 'sell', type: 'limit', qty: 0.25, limitPrice: 110, basis: 'exit',
      },
    });
    expect(runtime.listProtectiveOrders(executorSession.id)).toEqual([
      expect.objectContaining({ id: armed.id, status: 'cancelled' }),
    ]);
  });

  it('live 保护单在**挂的那一刻**就把真条件单挂到交易所,触发时不再本地下单', async () => {
    const placed: OrderIntent[] = [];
    const liveRuntime = createTestRuntime({ root: join(root, 'live'), now: () => 1000 });
    liveRuntime.executors.register({
      id: 'sim-live', modes: ['live'], orderTypes: ['limit', 'market'],
      place: async (intent) => { placed.push(intent); return { ok: true }; },
      snapshot: async () => ({ cash: 1000, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }] }),
    });
    const acct = account({
      id: 'live', executorId: 'sim-live', mode: 'live',
    });
    await liveRuntime.accounts.create(acct, 0);
    const strategy = parseStrategy({ id: 'pf1', name: 'P', slug: 'main', riskRuleId: 'full-access', riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } } });
    if (!strategy.ok) throw new Error(strategy.message);
    await liveRuntime.strategies.create(strategy.value, 0);
    const executorSession = await liveRuntime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'live', accountId: 'live' }, name: 'Live', slug: 'live' });
    await liveRuntime.startExecutorSession(executorSession.id, 'allowed-once');
    const armed = await liveRuntime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 1, triggerPrice: 120, direction: 'above',
    });
    expect(armed.status).toBe('armed');
    await liveRuntime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1000 });
    await liveRuntime.observePrice({ instrumentId: 'BTC/USDT', price: 130, at: 2000 });
    /*
     * 挂上保护单的**当下**就该去交易所挂一张带 stopPrice 的条件单 —— 那才是
     * 「断网也有止损」的来源。它按触发价 120 让滑点：120 × (1 - 50/10000) = 119.4。
     */
    expect(placed).toHaveLength(1);
    const armedIntent = placed[0]!;
    expect(armedIntent).toMatchObject({ type: 'limit', side: 'sell', reduceOnly: true, qty: 1, basis: 'protective', stopPrice: 120 });
    expect(armedIntent.type === 'limit' ? armedIntent.limitPrice : 0).toBeCloseTo(119.4, 6);
    expect(liveRuntime.listProtectiveOrders(executorSession.id)[0]).toMatchObject({ venueArmed: true });

    /*
     * 价格穿过之后**不再**本地下一张平仓单：交易所那张条件单会自己撮合，
     * 本地再下一张同 clientOrderId 的单只会在账本里撞成重复。数量仍然是 1。
     */
    await liveRuntime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1000 });
    await liveRuntime.observePrice({ instrumentId: 'BTC/USDT', price: 130, at: 2000 });
    expect(placed).toHaveLength(1);
    expect(liveRuntime.listProtectiveOrders(executorSession.id)[0]?.status).toBe('triggered');
  });

  it('交易所挂不上时退回纯本地兜底,并把 venueArmed 记成 false', async () => {
    const placed: OrderIntent[] = [];
    const flaky = createTestRuntime({ root: join(root, 'flaky'), now: () => 1000 });
    flaky.executors.register({
      id: 'sim-flaky', modes: ['live'], orderTypes: ['limit', 'market'],
      place: async (intent) => {
        /*
         * 执行器是用**抛错**表达失败的：`gate.place` 把 `error.message` 当失败码。
         * 只拒带 stopPrice 的那张，模拟交易所不支持条件单。
         */
        if (intent.type === 'limit' && intent.stopPrice !== undefined) throw new Error('stop-unsupported');
        placed.push(intent);
        return { ok: true };
      },
      snapshot: async () => ({ cash: 1000, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }] }),
    });
    const acct = account({ id: 'flaky', executorId: 'sim-flaky', mode: 'live' });
    await flaky.accounts.create(acct, 0);
    const strategy = parseStrategy({ id: 'pf1', name: 'P', slug: 'main', riskRuleId: 'full-access', riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } } });
    if (!strategy.ok) throw new Error(strategy.message);
    await flaky.strategies.create(strategy.value, 0);
    const executorSession = await flaky.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'live', accountId: 'flaky' }, name: 'Flaky', slug: 'flaky' });
    await flaky.startExecutorSession(executorSession.id, 'allowed-once');
    const armed = await flaky.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 1, triggerPrice: 120, direction: 'above',
    });
    // 挂不上交易所**不是**错误：本地兜底仍然 armed，但必须如实记成 false。
    expect(armed.status).toBe('armed');
    expect(flaky.listProtectiveOrders(executorSession.id)[0]).toMatchObject({ venueArmed: false, failureCode: 'stop-unsupported' });
    // 兜底路径必须照旧工作：穿过时本地下一张平仓单。
    await flaky.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1000 });
    await flaky.observePrice({ instrumentId: 'BTC/USDT', price: 130, at: 2000 });
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({ type: 'limit', side: 'sell', reduceOnly: true });
  });

  it('paper 账户不会去交易所挂条件单', async () => {
    const executorSession = await seed();
    // 保护单要求有持仓；`seed()` 本身不建仓。
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id, 0.5), approval: 'allowed-once' });
    const armed = await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.1, triggerPrice: 120, direction: 'above',
    });
    // paper 没有真正的交易所侧：`venueArmed` 保持缺省，不假装挂上了。
    expect(armed.venueArmed).toBeUndefined();
  });

  it('rejects stopped, flat and limit-only cases', async () => {
    const executorSession = await seed();
    await runtime.stopExecutorSession(executorSession.id);
    await expect(runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.1, triggerPrice: 120, direction: 'above',
    })).rejects.toThrow('protective-session-not-running');
  });

  it('rejects a flat position and a limit-only executor', async () => {
    const executorSession = await seed();
    await expect(runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.1, triggerPrice: 120, direction: 'above',
    })).rejects.toThrow('protective-position-required');

    const limited = createTestRuntime({ root: join(root, 'limited'), now: () => 1000 });
    limited.executors.register({
      id: 'paper:sim-limit', modes: ['paper'], orderTypes: ['limit'],
      place: async () => ({ ok: true }),
      snapshot: async () => ({ cash: 1000, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }] }),
    });
    const acct = account({ id: 'limited', executorId: 'paper:sim-limit' });
    await limited.accounts.create(acct, 0);
    const strategy = parseStrategy({ id: 'pf1', name: 'P', slug: 'main', riskRuleId: 'full-access', riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } } });
    if (!strategy.ok) throw new Error(strategy.message);
    await limited.strategies.create(strategy.value, 0);
    const limitedRun = await limited.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'limited', executorId: 'paper:sim-limit', initialCash: 1000 }] }, name: 'Limit', slug: 'limit' });
    await limited.startExecutorSession(limitedRun.id, 'allowed-once');
    await expect(limited.addProtectiveOrder({
      executorSessionId: limitedRun.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 1, triggerPrice: 120, direction: 'above',
    })).rejects.toThrow('protective-market-unsupported');
  });

  it('fires exactly one OCO leg on a crossing and cancels the sibling', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    const tp = await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 120, direction: 'above', ocoGroup: 'g1',
    });
    const sl = await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 80, direction: 'below', ocoGroup: 'g1',
    });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1 });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 121, at: 2 });
    expect(runtime.listProtectiveOrders(executorSession.id).find((o) => o.id === tp.id)?.status).toBe('triggered');
    expect(runtime.listProtectiveOrders(executorSession.id).find((o) => o.id === sl.id)?.status).toBe('cancelled');
    expect((await runtime.accountPositions('a1')).find((p) => p.instrumentId === 'BTC/USDT')).toBeUndefined();
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 122, at: 3 });
    expect(runtime.listProtectiveOrders(executorSession.id).filter((o) => o.status === 'triggered')).toHaveLength(1);
  });

  /*
   * 第一笔观测就**落在线上**时必须立刻触发，不能只拿它建基线。
   *
   * 2026-11-03 的 SOXL 多单：保护单 armed 在 75.2862，WS 反复断开，等第一笔
   * 可用报价到达时价格已经在 75 下方。旧口径要求「上一笔在另一侧」，于是止损
   * 一次都没触发，仓位一路滑到 74.96 才被我手动平掉。
   */
  it('fires on the very first observation when price is already past the trigger', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 120, direction: 'above',
    });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 121, at: 1 });
    expect(runtime.listProtectiveOrders(executorSession.id)[0]?.status).toBe('triggered');
  });

  it('stays armed while price is still on the safe side', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 120, direction: 'above',
    });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1 });
    expect(runtime.listProtectiveOrders(executorSession.id)[0]?.status).toBe('armed');
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 121, at: 2 });
    expect(runtime.listProtectiveOrders(executorSession.id)[0]?.status).toBe('triggered');
  });

  it('marks a failed trigger failed, cancels the sibling, and never retries', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    const tp = await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 120, direction: 'above', ocoGroup: 'g-fail',
    });
    const sl = await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 80, direction: 'below', ocoGroup: 'g-fail',
    });
    /*
     * 让成交**故意失败**:平掉仓位会让这条 Executor Session 的保护单在本模块的「平仓即撤」里
     * 一起消失,那样就测不到 failed 这条路径了。kill switch 拒绝的是一次真实的
     * 触发尝试 —— 仓位还在,保护单还在,failed 之后不再重试。
     */
    await runtime.setKillSwitch(executorSession.id, true);
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1 });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 121, at: 2 });
    expect(runtime.listProtectiveOrders(executorSession.id).find((o) => o.id === tp.id)).toMatchObject({ status: 'failed' });
    expect(runtime.listProtectiveOrders(executorSession.id).find((o) => o.id === sl.id)?.status).toBe('cancelled');
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 122, at: 3 });
    expect(runtime.listProtectiveOrders(executorSession.id).filter((o) => o.status === 'failed')).toHaveLength(1);
  });

  it('restores armed orders after restart and does not replay the first observation', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
      triggerPrice: 120, direction: 'above',
    });
    const next = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    await next.startExecutorSession(executorSession.id, 'allowed-once');
    expect(next.listProtectiveOrders(executorSession.id)).toHaveLength(1);
    expect(next.listProtectiveOrders(executorSession.id)[0]?.status).toBe('armed');
    await next.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 10 });
    expect(next.listProtectiveOrders(executorSession.id)[0]?.status).toBe('armed');
    await next.observePrice({ instrumentId: 'BTC/USDT', price: 121, at: 11 });
    expect(next.listProtectiveOrders(executorSession.id)[0]?.status).toBe('triggered');
    expect((await next.accountPositions('a1')).find((p) => p.instrumentId === 'BTC/USDT')).toBeUndefined();
  });

  it('rejects non-positive quantities and triggers', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    await expect(runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0, triggerPrice: 120, direction: 'above',
    })).rejects.toThrow('protective-invalid');
    await expect(runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5, triggerPrice: 0, direction: 'above',
    })).rejects.toThrow('protective-invalid');
  });

  it('reports a corrupt protective snapshot', async () => {
    await seed();
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'protective', 'protective-orders.json'), '{bad', 'utf8');
    const next = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await expect(next.recover()).rejects.toThrow('protective-corrupt');
  });

  it('marks failed when placing the protective order throws', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5, triggerPrice: 120, direction: 'above',
    });
    vi.spyOn(runtime, 'placeOrder').mockRejectedValueOnce(new Error('boom'));
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1 });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 121, at: 2 });
    expect(runtime.listProtectiveOrders(executorSession.id)[0]).toMatchObject({ status: 'failed', failureCode: 'boom' });
    vi.restoreAllMocks();
  });

  it('does not fire while the executorSession is paused', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5, triggerPrice: 120, direction: 'above',
    });
    await runtime.pauseExecutorSession(executorSession.id);
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1 });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 121, at: 2 });
    expect(runtime.listProtectiveOrders(executorSession.id)[0]?.status).toBe('armed');
  });

  it('rejects an executor/mode mismatch after the account mode changes', async () => {
    const custom = createTestRuntime({ root: join(root, 'mismatch'), now: () => 1000 });
    custom.executors.register({
      id: 'sim-venue', modes: ['testnet'], orderTypes: ['limit', 'market'],
      place: async () => ({ ok: true }),
      snapshot: async () => ({ cash: 1000, positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }] }),
    });
    const acct = account({ id: 'a2', executorId: 'sim-venue', mode: 'testnet' });
    await custom.accounts.create(acct, 0);
    const strategy = parseStrategy({ id: 'pf1', name: 'P', slug: 'main', riskRuleId: 'full-access', riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } } });
    if (!strategy.ok) throw new Error(strategy.message);
    await custom.strategies.create(strategy.value, 0);
    const executorSession = await custom.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'testnet', accountId: 'a2' }, name: 'Mismatch', slug: 'mismatch' });
    await custom.startExecutorSession(executorSession.id);
    // 模拟旧数据：账户模式与执行器能力不再一致（正常路径已经不允许改成 paper）。
    await custom.accounts.update('a2', { mode: 'live' }, 1);
    await expect(custom.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 1, triggerPrice: 120, direction: 'above',
    })).rejects.toThrow('protective-mode-unsupported');
  });

  it('persists and restores the armed list', async () => {
    const executorSession = await seed();
    await runtime.placeOrder({ executorSessionId: executorSession.id, intent: buyIntent(executorSession.id), approval: 'allowed-once' });
    const armed = await runtime.addProtectiveOrder({
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5, triggerPrice: 120, direction: 'above',
    });
    const next = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.listProtectiveOrders(executorSession.id)).toEqual([expect.objectContaining({ id: armed.id, status: 'armed' })]);
    await expect(next.cancelProtectiveOrder(armed.id)).resolves.toBe(true);
    expect(next.listProtectiveOrders(executorSession.id)[0]?.status).toBe('cancelled');
  });
});
