import { describe, expect, it } from 'vitest';
import {
  automationBudget,
  automationQuantity,
  automationSide,
  initialAutomationState,
  isAutomationContractMarket,
  isAutomationMarket,
  parseAutomationBudget,
  parseAutomationContract,
  parseAutomationPlan,
  parseAutomationState,
  stepAutomation,
  vwapSlices,
  type AutomationOrder,
  type AutomationPlan,
  type AutomationStep,
} from '../../../src/shared/trading/automation.ts';

const grid = { kind: 'grid', lower: 0.1, upper: 0.4, levels: 3, qty: 2, cycles: 2 } as const;
const dca = { kind: 'dca', price: 3.5, qty: 2, count: 3, intervalMs: 1000 } as const;
const twap = { ...dca, kind: 'twap', side: 'sell' } as const;
const condition = { kind: 'condition', direction: 'above', threshold: 20, side: 'sell', qty: 2, price: 19 } as const;
const short = { direction: 'short', leverage: 3, reduceOnly: false } as const;
const long = { direction: 'long', leverage: 2, reduceOnly: false } as const;
const vwap = { ...twap, kind: 'vwap', qty: 1, intervalMs: 60_000 } as const;

function tick(plan: AutomationPlan, previous?: AutomationStep, orders: AutomationOrder[] = [], now = 100): AutomationStep {
  const state = previous === undefined ? undefined : JSON.parse(JSON.stringify(previous.state));
  return stepAutomation(plan, state, { orders, now });
}

function report(step: AutomationStep, status = 'filled', filledQty?: number): AutomationOrder {
  const { slot, qty } = step.order!;
  return { slot, status, filledQty: filledQty ?? (status === 'filled' ? qty : undefined) };
}

describe('有限策略配置和恢复', () => {
  it('按每笔数量计算名义预算，网格重复使用首轮本金', () => {
    expect(['spot', 'stock', 'us-stock', 'etf'].every(isAutomationMarket)).toBe(true);
    expect(isAutomationMarket('prediction')).toBe(false);
    for (const plan of [condition, dca, twap, grid]) expect(parseAutomationPlan(plan)).toEqual(plan);
    expect(automationBudget(grid)).toBeCloseTo(1.2);
    expect(automationBudget(dca)).toBe(21);
    expect(automationBudget(twap)).toBe(21);
    expect(automationBudget(condition)).toBe(38);
  });

  it('拒绝无效金额、方向、无界循环、不可区分的格距、意外参数和过密定时', () => {
    for (const raw of [
      null, [], {}, { ...grid, qty: '1' }, { ...grid, levels: 0 }, { ...grid, lower: 0 },
      { ...grid, cycles: 1.2 }, { ...grid, cycles: 100, levels: 51 }, { ...grid, upper: grid.lower },
      { ...grid, lower: 1, upper: 1 + Number.EPSILON }, { ...grid, qty: Infinity },
      { ...condition, threshold: NaN }, { ...condition, direction: 'up' },
      { ...condition, side: 'short' }, { ...condition, price: 1e-25 }, { ...condition, threshold: -5 },
      { ...twap, side: undefined }, { ...twap, intervalMs: 999 }, { ...dca, count: 1001 },
      { ...dca, count: -2 }, { ...dca, price: 1e15, qty: 5 }, { ...dca, side: 'sell' },
    ]) expect(() => parseAutomationPlan(raw)).toThrow('invalid-automation-');
  });

  it('还原状态时核对计划、每格成交腿数及在途订单，损坏时不能重新开单', () => {
    const state = tick(grid).state;
    expect(parseAutomationState(grid, state)).toEqual(state);
    expect(() => parseAutomationState({ ...grid, qty: 4 }, state)).toThrow('invalid-automation-state');
    for (const broken of [
      null, { ...state, pending: [] }, { ...state, pending: ['g0n1'] },
      { ...state, pending: [...state.pending, ...state.pending] },
      { ...state, completed: [] }, { ...state, completed: [-1, 0, 0] }, { ...state, completed: [5, 0, 0] },
      { ...state, lastPlacedAt: undefined }, { ...state, lastPrice: 5 },
    ]) expect(() => parseAutomationState(grid, broken)).toThrow('invalid-automation-state');
  });
});

