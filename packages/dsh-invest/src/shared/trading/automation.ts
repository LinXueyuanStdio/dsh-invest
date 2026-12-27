/**
 * 有限限价策略。调用方持久化每一步的 state 后才投递订单，并以策略 id + slot
 * 作为稳定的订单身份。这里不读时钟、不调交易所，也不推断未确认订单的结果。
 *
 * @module dsh-invest/shared/trading/automation
 */

import type { OrderSide } from './types.ts';

interface TimedPlan {
  readonly qty: number;
  readonly price: number;
  readonly intervalMs: number;
  readonly count: number;
}

/** qty 均为每笔数量。等量定投只买，TWAP 可买可卖，两者都受限价与上一笔成交约束。 */
export type AutomationPlan =
  | { readonly kind: 'grid'; readonly lower: number; readonly upper: number;
    readonly levels: number; readonly qty: number; readonly cycles: number }
  | { readonly kind: 'condition'; readonly direction: 'above' | 'below'; readonly threshold: number;
    readonly side: OrderSide; readonly qty: number; readonly price: number }
  | (TimedPlan & { readonly kind: 'dca' })
  | (TimedPlan & { readonly kind: 'twap'; readonly side: OrderSide });

/** 策略的公开状态，账户凭据与执行日志只留在宿主。 */
export interface AutomationView {
  readonly id: string;
  readonly accountId: string;
  readonly instrument: { readonly venue: string; readonly market: string; readonly ticker: string };
  readonly plan: AutomationPlan;
  readonly status: 'running' | 'completed' | 'blocked' | 'stopped';
  readonly progress?: {
    readonly filled: number;
    readonly pending: number;
    readonly lastPrice?: number;
    readonly lastPriceAt?: number;
  };
  readonly reason?: string;
}

/** 启动实盘时须单独确认。 */
export type AutomationStart = Pick<AutomationView, 'id' | 'accountId' | 'instrument' | 'plan'> & {
  readonly confirmLive?: boolean;
};

/** 仅支持现货和现金证券，不能按这里的名义金额估算合约。 */
export function isAutomationMarket(market: string): boolean {
  return market === 'spot' || market === 'stock' || market === 'us-stock' || market === 'etf';
}

export function isAutomationTicker(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9._/:-]{1,100}$/.test(value) && /[a-zA-Z0-9]/.test(value);
}

/** 每个格子独立记已完成的腿数，偶数下次买，奇数下次卖。其余策略只有第 0 格。 */
export interface AutomationState {
  readonly planKey: string;
  readonly completed: readonly number[];
  readonly pending: readonly string[];
  readonly lastPlacedAt?: number;
  readonly lastPrice?: number;
  readonly lastPriceAt?: number;
  readonly blocked?: string;
}

/** 只取每个 slot 最新的订单回报，filledQty 是累计实际成交量。 */
export interface AutomationOrder {
  readonly slot: string;
  readonly status: string;
  readonly filledQty?: number;
}

export interface AutomationInput {
  readonly now: number;
  readonly price?: number;
  readonly priceAt?: number;
  readonly orders: readonly AutomationOrder[];
}

export interface AutomationPlacement {
  readonly slot: string;
  readonly side: OrderSide;
  readonly qty: number;
  readonly price: number;
}

export interface AutomationStep {
  readonly state: AutomationState;
  readonly status: Exclude<AutomationView['status'], 'stopped'>;
  readonly reason?: string;
  readonly order?: AutomationPlacement;
}

