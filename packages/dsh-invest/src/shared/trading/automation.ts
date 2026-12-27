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

/** VWAP 的 qty 为总量。启动前由宿主按历史量和交易单位生成 slices，之后始终复用。 */
export interface VwapPlan extends TimedPlan {
  readonly kind: 'vwap';
  readonly side: OrderSide;
  readonly slices?: readonly number[];
}

/** 合约方向描述持仓，减仓时委托方向与持仓相反。 */
export interface AutomationContract {
  readonly direction: 'long' | 'short';
  readonly leverage: number;
  readonly reduceOnly: boolean;
}

/** 除 VWAP 外 qty 均为每笔数量。定时订单都受限价与上一笔成交约束。 */
export type AutomationPlan =
  | { readonly kind: 'grid'; readonly lower: number; readonly upper: number;
    readonly levels: number; readonly qty: number; readonly cycles: number }
  | { readonly kind: 'condition'; readonly direction: 'above' | 'below'; readonly threshold: number;
    readonly side: OrderSide; readonly qty: number; readonly price: number }
  | (TimedPlan & { readonly kind: 'dca' })
  | (TimedPlan & { readonly kind: 'twap'; readonly side: OrderSide })
  | VwapPlan;

/** 策略的公开状态，账户凭据与执行日志只留在宿主。 */
export interface AutomationView {
  readonly id: string;
  readonly accountId: string;
  readonly instrument: { readonly venue: string; readonly market: string; readonly ticker: string };
  readonly plan: AutomationPlan;
  readonly contract?: AutomationContract;
  /** 计价币名义本金上限，未扣除杠杆影响。 */
  readonly budget?: number;
  /** 宿主预演给出的预计占用资金。 */
  readonly reserved?: number;
  readonly reserveCurrency?: string;
  readonly notional?: number;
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
export type AutomationStart = Pick<AutomationView, 'id' | 'accountId' | 'instrument' | 'plan' | 'contract' | 'budget'> & {
  readonly confirmLive?: boolean;
};

export function isAutomationContractMarket(market: string): boolean {
  return market === 'perp' || /^(linear|inverse)-[a-z0-9]+$/.test(market);
}

export function isAutomationMarket(market: string): boolean {
  return market === 'spot' || market === 'stock' || market === 'us-stock' || market === 'etf'
    || isAutomationContractMarket(market);
}

export function isAutomationTicker(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9._/:-]{1,100}$/.test(value) && /[a-zA-Z0-9]/.test(value);
}

/** 每个格子独立记已完成的腿数，偶数下次开仓，奇数下次平仓。其余策略只有第 0 格。 */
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
  /** 此单第一次收到受理/成交回报的会话时间，后续部分成交或重启补查不重置。 */
  readonly placedAt?: number;
}

export interface AutomationInput {
  readonly now: number;
  readonly contract?: AutomationContract;
  readonly price?: number;
  readonly priceAt?: number;
  readonly orders: readonly AutomationOrder[];
  /** 只允许消化已到达的回报，禁止再提出委托。 */
  readonly blocked?: string;
}

export interface AutomationPlacement {
  readonly slot: string;
  readonly side: OrderSide;
  readonly leverage?: number;
  readonly reduceOnly?: boolean;
  readonly qty: number;
  readonly price: number;
}