describe('合约方向和风险上限', () => {
  it('合约市场必须显式确认方向、开平和杠杆，现金拒收合约配置', () => {
    for (const market of ['linear-usdt', 'linear-usdc', 'inverse-btc', 'perp']) {
      expect(isAutomationMarket(market)).toBe(true);
      expect(isAutomationContractMarket(market)).toBe(true);
      expect(parseAutomationContract(market, grid, short)).toEqual(short);
      expect(() => parseAutomationContract(market, grid, undefined)).toThrow();
    }
    expect(isAutomationContractMarket('linear-')).toBe(false);
    expect(parseAutomationContract('stock', grid, undefined)).toBeUndefined();
    expect(() => parseAutomationContract('spot', twap, short)).toThrow();
    for (const raw of [
      null, { ...short, direction: 'sell' }, { ...short, reduceOnly: 'false' }, { ...short, leverage: 0 },
      { ...short, leverage: 1.5 }, { ...short, leverage: 126 }, { ...short, reduceOnly: true }, { ...short, side: 'sell' },
    ]) expect(() => parseAutomationContract('inverse-btc', grid, raw)).toThrow();
    expect(parseAutomationBudget(50)).toBe(50);
    expect(parseAutomationBudget(undefined)).toBeUndefined();
    for (const raw of [null, NaN, -1, 0, '50', Infinity]) expect(() => parseAutomationBudget(raw)).toThrow();
  });

  it('空网格按上沿首卖，下沿买回只减仓，下一轮恢复开仓；恢复后不可改变方向或杠杆', () => {
    expect(automationBudget(grid, short)).toBeCloseTo(1.8);
    expect(automationBudget(grid, long)).toBeCloseTo(1.2);
    expect(automationQuantity(grid)).toBe(6);
    expect(automationQuantity(twap)).toBe(6);
    const sell = stepAutomation(grid, undefined, { now: 1, orders: [], contract: short });
    expect(sell.order).toMatchObject({ side: 'sell', price: 0.2, qty: 2, reduceOnly: false, leverage: 3 });
    const cover = stepAutomation(grid, sell.state, { now: 2, orders: [report(sell)], contract: short });
    expect(cover.order).toMatchObject({ side: 'buy', price: 0.1, qty: 2, reduceOnly: true, leverage: 3 });
    const next = stepAutomation(grid, cover.state, { now: 3, orders: [report(cover)], contract: short });
    expect(next.order).toMatchObject({ side: 'sell', price: 0.2, reduceOnly: false, leverage: 3 });
    expect(() => parseAutomationState(grid, sell.state, long)).toThrow();
    expect(() => parseAutomationState(grid, sell.state, { ...short, leverage: 4 })).toThrow();
    expect(() => parseAutomationState(grid, sell.state)).toThrow();
  });

  it('多网格卖出腿只能减仓，定投支持分批开空', () => {
    const buy = stepAutomation(grid, undefined, { now: 1, orders: [], contract: long });
    expect(buy.order).toMatchObject({ side: 'buy', price: 0.3, reduceOnly: false });
    const sell = stepAutomation(grid, buy.state, { now: 2, orders: [report(buy)], contract: long });
    expect(sell.order).toMatchObject({ side: 'sell', price: 0.4, reduceOnly: true });
    const open = stepAutomation(dca, undefined, { now: 1, orders: [], contract: short });
    expect(open.order).toMatchObject({ side: 'sell', qty: 2, reduceOnly: false, leverage: 3 });
    expect(() => parseAutomationContract('perp', dca, { ...short, reduceOnly: true })).toThrow();
  });

  it('条件和拆单按持仓方向及开平推导买卖，不能静默翻转委托方向', () => {
    const trim = { ...long, reduceOnly: true };
    expect(automationSide(trim)).toBe('sell');
    expect(automationSide({ ...short, reduceOnly: true })).toBe('buy');
    for (const plan of [condition, twap, vwap]) {
      expect(parseAutomationContract('perp', plan, trim)).toEqual(trim);
      expect(() => parseAutomationContract('perp', plan, long)).toThrow('invalid-automation-side');
    }
    expect(() => stepAutomation(twap, undefined, { now: 1, orders: [], contract: long })).toThrow();
    const seed = stepAutomation(condition, undefined, { now: 1, orders: [], contract: trim, price: 19 });
    const exit = stepAutomation(condition, seed.state, { now: 2, orders: [], contract: trim, price: 21 });
    expect(exit.order).toMatchObject({ side: 'sell', reduceOnly: true, leverage: 2 });
  });
});