function invalid(field: string): never {
  throw new Error(`invalid-automation-${field}`);
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && value >= 1e-12 && value <= Number.MAX_SAFE_INTEGER;
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function timestamp(value: unknown): value is number {
  return integer(value, 0, Number.MAX_SAFE_INTEGER);
}

type Grid = Extract<AutomationPlan, { kind: 'grid' }>;

/** 相邻两格共用同一价格计算，端点原样保留；交易所的 tick size 仍由执行器校验。 */
function gridPrice(plan: Grid, index: number): number {
  if (index === 0) return plan.lower;
  if (index === plan.levels) return plan.upper;
  return Number((plan.lower + (plan.upper - plan.lower) * index / plan.levels).toPrecision(15));
}

/** 名义本金，网格按每格首笔买单求和，卖出后回补复用该格本金。不含费用。 */
export function automationBudget(plan: AutomationPlan): number {
  if (plan.kind !== 'grid') return plan.price * plan.qty * (plan.kind === 'condition' ? 1 : plan.count);
  return (plan.lower + (plan.upper - plan.lower) * (plan.levels - 1) / (2 * plan.levels)) * plan.levels * plan.qty;
}

/** 对外部输入严格检查，拒收无关字段，避免把方向、价格或计数拼错后悄悄降级。 */
export function parseAutomationPlan(raw: unknown): AutomationPlan {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid('plan');
  const { kind, qty, lower, upper, levels, cycles, direction, threshold, side, price, intervalMs, count } =
    raw as Record<string, unknown>;
  if (!positive(qty)) return invalid('qty');
  let plan: AutomationPlan;
  if (kind === 'grid') {
    if (!positive(lower) || !positive(upper) || upper <= lower) return invalid('range');
    if (!integer(levels, 1, 100)) return invalid('levels');
    if (!integer(cycles, 1, 1000) || levels * cycles > 5000) return invalid('cycles');
    plan = { kind, qty, lower, upper, levels, cycles };
    for (let i = 1; i <= levels; i++) {
      if (gridPrice(plan, i) <= gridPrice(plan, i - 1)) return invalid('precision');
    }
    if (!positive(lower * qty) || !positive(upper * qty)) return invalid('notional');
  } else {
    if (!positive(price)) return invalid('price');
    if (kind === 'condition') {
      if (side !== 'buy' && side !== 'sell') return invalid('side');
      if (direction !== 'above' && direction !== 'below') return invalid('direction');
      if (!positive(threshold)) return invalid('threshold');
      plan = { kind, qty, price, side, direction, threshold };
    } else {
      if (kind !== 'dca' && kind !== 'twap') return invalid('kind');
      if (!integer(count, 1, 1000)) return invalid('count');
      if (!integer(intervalMs, 1000, 365 * 86_400_000)) return invalid('intervalMs');
      if (kind === 'dca') plan = { kind, qty, price, count, intervalMs };
      else {
        if (side !== 'buy' && side !== 'sell') return invalid('side');
        plan = { kind, qty, price, count, intervalMs, side };
      }
    }
    if (!positive(price * qty)) return invalid('notional');
  }
  if (Object.keys(raw).some((key) => !Object.hasOwn(plan, key))) return invalid('field');
  if (!positive(automationBudget(plan))) return invalid('budget');
  return plan;
}

function legCount(plan: AutomationPlan): number {
  return plan.kind === 'grid' ? 2 * plan.cycles : plan.kind === 'condition' ? 1 : plan.count;
}

function slotOf(index: number, leg: number): string {
  return `g${index}n${leg}`;
}

/** 初始状态不生成订单，允许先写入启动记录。 */
export function initialAutomationState(plan: AutomationPlan): AutomationState {
  return {
    planKey: JSON.stringify(parseAutomationPlan(plan)),
    completed: Array.from({ length: plan.kind === 'grid' ? plan.levels : 1 }, () => 0),
    pending: [],
  };
}

/** 只允许恢复与原计划及进度相符的在途单。损坏的状态不可当作新策略重启。 */
export function parseAutomationState(plan: AutomationPlan, raw: unknown): AutomationState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid('state');
  const state = raw as AutomationState;
  const { completed, pending, lastPlacedAt, lastPrice, lastPriceAt, blocked } = state;
  const initial = initialAutomationState(plan);
  if (state.planKey !== initial.planKey || !Array.isArray(completed) || completed.length !== initial.completed.length
    || !Array.isArray(pending) || pending.length > completed.length || new Set(pending).size !== pending.length
    || (blocked !== undefined && (typeof blocked !== 'string' || !blocked))) return invalid('state');
  const total = legCount(plan);
  const possible = new Set<string>();
  for (const [index, leg] of completed.entries()) {
    if (!integer(leg, 0, total)) return invalid('state');
    if (leg < total) possible.add(slotOf(index, leg));
  }
  if (pending.some((slot) => !possible.has(slot))) return invalid('state');
  const placed = pending.length > 0 || completed.some((n) => n > 0);
  if (placed ? !timestamp(lastPlacedAt) : lastPlacedAt !== undefined) return invalid('state');
  if (lastPrice !== undefined || lastPriceAt !== undefined || (plan.kind === 'condition' && placed)) {
    if (plan.kind !== 'condition' || !positive(lastPrice) || !timestamp(lastPriceAt)) return invalid('state');
  }
  return state;
}

function gridOrder(plan: Grid, index: number, leg: number): AutomationPlacement {
  const selling = leg % 2 === 1;
  return {
    slot: slotOf(index, leg),
    side: selling ? 'sell' : 'buy',
    qty: plan.qty,
    price: gridPrice(plan, selling ? index + 1 : index),
  };
}

