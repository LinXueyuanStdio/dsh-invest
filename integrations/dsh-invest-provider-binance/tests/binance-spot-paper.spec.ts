/**
 * Binance **现货**模拟盘执行器。
 *
 * 与永续分开测：现货没有保证金/杠杆/资金费，费用从 quote cash 扣，持仓只增不减到 0；
 * 用同一根已安装 bar 撮合，并受 instrument.json 的 tick/step/minNotional 约束。
 * @module tests/host/trading/binance-spot-paper
 */

import { describe, expect, it } from 'vitest';
import type { ExecutorScope, OrderIntent, PaperBar, PaperInstrument, TradingAccount } from 'dsh-invest';
import { createBinanceSpotPaperExecutor } from '../src/host/binance-spot-paper.ts';
import { expectExecutionFailure, expectSyncExecutionFailure } from './helpers.ts';

const T0 = 1_700_000_000_000;
const HOUR = 3_600_000;

function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: 'a1', label: 'paper spot', executorId: 'paper:binance:spot', mode: 'paper',
    balance: 10_000, defaultRiskRuleId: 'full-access', createdAt: 1, updatedAt: 1,
    ...overrides,
  };
}

interface DataOptions {
  readonly bars?: Readonly<Record<string, PaperBar>>;
  readonly instrument?: PaperInstrument;
}

function scope(data: DataOptions = {}): ExecutorScope {
  return {
    root: '/tmp/paper-test',
    now: () => T0,
    egress: async () => { throw new Error('paper executor should not read egress'); },
    credentialStore: () => { throw new Error('paper executor should not read credentials'); },
    paper: {
      async instrument() { return data.instrument; },
      async bar(_venue, _marketType, instrumentId) {
        return data.bars?.[instrumentId.replace(/^[A-Za-z0-9_-]+:/, '').replace(/[/_-]/g, '').toUpperCase()];
      },
      async funding() { return undefined; },
    },
  };
}

function bar(price: number, low = price, high = price): PaperBar {
  return { at: T0, open: price, high, low, close: price };
}

function executor(options: { now?: () => number; data?: DataOptions } = {}) {
  return createBinanceSpotPaperExecutor({
    scope: scope(options.data),
    id: 'paper:binance:spot',
    venue: 'binance',
    now: options.now ?? (() => T0),
  });
}

function intent(overrides: Partial<OrderIntent> = {}): OrderIntent {
  return {
    clientOrderId: 'c1', executorSessionId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'market', qty: 0.1, referencePrice: 60_000, basis: 'sig',
    ...overrides,
  } as OrderIntent;
}