describe('按历史成交量分配 VWAP 限价单', () => {
  it('按总量计算名义金额和笔数，余数分配后仍按数量步长对齐', () => {
    expect(automationQuantity(vwap)).toBe(1);
    expect(automationBudget(vwap)).toBe(3.5);
    expect(vwapSlices(vwap, [2, 5, 3], 0.1)).toEqual([0.2, 0.5, 0.3]);
    expect(vwapSlices(vwap, [1, 1, 1], 0.1)).toEqual([0.4, 0.3, 0.3]);
    const slices = vwapSlices({ ...vwap, qty: 1.05 }, [1, 2, 4], 0.05);
    expect(slices).toEqual([0.15, 0.3, 0.6]);
  });

  it('历史量不可用、步长不齐、单片不足一步及伪造总量时拒绝执行', () => {
    for (const volumes of [[1, 2], [1, 0, 1], [1, NaN, 1], [1, 90, 1]]) {
      expect(() => vwapSlices(vwap, volumes, 0.1)).toThrow();
    }
    for (const qtyStep of [0, 0.3, 0.5, Infinity]) expect(() => vwapSlices(vwap, [1, 1, 1], qtyStep)).toThrow();
    for (const slices of [[1, 1, 1], [0.4, 0.6], [1, 0, 0], [0.5, -0.5, 1]]) {
      expect(() => parseAutomationPlan({ ...vwap, slices })).toThrow();
    }
    expect(() => parseAutomationPlan({ ...vwap, intervalMs: 61_000 })).toThrow();
    expect(() => initialAutomationState(vwap)).toThrow('invalid-automation-slices');
  });

  it('启动时冻结分片，按本片真实成交数量推进，重启不换权重也不追单', () => {
    const plan = { ...vwap, slices: vwapSlices(vwap, [2, 5, 3], 0.1) };
    const first = tick(plan);
    expect(first.order).toMatchObject({ side: 'sell', qty: 0.2 });
    expect(tick(plan, first, [report(first, 'filled', 1)], 60_100).status).toBe('blocked');
    expect(tick(plan, first, [report(first, 'partial', 0.1)], 60_100).order).toBeUndefined();
    const next = tick(plan, first, [report(first)], 190_000);
    expect(next.order?.qty).toBe(0.5);
    expect(tick(plan, next, [report(next)], 190_001).order).toBeUndefined();
    const last = tick(plan, next, [report(next)], 250_000);
    expect(last.order?.qty).toBe(0.3);
    expect(tick(plan, last, [report(last)], 310_000).status).toBe('completed');
    expect(() => parseAutomationState({ ...plan, slices: [0.3, 0.3, 0.4] }, next.state)).toThrow();
  });
});

describe('按成交推进的现货网格', () => {
  it('先挂最高买格，回报未到或在审批中不推进，确认挂单后每一步只挂一笔', () => {
    const state = initialAutomationState(grid);
    const first = stepAutomation(grid, state, { now: 100, orders: [] });
    expect(state.pending).toEqual([]);
    expect(first.order).toMatchObject({ side: 'buy', price: 0.3, qty: 2 });
    expect(tick(grid).order).toEqual(first.order);
    expect(tick(grid, first).order).toBeUndefined();
    expect(tick(grid, first, [report(first, 'intent')]).order).toBeUndefined();
    const second = tick(grid, first, [report(first, 'ack')]);
    expect(second.order).toMatchObject({ side: 'buy', price: 0.2 });
    const third = tick(grid, second, [report(first, 'ack'), report(second, 'ack')]);
    expect(third.order).toMatchObject({ side: 'buy', price: 0.1 });
    expect(new Set(third.state.pending).size).toBe(3);
    expect(tick(grid, third, [first, second, third].map((s) => report(s, 'ack'))).order).toBeUndefined();
  });

  it('部分成交等待，完整成交才在上一格卖出，卖完回补，达到循环数后不再下单', () => {
    const plan = { ...grid, levels: 1 };
    const buy = tick(plan);
    const partial = tick(plan, buy, [report(buy, 'partial', 1)]);
    expect(partial.order).toBeUndefined();
    const sell = tick(plan, partial, [report(buy)]);
    expect(sell.order).toMatchObject({ side: 'sell', price: 0.4, qty: 2 });
    const next = tick(plan, sell, [report(buy), report(sell)]);
    expect(next.order).toMatchObject({ side: 'buy', price: 0.1 });
    const last = tick(plan, next, [report(next)]);
    expect(new Set([buy, sell, next, last].map((s) => s.order?.slot)).size).toBe(4);
    const done = tick(plan, last, [report(last)]);
    expect(done).toMatchObject({ status: 'completed', state: { completed: [4], pending: [] } });
    expect(tick(plan, done, [report(last)])).toEqual(done);
  });

  it('乱序成交时不向相邻格挂单的同价位反向下单', () => {
    const plan = { ...grid, levels: 2 };
    const upper = tick(plan);
    const lower = tick(plan, upper, [report(upper, 'ack')]);
    const wait = tick(plan, lower, [report(upper, 'ack'), report(lower)]);
    expect(wait.order).toBeUndefined();
    const sell = tick(plan, wait, [report(upper)]);
    expect(sell.order).toMatchObject({ side: 'sell', price: upper.order!.price });
    const otherSell = tick(plan, sell, [report(sell, 'ack')]);
    expect(otherSell.order).toMatchObject({ side: 'sell', price: plan.upper });
    expect(tick(plan, otherSell, [report(sell, 'ack'), report(otherSell)]).order).toBeUndefined();
  });

  it('未知、撤销、拒单、实际数量偏差或重复回报均中断，不能自动重启', () => {
    const first = tick(grid);
    for (const orders of [
      [report(first, 'unknown')], [report(first, 'expired')], [report(first, 'rejected')],
      [report(first, 'canceled', 1)], [report(first, 'filled', 1)], [report(first, 'filled', 3)],
      [{ slot: first.order!.slot, status: 'filled' }], [report(first), report(first)],
    ]) {
      const result = tick(grid, first, orders);
      expect(result.status).toBe('blocked');
      expect(result.order).toBeUndefined();
      expect(tick(grid, result, [report(first)])).toEqual(result);
    }
    expect(tick(grid, undefined, [report(first)]).reason).toBe('duplicate-slot');
  });

  it('同批回报中一档被拒也记入另一档的完整成交，保留部分成交的挂单', () => {
    const first = tick(grid);
    const second = tick(grid, first, [report(first, 'ack')]);
    const third = tick(grid, second, [report(first, 'ack'), report(second, 'ack')]);
    const result = tick(grid, third, [report(third, 'rejected'), report(second, 'partial', 1), report(first)]);
    expect(result.status).toBe('blocked');
    expect(result.state.completed).toEqual([0, 0, 1]);
    expect(result.state.pending).toContain(second.order!.slot);
    expect(result.state.pending).not.toContain(first.order!.slot);
  });
});

