import { describe, expect, it } from 'vitest';
import { createExecutorRiskGate } from '../../../src/host/trading/executor-session-risk.ts';
import type { ActionTarget, ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { InboxItem } from 'dsh-invest-executor';
import type { OrderInstrumentRef } from '../../../src/shared/trading/index.ts';

const QQQ: OrderInstrumentRef = { venue: 'binance', market: 'linear-usdt', ticker: 'QQQUSDT' };

const TARGET: ActionTarget = {
  kind: 'executor',
  executorId: 'paper:binance:linear-usdt',
  accountId: 'paper:r1:paper-binance-linear-usdt',
};

const SESSION = 'r1';

function header(mode: string, allowlist: readonly OrderInstrumentRef[], limits: Record<string, number> = {}): ExecutorSessionHeader {
  return {
    v: 4,
    kind: 'header',
    sessionId: SESSION,
    seq: 0,
    createdAt: 0,
    by: 'agent',
    timezone: 'UTC',
    restore: 'auto',
    agents: [],
    accounts: [{
      executorId: TARGET.kind === 'executor' ? TARGET.executorId : '',
      pluginId: 'binance',
      kind: 'perp',
      mode: 'paper',
      venue: 'binance',
      accountId: TARGET.kind === 'executor' ? TARGET.accountId : '',
      accountRef: 'paper:r1',
      instruments: allowlist.map((instrument) => ({ venue: instrument.venue, ticker: instrument.ticker, ...(instrument.market === undefined ? {} : { market: instrument.market }) })),
      initialCash: 10000,
      leverage: 3,
    }],
    strategy: { strategyId: 'st1', revision: 1, digest: 'runtime' },
    policies: {
      risk: {
        version: 1,
        value: {
          mode,
          limits: {
            maxOrderNotional: 1000,
            maxPositionNotional: 1000,
            maxDailyNotional: 5000,
            maxDailyOrders: 20,
            symbolAllowlist: allowlist,
            ...limits,
          },
        },
      },
      scheduler: { version: 1, value: { kind: 'every', everyMs: 60_000 } },
    },
    generation: 1,
  } as ExecutorSessionHeader;
}

function item(args: Record<string, unknown>): InboxItem {
  return {
    actionId: 'a1',
    name: 'order.place',
    target: TARGET,
    actor: 'automation',
    admission: 'immediate',
    args,
    status: 'pending',
    seq: 1,
    time: 0,
    owner: 'executor',
  };
}

function gate(headers: ExecutorSessionHeader, events: readonly ExecutorEvent[] = [], now = 1000) {
  return createExecutorRiskGate({
    sessionOfTarget: () => SESSION,
    headerOf: () => headers,
    eventsOf: async () => events,
    now: () => now,
  });
}

const ORDER = {
  instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'QQQUSDT' },
  side: 'buy', type: 'market', qty: 1, referencePrice: 600,
};

function filled(qty: number): ExecutorEvent {
  return {
    v: 2, seq: 1, at: 500, type: 'order/filled',
    data: {
      instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'QQQUSDT' },
      side: 'buy', qty, filledQty: qty, price: 600,
      status: 'filled', executorId: TARGET.kind === 'executor' ? TARGET.executorId : '',
      accountId: TARGET.kind === 'executor' ? TARGET.accountId : '', mode: 'paper', clientOrderId: 'c1',
    },
  } as ExecutorEvent;
}