/** 先平已买的格子；相邻格回报乱序时，不让新单和本策略的反向挂单自成交。 */
function nextGridOrder(plan: Grid, state: AutomationState): AutomationPlacement | undefined {
  const pending = new Set(state.pending);
  let highestBid = 0;
  let lowestAsk = Infinity;
  const available: AutomationPlacement[] = [];
  for (const [index, leg] of state.completed.entries()) {
    if (leg === legCount(plan)) continue;
    const order = gridOrder(plan, index, leg);
    if (!pending.has(order.slot)) available.push(order);
    else if (order.side === 'buy') highestBid = Math.max(highestBid, order.price);
    else lowestAsk = Math.min(lowestAsk, order.price);
  }
  return available.find((order) => order.side === 'sell' && order.price > highestBid)
    ?? available.reverse().find((order) => order.side === 'buy' && order.price < lowestAsk);
}

function blocked(state: AutomationState, reason: string): AutomationStep {
  return { state: { ...state, blocked: reason }, status: 'blocked', reason };
}

/**
 * 一步最多提出一笔限价单。下单前写入 pending，之后只认对应的完整成交。
 * 无回报或 intent 时不重发；部分成交不生成下一腿；异常终态锁住策略，交给人核对。
 */
export function stepAutomation(plan: AutomationPlan, prior: AutomationState | undefined, input: AutomationInput): AutomationStep {
  if (!timestamp(input.now)) return invalid('time');
  const current = prior === undefined ? initialAutomationState(plan) : parseAutomationState(plan, prior);
  if (current.blocked !== undefined) return blocked(current, current.blocked);
  const reports = new Map<string, AutomationOrder>();
  for (const report of input.orders) {
    if (reports.has(report.slot)) return blocked(current, 'duplicate-report');
    reports.set(report.slot, report);
  }
  const completed = [...current.completed];
  const pending = new Set(current.pending);
  let waiting = false;
  for (const [index, leg] of completed.entries()) {
    const slot = slotOf(index, leg);
    if (!pending.has(slot)) continue;
    const report = reports.get(slot);
    if (!report || report.status === 'intent') {
      waiting = true;
      continue;
    }
    const filled = report.filledQty;
    const tolerance = Number.EPSILON * plan.qty * 8;
    if (filled !== undefined && (!Number.isFinite(filled) || filled < 0 || filled > plan.qty + tolerance)) {
      return blocked(current, 'invalid-fill');
    }
    if (report.status === 'ack' || report.status === 'open' || report.status === 'partial') continue;
    if (report.status !== 'filled') return blocked(current, `order-${report.status}`);
    if (filled === undefined || Math.abs(filled - plan.qty) > tolerance) return blocked(current, 'invalid-fill');
    completed[index] = leg + 1;
    pending.delete(slot);
  }
  let state: AutomationState = { ...current, completed, pending: [...pending] };
  if (completed.every((n) => n === legCount(plan))) return { status: 'completed', state };
  if (waiting || (state.lastPlacedAt !== undefined && input.now < state.lastPlacedAt)) return { status: 'running', state };
  let order: AutomationPlacement | undefined;
  if (plan.kind === 'grid') order = nextGridOrder(plan, state);
  else {
    if (pending.size > 0) return { status: 'running', state };
    if (plan.kind === 'condition') {
      const at = input.priceAt ?? input.now;
      const previous = state.lastPrice;
      if (!positive(input.price) || !timestamp(at) || (state.lastPriceAt !== undefined && at <= state.lastPriceAt)) {
        return { status: 'running', state };
      }
      // 宿主传入分钟收盘时间。断档后只播种，避免拿离线前的价格触发一张过期的单。
      const gap = input.priceAt !== undefined && state.lastPriceAt !== undefined && at - state.lastPriceAt > 60_000;
      state = { ...state, lastPrice: input.price, lastPriceAt: at };
      if (previous === undefined || gap || !(plan.direction === 'above'
        ? previous < plan.threshold && input.price >= plan.threshold
        : previous > plan.threshold && input.price <= plan.threshold)) return { status: 'running', state };
    } else if (state.lastPlacedAt !== undefined && input.now - state.lastPlacedAt < plan.intervalMs) {
      return { status: 'running', state };
    }
    order = { slot: slotOf(0, completed[0]!), qty: plan.qty, price: plan.price, side: plan.kind === 'dca' ? 'buy' : plan.side };
  }
  if (!order) return { status: 'running', state };
  if (reports.has(order.slot)) return blocked(state, 'duplicate-slot');
  return {
    status: 'running', order,
    state: { ...state, pending: [...pending, order.slot], lastPlacedAt: input.now },
  };
}