describe('一次性穿越条件', () => {
  it('先采基线，忽略乱序、重复和无效价格，断档重新播种，只触发一次', () => {
    function observe(prior: AutomationStep | undefined, price: number, priceAt: number) {
      return stepAutomation(condition, prior?.state, { now: priceAt, price, priceAt, orders: [] });
    }
    const seed = observe(undefined, 22, 0);
    expect(seed.order).toBeUndefined();
    const low = observe(seed, 18, 60_000);
    expect(observe(low, 20, 30_000)).toEqual(low);
    expect(observe(low, 20, 60_000)).toEqual(low);
    expect(observe(low, Infinity, 120_000)).toEqual(low);
    const gap = observe(low, 21, 180_000);
    expect(gap.order).toBeUndefined();
    const next = observe(gap, 18, 240_000);
    const order = observe(next, 20, 300_000);
    expect(order.order).toMatchObject({ side: 'sell', qty: 2, price: 19 });
    expect(observe(order, 21, 360_000).order).toBeUndefined();
    expect(tick(condition, order, [report(order)], 380_000).status).toBe('completed');
  });

  it('向下穿越也必须从阈值上方到达阈值或以下', () => {
    const plan = { ...condition, direction: 'below', side: 'buy' } as const;
    const seed = stepAutomation(plan, undefined, { now: 1, price: 21, orders: [] });
    expect(stepAutomation(plan, seed.state, { now: 2, price: 20, orders: [] }).order?.side).toBe('buy');
  });
});

describe('定投和等量限价拆单', () => {
  it.each([dca, twap, { ...vwap, slices: [0.2, 0.5, 0.3] }])('$kind 等待审批不计入委托间隔', (plan) => {
    const first = tick(plan);
    const placedAt = 65_000;
    const accepted = tick(plan, first, [{ ...report(first, 'ack'), placedAt }], placedAt);
    const done = tick(plan, accepted, [report(first)], placedAt + 1);
    expect(done.state.lastPlacedAt).toBe(placedAt);
    expect(done.order).toBeUndefined();
    expect(tick(plan, done, [], placedAt + plan.intervalMs - 1).order).toBeUndefined();
    expect(tick(plan, done, [], placedAt + plan.intervalMs).order).toBeDefined();
  });

  it.each([dca, twap])('$kind 要求上笔成交和足够间隔，重启后不突发追单', (plan) => {
    const first = tick(plan);
    expect(first.order).toMatchObject({ side: plan.kind === 'twap' ? 'sell' : 'buy', qty: 2, price: 3.5 });
    expect(tick(plan, first, [report(first, 'partial', 1)], 9000).order).toBeUndefined();
    const waiting = tick(plan, first, [report(first)], 1099);
    expect(waiting.order).toBeUndefined();
    const second = tick(plan, waiting, [], 9000);
    expect(second.order?.slot).not.toEqual(first.order?.slot);
    expect(tick(plan, second, [report(second)], 9001).order).toBeUndefined();
    const last = tick(plan, second, [report(second)], 10_000);
    expect(tick(plan, last, [report(last)], 11_000).status).toBe('completed');
  });
});