describe('createExecutorRiskGate', () => {
  it('允许白名单内、名义在上限内的单', async () => {
    await expect(gate(header('full-access', [QQQ]))(item(ORDER)))
      .resolves.toEqual({ verdict: 'allow' });
  });

  it('白名单按 venue、market、ticker 三个字段比较', async () => {
    await expect(gate(header('full-access', [{ venue: 'binance', market: 'linear-usdt', ticker: 'QQQUSDT' }]))(item(ORDER)))
      .resolves.toEqual({ verdict: 'allow' });
    await expect(gate(header('full-access', [{ venue: 'binance', market: 'spot', ticker: 'QQQUSDT' }]))(item(ORDER)))
      .resolves.toMatchObject({ verdict: 'deny' });
  });

  it('白名单外拒单', async () => {
    const decision = await gate(header('full-access', [{ venue: 'binance', market: 'linear-usdt', ticker: 'SPYUSDT' }]))(item(ORDER));
    expect(decision.verdict).toBe('deny');
    expect(decision.verdict === 'deny' ? decision.reason : '').toContain('symbol-not-allowed');
  });

  it('超过单笔名义上限拒单', async () => {
    const decision = await gate(header('full-access', [QQQ], { maxOrderNotional: 100 }))(item(ORDER));
    expect(decision.verdict === 'deny' ? decision.reason : '').toContain('max-order-notional');
  });

  it('已持有对应仓位的减仓单不受白名单与上限约束', async () => {
    const decision = await gate(header('full-access', [], { maxOrderNotional: 1 }), [filled(1)])(
      item({ ...ORDER, side: 'sell', reduceOnly: true }),
    );
    expect(decision.verdict).toBe('allow');
  });

  it('没有对应仓位的减仓单拒单', async () => {
    const decision = await gate(header('full-access', [QQQ]))(
      item({ ...ORDER, side: 'sell', reduceOnly: true }),
    );
    expect(decision.verdict === 'deny' ? decision.reason : '').toContain('reduce-only-no-position');
  });

  it('拉闸后减仓单也拒单', async () => {
    const events = [
      filled(1),
      { v: 2, seq: 2, at: 600, type: 'risk/kill-switch', data: { latched: true } },
    ] as readonly ExecutorEvent[];
    const decision = await gate(header('full-access', [QQQ]), events)(
      item({ ...ORDER, side: 'sell', reduceOnly: true }),
    );
    expect(decision.verdict === 'deny' ? decision.reason : '').toContain('kill-switch');
  });

  it('human-approval 下减仓单仍需审批', async () => {
    const decision = await gate(header('human-approval', [QQQ]), [filled(1)])(
      item({ ...ORDER, side: 'sell', reduceOnly: true }),
    );
    expect(decision.verdict).toBe('ask');
  });

  it('human-approval 只回 ask', async () => {
    const decision = await gate(header('human-approval', [QQQ]))(item(ORDER));
    expect(decision.verdict).toBe('ask');
  });

  it('旧的字符串白名单不会被当成不限制', async () => {
    const legacy = {
      ...header('full-access', []),
      policies: {
        risk: {
          version: 1,
          value: { mode: 'full-access', limits: { maxOrderNotional: 1000, symbolAllowlist: ['QQQUSDT'] } },
        },
      },
    } as unknown as ExecutorSessionHeader;
    const decision = await gate(legacy)(item(ORDER));
    expect(decision.verdict === 'deny' ? decision.reason : '').toBe('risk-policy-missing');
  });

  it('没有冻结的 limits 时 fail closed', async () => {
    const sparse = { ...header('full-access', []), policies: {} } as unknown as ExecutorSessionHeader;
    const decision = await gate(sparse)(item(ORDER));
    expect(decision.verdict === 'deny' ? decision.reason : '').toBe('risk-policy-missing');
  });

  it('总闸拉下后拒单', async () => {
    const events = [{ v: 2, seq: 1, at: 500, type: 'risk/kill-switch', data: { latched: true } }] as readonly ExecutorEvent[];
    const decision = await gate(header('full-access', [QQQ]), events)(item(ORDER));
    expect(decision.verdict === 'deny' ? decision.reason : '').toContain('kill-switch');
  });

  it('已有持仓计入净额', async () => {
    const decision = await gate(
      header('full-access', [QQQ], { maxPositionNotional: 900 }),
      [filled(1)],
    )(item(ORDER));
    expect(decision.verdict === 'deny' ? decision.reason : '').toContain('max-position-notional');
  });
});

it('金额单按原金额过审批，不能用伪造股数覆盖名义', async () => {
  const check = gate(header('human-approval', [QQQ]));
  const request = { ...ORDER, type: 'notional', qty: undefined, notional: '999.99' };
  expect(await check(item(request))).toMatchObject({ verdict: 'ask' });
  expect(await check(item({ ...request, notional: '1000.01' }))).toMatchObject({ verdict: 'deny', reason: expect.stringContaining('max-order') });
  expect(await check(item({ ...request, qty: 1 }))).toMatchObject({ verdict: 'deny' });
});