describe('Binance 现货 paper 执行器', () => {
  it('与永续执行器分离:现货市场、两种订单', () => {
    const ex = executor();
    expect(ex.id).toBe('paper:binance:spot');
    expect(ex.market).toBe('spot');
    expect(ex.modes).toEqual(['paper']);
    expect(ex.orderTypes).toEqual(['limit', 'market']);
  });

  it('买入扣现金与 10bps 手续费;卖出记已实现盈亏', async () => {
    let price = 60_000;
    const clock = { value: T0 };
    const ex = createBinanceSpotPaperExecutor({
      scope: {
        ...scope({ bars: { BTCUSDT: bar(price) } }),
        paper: {
          async instrument() { return undefined; },
          async bar() { return bar(price); },
          async funding() { return undefined; },
        },
      },
      id: 'paper:binance:spot', venue: 'binance', now: () => clock.value,
    });
    const fill = await ex.place(intent(), account()) as { feeNotional?: number };
    expect(fill.feeNotional).toBeCloseTo(6, 10);

    clock.value += HOUR;
    price = 61_000;
    let snapshot = await ex.snapshotExecutorSession(account(), 'r1');
    expect(snapshot.cash).toBeCloseTo(3_994, 10);
    expect(snapshot.equity).toBeCloseTo(10_094, 10);

    await ex.place(intent({ clientOrderId: 'sell', side: 'sell', qty: 0.05 }), account());
    snapshot = await ex.snapshotExecutorSession(account(), 'r1');
    expect(snapshot.realizedPnl).toBeCloseTo(50, 10);
    expect(snapshot.cash).toBeCloseTo(3_994 + 3_050 - 3.05, 10);
    expect(snapshot.positions[0]).toMatchObject({ qty: 0.05 });
  });

  it('只做多:卖超持仓、reduce-only 买入都拒绝', async () => {
    const ex = executor({ data: { bars: { BTCUSDT: bar(60_000) } } });
    await expectExecutionFailure(
      ex.place(intent({ side: 'sell' }), account()),
      'rejected',
      'insufficient-position',
    );
    await expectExecutionFailure(
      ex.place(intent({ reduceOnly: true }), account()),
      'rejected',
      'reduce-only-no-short',
    );
    await ex.place(intent({ qty: 0.1 }), account());
    await expectExecutionFailure(
      ex.place(intent({ clientOrderId: 'over', side: 'sell', qty: 0.2 }), account()),
      'rejected',
      'insufficient-position',
    );
  });

  it('现金不足拒绝买入', async () => {
    const ex = executor({ data: { bars: { BTCUSDT: bar(60_000) } } });
    await expectExecutionFailure(
      ex.place(intent({ qty: 1 }), account({ balance: 10 })),
      'rejected',
      'insufficient-funds',
    );
  });

  it('标的属于另一个 venue → not-covered(不是裸 Error)', async () => {
    const ex = executor({ data: { bars: { BTCUSDT: bar(60_000) } } });
    await expectExecutionFailure(
      ex.place(intent({ instrumentId: 'OTHER:BTCUSDT' }), account()),
      'not-covered',
      'history-venue-mismatch: OTHER:BTCUSDT 不属于 binance',
    );
  });

  it('限价单只在 bar 的 high/low 穿过时成交', async () => {
    const data = { bars: { BTCUSDT: bar(60_000, 59_500, 60_500) } };
    const ex = executor({ data });
    await expectExecutionFailure(
      ex.place(intent({ type: 'limit', limitPrice: 59_000 }), account()),
      'rejected',
      'paper-limit-not-crossed',
    );
    const fill = await ex.place(intent({ clientOrderId: 'l2', type: 'limit', limitPrice: 59_800 }), account()) as { price: number };
    expect(fill.price).toBe(59_800);
    await expectExecutionFailure(
      ex.place(intent({ clientOrderId: 'l3', type: 'limit', side: 'sell', qty: 0.1, limitPrice: 61_000 }), account()),
      'rejected',
      'paper-limit-not-crossed',
    );
  });

  it('用 instrument.json 的 tick/step/minQty/minNotional 约束', async () => {
    const ex = executor({
      data: { bars: { BTCUSDT: bar(60_000) }, instrument: { tickSize: 0.1, stepSize: 0.001, minQty: 0.001, minNotional: 5 } },
    });
    const fill = await ex.place(intent({ qty: 0.0109 }), account()) as { qty: number; price: number };
    expect(fill.qty).toBe(0.01);
    expect(fill.price).toBe(60_000);
    await expectExecutionFailure(
      ex.place(intent({ clientOrderId: 'tiny', qty: 0.0001 }), account()),
      'rejected',
      'order-too-small',
    );

    const cheap = executor({
      data: { bars: { BTCUSDT: bar(1_000) }, instrument: { stepSize: 0.001, minQty: 0.001, minNotional: 5 } },
    });
    await expectExecutionFailure(
      cheap.place(intent({ clientOrderId: 'notional', qty: 0.001 }), account()),
      'rejected',
      'order-too-small',
    );
  });

  it('没有已安装 bar 时按订单参考价成交', async () => {
    const fill = await executor().place(intent(), account()) as { price: number };
    expect(fill.price).toBe(60_000);
  });

  it('账本交给核心:readState/restoreState 往返', async () => {
    const data = { bars: { BTCUSDT: bar(60_000) } };
    const first = executor({ data });
    await first.place(intent(), account());
    const state = first.readState('r1');
    expect(state).toMatchObject({
      kind: 'spot',
      cash: 3_994,
      positions: [{ instrumentId: 'BTC/USDT', qty: 0.1, avgPrice: 60_000 }],
    });
    const next = executor({ data });
    expect(next.readState('r1')).toBeUndefined();
    next.restoreState('r1', state);
    const snapshot = await next.snapshotExecutorSession(account(), 'r1');
    expect(snapshot.cash).toBeCloseTo(3_994, 10);
    expect(snapshot.positions[0]).toMatchObject({ qty: 0.1, avgPrice: 60_000 });
  });

  it('坏状态/负持仓明确报错,不静默清空', () => {
    const ex = executor();
    expectSyncExecutionFailure(() => ex.restoreState('r1', { cash: 'bad' }), 'venue-error', 'binance-paper-state-corrupt');
    expectSyncExecutionFailure(
      () => ex.restoreState('r1', { cash: 1, positions: [{ instrumentId: 'BTC/USDT', qty: -1, avgPrice: 1 }] }),
      'venue-error',
      'binance-paper-state-corrupt',
    );
  });

  it('没有账本时账户快照就是起始资金 + 空仓', async () => {
    const ex = executor();
    await expect(ex.snapshot(account())).resolves.toMatchObject({ cash: 10_000, positions: [], equity: 10_000, fees: 0 });
  });

  it('没有湖数据面时退回 intent 价格(明确降级,不出网)', async () => {
    const ex = createBinanceSpotPaperExecutor({
      scope: {
        root: '/tmp/paper-test', now: () => T0,
        egress: async () => { throw new Error('unused'); },
        credentialStore: () => { throw new Error('paper executor should not read credentials'); },
      },
      id: 'paper:binance:spot', venue: 'binance', now: () => T0,
    });
    const fill = await ex.place(intent({ referencePrice: 58_888 }), account()) as { price: number };
    expect(fill.price).toBe(58_888);
  });
});