export interface AutomationStep {
  readonly state: AutomationState;
  readonly status: Exclude<AutomationView['status'], 'stopped'>;
  readonly reason?: string;
  readonly order?: AutomationPlacement;
  /** 已消费回报、尚未占用新委托档位。预演拒绝时保留这份进度。 */
  readonly beforeOrder?: AutomationState;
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

/** 返回仓位方向和开平标记唯一确定的下单方向。 */
export function automationSide(contract: AutomationContract): OrderSide {
  return (contract.direction === 'long') !== contract.reduceOnly ? 'buy' : 'sell';
}

function checkedContract(plan: AutomationPlan, raw: unknown): AutomationContract {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid('contract');
  const { direction, leverage, reduceOnly } = raw as Record<string, unknown>;
  if ((direction !== 'long' && direction !== 'short') || typeof reduceOnly !== 'boolean'
    || !integer(leverage, 1, 125) || Object.keys(raw).some((key) => !['direction', 'leverage', 'reduceOnly'].includes(key))) {
    return invalid('contract');
  }
  const contract: AutomationContract = { direction, leverage, reduceOnly };
  if ('side' in plan ? automationSide(contract) !== plan.side : reduceOnly) return invalid('side');
  if (!positive(automationBudget(plan, contract))) return invalid('budget');
  return contract;
}

/** 合约必须显式指定方向、开平和杠杆；现金品种禁止携带合约参数。 */
export function parseAutomationContract(market: string, plan: AutomationPlan, raw: unknown): AutomationContract | undefined {
  if (isAutomationContractMarket(market)) return checkedContract(plan, raw);
  if (!isAutomationMarket(market) || raw !== undefined) return invalid('contract');
  return undefined;
}

export function parseAutomationBudget(raw: unknown): number | undefined {
  if (raw !== undefined && !positive(raw)) return invalid('budget');
  return raw;
}

/** 相邻两格共用同一价格计算，端点原样保留；交易所的 tick size 仍由执行器校验。 */
export function gridPrice(plan: Grid, index: number): number {
  if (index === 0) return plan.lower;
  if (index === plan.levels) return plan.upper;
  return Number((plan.lower + (plan.upper - plan.lower) * index / plan.levels).toPrecision(15));
}

/** 计划总量，网格同一格平仓后重新使用原本金。反向合约用总张数乘执行器提供的面值。 */
export function automationQuantity(plan: AutomationPlan): number {
  if (plan.kind === 'grid') return plan.qty * plan.levels;
  return plan.kind === 'condition' || plan.kind === 'vwap' ? plan.qty : plan.qty * plan.count;
}

/** 现金和线性品种按委托价计算名义本金，不含费用。空网格在每格上沿开仓。 */
export function automationBudget(plan: AutomationPlan, contract?: AutomationContract): number {
  if (plan.kind !== 'grid') return plan.price * automationQuantity(plan);
  const offset = contract?.direction === 'short' ? 1 : -1;
  const average = plan.lower + (plan.upper - plan.lower) * (plan.levels + offset) / (2 * plan.levels);
  return average * automationQuantity(plan);
}

function checkedSlices(qty: number, count: number, raw: unknown): readonly number[] {
  if (!Array.isArray(raw) || raw.length !== count) return invalid('slices');
  // 补偿求和，避免许多小片累计的浮点误差误判总量。
  let sum = 0;
  let correction = 0;
  for (const part of raw) {
    if (!positive(part)) return invalid('slices');
    const adjusted = part - correction;
    const next = sum + adjusted;
    correction = next - sum - adjusted;
    sum = next;
  }
  if (Math.abs(sum - qty) > Number.EPSILON * qty * 8) return invalid('slices');
  return [...raw];
}

/**
 * 每个时间片对应一份历史成交量。用最大余数法分配整数交易单位，同余时先给早片。
 * 缺少历史量、总量不能整分为交易单位或某片不足一手时拒绝启动，避免隐式加量。
 */
export function vwapSlices(plan: VwapPlan, volumes: readonly number[], qtyStep: number): readonly number[] {
  parseAutomationPlan(plan);
  if (volumes.length !== plan.count || !positive(qtyStep)) return invalid('profile');
  const lots = Math.round(plan.qty / qtyStep);
  if (!integer(lots, plan.count, 1e14) || Math.abs(lots * qtyStep - plan.qty) > Number.EPSILON * plan.qty * 4) {
    return invalid('qty-step');
  }
  let total = 0;
  for (const volume of volumes) {
    if (!Number.isFinite(volume) || volume <= 0) return invalid('profile');
    total += volume;
  }
  if (!Number.isFinite(total)) return invalid('profile');
  const weighted = volumes.map((volume) => volume / total * lots);
  const units = weighted.map(Math.floor);
  const remainder = lots - units.reduce((sum, n) => sum + n, 0);
  if (remainder < 0 || remainder > plan.count) return invalid('precision');
  const byRemainder = weighted.map((weight, index) => ({ index, fraction: weight - units[index]! }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of byRemainder.slice(0, remainder)) units[index]!++;
  const slices = units.map((n) => Number((n * qtyStep).toPrecision(15)));
  return checkedSlices(plan.qty, plan.count, slices);
}

/** 对外部输入严格检查，拒收无关字段，避免把方向、价格或计数拼错后悄悄降级。 */
export function parseAutomationPlan(raw: unknown): AutomationPlan {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid('plan');
  const { kind, qty, lower, upper, levels, cycles, direction, threshold, side, price, intervalMs, count, slices } =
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
      if (kind !== 'dca' && kind !== 'twap' && kind !== 'vwap') return invalid('kind');
      if (!integer(count, kind === 'vwap' ? 2 : 1, 1000)) return invalid('count');
      if (!integer(intervalMs, 1000, 365 * 86_400_000)) return invalid('intervalMs');
      if (kind === 'dca') plan = { kind, qty, price, count, intervalMs };
      else {
        if (side !== 'buy' && side !== 'sell') return invalid('side');
        if (kind === 'vwap') {
          if (intervalMs % 60_000 !== 0) return invalid('intervalMs');
          plan = { kind, qty, price, count, intervalMs, side,
            ...(slices === undefined ? {} : { slices: checkedSlices(qty, count, slices) }) };
        } else plan = { kind, qty, price, count, intervalMs, side };
      }
    }
    if (!positive(price * qty)) return invalid('notional');
  }
  if (Object.keys(raw).some((key) => !Object.hasOwn(plan, key))) return invalid('field');
  if (!positive(automationQuantity(plan)) || !positive(automationBudget(plan))) return invalid('budget');
  return plan;
}