it('部分成交、剩余挂单与改单按本账户计算，改单不能绕过审批或限额', async () => {
  const data = { ...filled(1).data as object, qty: 2, price: 300, status: 'partial' };
  const events = [
    { ...filled(1), type: 'order/partial', data },
    { ...filled(1), seq: 2, type: 'fill/fill', data: { ...data, qty: 1, price: 295, fillId: 'x' } },
    { ...filled(1), seq: 3, type: 'fill/fill', data: { ...data, qty: 1, price: 295, fillId: 'x' } },
    { ...filled(8), seq: 4, data: { ...data, accountId: 'other', filledQty: 8 } },
  ] as ExecutorEvent[];
  const check = gate(header('human-approval', [QQQ], { maxDailyNotional: 1000 }), events);
  const change = (price: number) => ({ ...item({ clientOrderId: 'c1', price }), name: 'order.modify' });
  expect(await check(change(400))).toMatchObject({ verdict: 'ask' });
  expect(await check(change(800))).toMatchObject({ verdict: 'deny' });
  expect(await check(item({ ...ORDER, referencePrice: 405 }))).toMatchObject({ verdict: 'ask' });
  expect(await check(item({ ...ORDER, referencePrice: 406 }))).toMatchObject({ verdict: 'deny' });
  expect(await check({ ...item({ clientOrderId: 'missing', price: 1, dryRun: true }), name: 'order.modify' })).toMatchObject({ verdict: 'deny' });
});

it('先用执行器面值算张数风险，缺少面值时拒绝，不能用币价替代', async () => {
  const check = createExecutorRiskGate({
    sessionOfTarget: () => SESSION, headerOf: () => header('full-access', []), eventsOf: async () => [],
    pricingOf: async () => ({ market: 'inverse-btc', amount: (_ref, _side, qty) => qty * 100 }),
  });
  const args = { ...ORDER, instrument: { venue: 'test', ticker: 'btc', market: 'inverse-btc' }, qty: 10, referencePrice: 60000 };
  expect(await check(item(args))).toEqual({ verdict: 'allow' });
  expect(await check(item({ ...args, qty: 11 }))).toMatchObject({ verdict: 'deny' });
  expect(await gate(header('full-access', []))(item({ ...args, referencePrice: 1 }))).toMatchObject({ verdict: 'deny' });
});

it('只减仓必须方向相反且不能反手，条件单仍需审批', async () => {
  const check = gate(header('human-approval', [QQQ]), [filled(1)]);
  expect(await check(item({ ...ORDER, reduceOnly: true }))).toMatchObject({ verdict: 'deny' });
  expect(await check(item({ ...ORDER, reduceOnly: true, side: 'sell', qty: 2 }))).toMatchObject({ verdict: 'deny' });
  expect(await check(item({ ...ORDER, side: 'sell', reduceOnly: true, type: 'stop-limit', stopPrice: 500, price: 499 }))).toMatchObject({ verdict: 'ask' });
});

function roundTrip(market: string, exit: number) {
  return [600, exit].map((price, i) => ({
    ...filled(1), type: 'fill/fill', seq: i + 1, at: 500 + i,
    data: { ...filled(1).data as object, instrument: { ...QQQ, market }, side: i ? 'sell' : 'buy',
      price, fillId: 'f' + i, clientOrderId: 'order' + i },
  })) as ExecutorEvent[];
}

it('只累计当日平仓损益，连续亏损按已平的委托计算', async () => {
  const events = roundTrip('linear-usdt', 580);
  const config = header('full-access', [], { maxDailyLoss: 10 });
  expect(await gate(config, events, 86_401_000)(item(ORDER))).toEqual({ verdict: 'allow' });
  expect(await gate(config, events)(item(ORDER))).toMatchObject({ reason: expect.stringContaining('max-daily-loss') });
  expect(await gate(header('full-access', [], { pauseAfterConsecutiveLosses: 1 }), events)(item(ORDER)))
    .toMatchObject({ reason: expect.stringContaining('consecutive-losses') });
});

it.each([
  ['linear-usdt', 0.01, 0.2], // 1 张 × 0.01 × (600 - 580)
  ['inverse-btc', 100, 100 * (1 / 580 - 1 / 600)],
] as const)('%s 按结算币计算实际亏损', async (market, size, loss) => {
  const check = (maxDailyLoss: number) => createExecutorRiskGate({
    sessionOfTarget: () => SESSION, headerOf: () => header('full-access', [], { maxDailyLoss }),
    eventsOf: async () => roundTrip(market, 580), now: () => 1000,
    pricingOf: async () => ({ market, amount: (_ref, _side, qty, price) => qty * size * (market === 'inverse-btc' ? 1 : price) }),
  })(item({ ...ORDER, instrument: { ...QQQ, market } }));
  expect(await check(loss * 1.01)).toEqual({ verdict: 'allow' });
  expect(await check(loss * 0.99)).toMatchObject({ reason: expect.stringContaining('max-daily-loss') });
});

