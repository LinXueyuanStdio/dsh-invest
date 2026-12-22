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