function legCount(plan: AutomationPlan): number {
  return plan.kind === 'grid' ? 2 * plan.cycles : plan.kind === 'condition' ? 1 : plan.count;
}

function slotOf(index: number, leg: number): string {
  return `g${index}n${leg}`;
}

/** 初始状态不生成订单，允许先写入启动记录。 */
export function initialAutomationState(plan: AutomationPlan, contract?: AutomationContract): AutomationState {
  const parsed = parseAutomationPlan(plan);
  if (parsed.kind === 'vwap' && !parsed.slices) return invalid('slices');
  return {
    planKey: JSON.stringify(contract === undefined ? parsed : [parsed, checkedContract(parsed, contract)]),
    completed: Array.from({ length: plan.kind === 'grid' ? plan.levels : 1 }, () => 0),
    pending: [],
  };
}

/** 只允许恢复与原计划及进度相符的在途单。损坏的状态不可当作新策略重启。 */
export function parseAutomationState(plan: AutomationPlan, raw: unknown, contract?: AutomationContract): AutomationState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid('state');
  const state = raw as AutomationState;
  const { completed, pending, lastPlacedAt, lastPrice, lastPriceAt, blocked } = state;
  const initial = initialAutomationState(plan, contract);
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

export function gridOrder(plan: Grid, index: number, leg: number, contract?: AutomationContract): AutomationPlacement {
  const closing = leg % 2 === 1;
  const selling = closing !== (contract?.direction === 'short');
  return {
    slot: slotOf(index, leg),
    side: selling ? 'sell' : 'buy',
    qty: plan.qty,
    price: gridPrice(plan, selling ? index + 1 : index),
    ...(contract ? { leverage: contract.leverage, reduceOnly: closing } : {}),
  };
}

/** 先平仓；相邻格回报乱序时，不让新单和本策略的反向挂单自成交。 */
function nextGridOrder(plan: Grid, state: AutomationState, contract?: AutomationContract): AutomationPlacement | undefined {
  const pending = new Set(state.pending);
  let highestBid = 0;
  let lowestAsk = Infinity;
  const available: AutomationPlacement[] = [];
  for (const [index, leg] of state.completed.entries()) {
    if (leg === legCount(plan)) continue;
    const order = gridOrder(plan, index, leg, contract);
    if (!pending.has(order.slot)) available.push(order);
    else if (order.side === 'buy') highestBid = Math.max(highestBid, order.price);
    else lowestAsk = Math.min(lowestAsk, order.price);
  }
  const ask = available.find((order) => order.side === 'sell' && order.price > highestBid);
  const bid = available.reverse().find((order) => order.side === 'buy' && order.price < lowestAsk);
  return contract?.direction === 'short' ? bid ?? ask : ask ?? bid;
}