it('挂单同样占用单标的仓位，不能拆单绕过', async () => {
  const event = { ...filled(1), type: 'order/ack', data: { ...filled(1).data as object, status: 'ack', filledQty: 0 } } as ExecutorEvent;
  expect(await gate(header('full-access', []), [event])(item(ORDER)))
    .toMatchObject({ reason: expect.stringContaining('max-position-notional') });
});

it('无法确认远端账户可写时，下单和账户设置都拒绝', async () => {
  const h = header('full-access', []);
  const remote = { ...h, accounts: h.accounts.map(a => ({ ...a, mode: 'testnet' as const })) };
  for (const state of [undefined, 'read-only', 'unauthorized', 'unreachable', 'connected'] as const) {
    const check = createExecutorRiskGate({
      sessionOfTarget: () => SESSION, headerOf: () => remote, eventsOf: async () => [],
      pricingOf: async () => state ? { state } : {},
    });
    for (const name of ['order.place', 'account.setMarginMode']) {
      expect(await check({ ...item(ORDER), name })).toMatchObject({ verdict: state === 'connected' ? 'allow' : 'deny' });
    }
  }
});

it('限制杠杆时不能用起始现金替代远端权益，反向合约用报价币比较总敞口', async () => {
  const h = header('full-access', [], { maxLeverage: 3 });
  const remote = { ...h, accounts: h.accounts.map(a => ({ ...a, initialCash: 0.001, mode: 'testnet' as const })) };
  const check = (equity: number | undefined, leverage: number) => createExecutorRiskGate({
    sessionOfTarget: () => SESSION, headerOf: () => remote, eventsOf: async () => [],
    pricingOf: async () => ({ state: 'connected', market: 'inverse-btc', amount: () => 100, equity: async () => equity }),
  })(item({ ...ORDER, instrument: { ...QQQ, market: 'inverse-btc' }, leverage, referencePrice: 50000 }));
  expect(await check(undefined, 1)).toMatchObject({ reason: 'equity-unavailable' });
  expect(await check(0.001, 2)).toEqual({ verdict: 'allow' });
  expect(await check(0.0005, 2)).toMatchObject({ reason: expect.stringContaining('max-leverage') });
  expect(await check(0.001, 4)).toMatchObject({ reason: 'max-leverage' });
});

it('explicit live market orders still require approval and obey limits and supported durations', async () => {
  const base = header('human-approval', [QQQ]);
  const remote = { ...base, accounts: base.accounts.map(account => ({ ...account, mode: 'live' as const })) };
  const check = createExecutorRiskGate({
    sessionOfTarget: () => SESSION, headerOf: () => remote, eventsOf: async () => [],
    pricingOf: async () => ({ state: 'connected', liveMarketOrder: { timeInForces: ['IOC'] } }),
  });
  expect(await check(item({ ...ORDER, timeInForce: 'IOC' }))).toMatchObject({ verdict: 'ask' });
  expect(await check(item({ ...ORDER, timeInForce: 'FOK' }))).toMatchObject({ verdict: 'deny', reason: 'tif-not-supported' });
  expect(await check(item({ ...ORDER, qty: 1e6 }))).toMatchObject({ verdict: 'deny' });
  expect(await check(item({ ...ORDER, type: 'notional', notional: 50 }))).toMatchObject({ reason: 'market-not-allowed-live' });
});

it.each(['testnet', 'live'] as const)('requires human approval for connected %s strategy writes', async mode => {
  const base = header('human-approval', [QQQ]);
  const remote = { ...base, accounts: base.accounts.map(account => ({ ...account, mode })) };
  const check = createExecutorRiskGate({
    sessionOfTarget: () => SESSION, headerOf: () => remote, eventsOf: async () => [],
    pricingOf: async () => ({ state: 'connected' }),
  });
  const call = { ...item(ORDER), actor: 'strategy' as const, strategySessionId: 'remote', admission: 'next-step' as const };
  if (mode === 'live') expect(await check(call)).toEqual({ verdict: 'deny', reason: 'market-not-allowed-live' });
  expect(await check({ ...call, args: { ...ORDER, type: 'limit', price: 10 } })).toMatchObject({ verdict: 'ask' });
  expect(await check({ ...call, name: 'account.setPositionMode' })).toMatchObject({ verdict: 'ask' });
});