describe('执行面封闭码', () => {
  it('撮合层的私有码也映射到封闭码（message 保留原文）', async () => {
    const broken = executor({ data: { bars: { BTCUSDT: bar(0) } } });
    await expectExecutionFailure(
      broken.place(intent(), account()),
      'not-covered',
      'history-not-installed',
    );
    const noPrice = executor({ data: { bars: { BTCUSDT: bar(60_000, 59_500, 60_500) } } });
    await expectExecutionFailure(
      noPrice.place(intent({ type: 'limit', limitPrice: Number.NaN }), account()),
      'rejected',
      'paper-limit-price-required',
    );
  });

  it('非法的参考价/数量映射到 rejected（私有串留在 message）', async () => {
    // 没有 paper 数据面：走纯本地账本分支，才到得了 qty 校验。
    const bare = createBinanceSpotPaperExecutor({
      scope: {
        root: '/tmp/paper-test',
        now: () => T0,
        egress: async () => { throw new Error('paper executor should not read egress'); },
        credentialStore: () => { throw new Error('paper executor should not read credentials'); },
      },
      id: 'paper:binance:spot',
      venue: 'binance',
      now: () => T0,
    });
    await expectExecutionFailure(
      bare.place(intent({ referencePrice: 0 }), account()),
      'rejected',
      'binance-paper-price-required',
    );
    await expectExecutionFailure(
      bare.place(intent({ qty: 0 }), account()),
      'rejected',
      'binance-paper-qty-invalid',
    );
  });

  it('日线变体：身份 binance-1d，行情读 binance/spot 的 1d', async () => {
    const seen: { venue?: string; market?: string; tf?: string } = {};
    const base = scope({ bars: { BTCUSDT: bar(60_000) } });
    const pinned = {
      ...base,
      paper: {
        ...base.paper!,
        async bar(venue: string, market: string, instrumentId: string, tf?: string) {
          seen.venue = venue; seen.market = market; seen.tf = tf;
          return base.paper!.bar(venue, market, instrumentId, tf);
        },
      },
    } as ExecutorScope;
    const ex = createBinanceSpotPaperExecutor({
      scope: pinned,
      id: 'paper:binance:spot:1d',
      venue: 'binance-1d',
      dataVenue: 'binance',
      timeframe: '1d',
      now: () => T0,
    });
    expect(ex.id).toBe('paper:binance:spot:1d');
    await ex.place(intent(), account());
    expect(seen).toEqual({ venue: 'binance', market: 'spot', tf: '1d' });
  });
});