/** VWAP 的拆分数量已经在初始状态核验；其余策略各次等量。 */
function orderQty(plan: AutomationPlan, leg: number): number {
  return plan.kind === 'vwap' ? plan.slices![leg]! : plan.qty;
}

function singleOrder(plan: Exclude<AutomationPlan, Grid>, leg: number, contract?: AutomationContract): AutomationPlacement {
  return {
    slot: slotOf(0, leg), qty: orderQty(plan, leg), price: plan.price,
    side: contract ? automationSide(contract) : plan.kind === 'dca' ? 'buy' : plan.side,
    ...(contract ? { leverage: contract.leverage, reduceOnly: contract.reduceOnly } : {}),
  };
}

/** 实际发送前，按持久化进度和冻结计划独立还原这一个在途档位的委托。 */
export function pendingAutomationOrder(
  plan: AutomationPlan, state: AutomationState, slot: string, contract?: AutomationContract,
): AutomationPlacement | undefined {
  if (state.blocked || !state.pending.includes(slot)) return undefined;
  for (const [index, leg] of state.completed.entries()) {
    if (slotOf(index, leg) !== slot || leg >= legCount(plan)) continue;
    return plan.kind === 'grid' ? gridOrder(plan, index, leg, contract) : singleOrder(plan, leg, contract);
  }
  return undefined;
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
  const { contract } = input;
  const current = prior === undefined ? initialAutomationState(plan, contract) : parseAutomationState(plan, prior, contract);
  if (current.blocked !== undefined) return blocked(current, current.blocked);
  const reports = new Map<string, AutomationOrder>();
  for (const report of input.orders) {
    if (reports.has(report.slot)) return blocked(current, 'duplicate-report');
    reports.set(report.slot, report);
  }
  const completed = [...current.completed];
  const pending = new Set(current.pending);
  let waiting = false;
  let failure = input.blocked;
  let lastPlacedAt = current.lastPlacedAt;
  for (const [index, leg] of completed.entries()) {
    const slot = slotOf(index, leg);
    if (!pending.has(slot)) continue;
    const report = reports.get(slot);
    if (!report || report.status === 'intent') {
      waiting = true;
      continue;
    }
    if (report.placedAt !== undefined) {
      if (!timestamp(report.placedAt)) {
        failure ??= 'invalid-time';
        continue;
      }
      lastPlacedAt = Math.max(lastPlacedAt ?? 0, report.placedAt);
    }
    const filled = report.filledQty;
    const expected = orderQty(plan, leg);
    const tolerance = Number.EPSILON * expected * 8;
    if (filled !== undefined && (!Number.isFinite(filled) || filled < 0 || filled > expected + tolerance)) {
      failure ??= 'invalid-fill';
      continue;
    }
    if (report.status === 'ack' || report.status === 'open' || report.status === 'partial') continue;
    if (report.status !== 'filled') {
      failure ??= `order-${report.status}`;
      continue;
    }
    if (filled === undefined || Math.abs(filled - expected) > tolerance) {
      failure ??= 'invalid-fill';
      continue;
    }
    completed[index] = leg + 1;
    pending.delete(slot);
  }
  let state: AutomationState = {
    ...current, completed, pending: [...pending], ...(lastPlacedAt === undefined ? {} : { lastPlacedAt }),
  };
  if (failure) return blocked(state, failure);
  if (completed.every((n) => n === legCount(plan))) return { status: 'completed', state };
  if (waiting || (state.lastPlacedAt !== undefined && input.now < state.lastPlacedAt)) return { status: 'running', state };
  let order: AutomationPlacement | undefined;
  if (plan.kind === 'grid') order = nextGridOrder(plan, state, contract);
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
    order = singleOrder(plan, completed[0]!, contract);
  }
  if (!order) return { status: 'running', state };
  if (reports.has(order.slot)) return blocked(state, 'duplicate-slot');
  return {
    status: 'running', order, beforeOrder: state,
    state: { ...state, pending: [...pending, order.slot], lastPlacedAt: input.now },
  };
}
