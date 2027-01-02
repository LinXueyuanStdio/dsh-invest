/**
 * 执行会话的下单前风控：读 header 里冻结的 `policies.risk`，按**净持仓**判一笔 order.place。
 *
 * gate 面不带会话维度，只有 item.target；所以这里按 target 反查会话，再用该会话
 * header 的 limits 与它自己的日志折叠出仓位/日计数。审批仍然只是「ask」，收口由 loop 的
 * approval gate 做 —— 本模块不写任何 approval 事件。
 *
 * @module dsh-invest/host/trading/executor-session-risk
 */

import type {
  ActionTarget, ComposedAccount,
  ExecutorEvent,
  ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';
import type { InboxItem } from 'dsh-invest-executor';
import type { RiskGate } from 'dsh-invest-executor-loop';
import { checkRiskLimits, type RiskInput } from './risk.ts';
import { automationOrderAllowed } from './automation-runtime.ts';
import { canonicalInstrument, contractPositionIssue } from './automation-capital.ts';
import { isAutomationContractMarket } from '../../shared/trading/automation.ts';
import type { TradingAccountSnapshot, TradingExecutor } from './executors.ts';
import { orderInstrumentRefOf } from './executor-adapter.ts';
import { normalizeRiskLimits } from '../../shared/trading/schema.ts';
import type { OrderIntent, RiskLimits, OrderInstrumentRef } from '../../shared/trading/types.ts';

const DAY_MS = 86_400_000;
const APPROVAL_TIMEOUT_MS = 120_000;

/** 一条会话的日志折叠结果；只保留判风控要用的那部分。 */
interface SessionBook {
  readonly positions: Map<string, { qty: number; cost: number; instrument: OrderInstrumentRef }>;
  realized: number;
  consecutiveLosses: number;
  filledNotional: number;
  acceptedOrders: number;
  pnl: number;
  killSwitch: boolean;
  /** 每个结构化标的最后一条成交价；市价单缺 referencePrice 时只用于名义判定。 */
  lastPrice: Map<string, number>;
}

interface Pricing {
  readonly liveMarketOrder?: TradingExecutor['liveMarketOrder'];
  canonicalTicker?(ticker: string): string;
  snapshot?(): Promise<TradingAccountSnapshot>;
  readonly state?: RiskInput['account']['state'];
  equity?(): Promise<number | undefined>;
  readonly market?: string;
  amount?(instrument: OrderInstrumentRef, side: 'buy' | 'sell', qty: number, price: number): number | Promise<number>;
}

export interface ExecutorRiskGateOptions {
  readonly pricingOf?: (account: ComposedAccount) => Promise<Pricing>;
  readonly sessionOfTarget: (target: ActionTarget) => string | undefined;
  readonly headerOf: (executorSessionId: string) => ExecutorSessionHeader | undefined;
  readonly eventsOf: (executorSessionId: string) => Promise<readonly ExecutorEvent[]>;
  readonly now?: () => number;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/**
 * 正数参数。票据把 qty/price 作为字符串发出来，agent 发数字；风控和后端适配器
 * （`executor-adapter.ts` 的同名函数）必须是同一套收窄，否则同一个订单在人点与
 * agent 两条路上会得到不同结论。
 */
function positive(value: unknown): number | undefined {
  if (typeof value === 'string' && !/^\d+(\.\d+)?$/.test(value)) return undefined;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function dayOf(at: number): number {
  return Math.floor(at / DAY_MS);
}

function instrumentKey(instrument: OrderInstrumentRef): string {
  return `${instrument.venue}\u0000${instrument.market ?? ''}\u0000${instrument.ticker}`;
}

function lastPriceOf(book: SessionBook, instrument: OrderInstrumentRef): number | undefined {
  const exact = book.lastPrice.get(instrumentKey(instrument));
  if (exact !== undefined) return exact;
  /* 同一标的的市场段可能一边缺省（票据只给 ticker）：按 venue + ticker 兜一次，仍不拆字符串。 */
  for (const [key, price] of book.lastPrice) {
    const [venue, , ticker] = key.split('\u0000');
    if (venue === instrument.venue && ticker === instrument.ticker) return price;
  }
  return undefined;
}

/** 反向合约的成本保存为价格倒数，平仓损益直接以结算币计。 */
function applyFill(book: SessionBook, instrument: OrderInstrumentRef, side: string, qty: number, price: number,
  size: number, inverse: boolean): number | undefined {
  const key = instrumentKey(instrument);
  book.lastPrice.set(key, price);
  const entry = book.positions.get(key) ?? { qty: 0, cost: 0, instrument };
  const unit = inverse ? 1 / price : price;
  let remaining = qty;
  const sign = side === 'buy' ? 1 : -1;
  let realized: number | undefined;
  if (entry.qty !== 0 && Math.sign(entry.qty) !== sign) {
    const closed = Math.min(Math.abs(entry.qty), remaining);
    const average = entry.cost / entry.qty;
    realized = (inverse ? average - unit : unit - average) * size * closed * Math.sign(entry.qty);
    if (!Number.isFinite(realized)) throw new Error('invalid-pnl');
    book.realized += realized;
    entry.qty -= closed * Math.sign(entry.qty);
    entry.cost = entry.qty * average;
    remaining -= closed;
  }
  if (remaining > 0) {
    entry.qty += sign * remaining;
    entry.cost += sign * remaining * unit;
  }
  book.positions.set(key, entry);
  return realized;
}

type Row = Record<string, unknown>;

async function amountOf(pricing: Pricing, instrument: OrderInstrumentRef, side: 'buy' | 'sell', qty: number, price: number) {
  if (pricing.market && instrument.market && pricing.market !== instrument.market) throw new Error('market-mismatch');
  if (!pricing.amount && (pricing.market ?? instrument.market)?.startsWith('inverse-')) throw new Error('missing-face-value');
  const value = pricing.amount ? await pricing.amount(instrument, side, qty, price) : qty * price;
  if (!Number.isFinite(value) || value <= 0) throw new Error('invalid-notional');
  return Number(value.toPrecision(15));
}

/** 按成交去重。只有没有逐笔事实的旧订单才使用累计回报，不能把成交和终态再相加。 */
async function foldBook(events: readonly ExecutorEvent[], at: number, account: ComposedAccount, pricing: Pricing) {
  const book: SessionBook = {
    positions: new Map(), realized: 0, consecutiveLosses: 0, filledNotional: 0, acceptedOrders: 0, pnl: 0, killSwitch: false, lastPrice: new Map(),
  };
  const today = dayOf(at);
  const orders = new Map<string, Row>();
  const seen = new Set<string>();
  const totals = new Map<string, number>();
  const counted = new Set<string>();
  const fills: { data: Row; time: number; id: string }[] = [];
  for (const event of events) {
    const data = record(event.data);
    if (!data) continue;
    if (event.type === 'risk/kill-switch') book.killSwitch = data['latched'] === true;
    if (data['accountId'] !== account.accountId || data['executorId'] !== account.executorId) continue;
    const id = String(data['clientOrderId'] ?? data['orderId'] ?? '');
    if (event.type.startsWith('order/') && id) {
      const status = event.type.slice(6);
      orders.set(id, { ...orders.get(id), ...data, status, at: event.at });
      if (dayOf(event.at) === today && (status === 'ack' || status === 'filled' || status === 'partial')) counted.add(id);
    }
    if (event.type !== 'fill/fill') continue;
    const fillId = String(data['fillId'] ?? event.seq);
    if (seen.has(fillId)) continue;
    seen.add(fillId);
    totals.set(id, (totals.get(id) ?? 0) + (positive(data['qty']) ?? 0));
    fills.push({ data, time: event.at, id });
  }
  for (const [id, order] of orders) {
    const cumulative = positive(order['filledQty']) ?? (order['status'] === 'filled' ? positive(order['qty']) : undefined);
    if (!cumulative) continue;
    const missing = cumulative - (totals.get(id) ?? 0);
    if (missing > 1e-12) {
      if (account.mode !== 'paper') throw new Error('missing-execution-price');
      fills.push({ data: { ...order, qty: missing }, time: Number(order['at']), id });
    }
  }
  const outcomes = new Map<string, number>();
  for (const { data, time, id } of fills) {
    const order = orders.get(id);
    const ref = orderInstrumentRefOf(data['instrument'] ?? order?.['instrument'], pricing.market);
    const instrument = ref && canonicalInstrument(ref, pricing.canonicalTicker);
    const side = data['side'] ?? order?.['side'];
    const qty = positive(data['qty']);
    const price = positive(data['price']);
    if (!instrument || !qty || !price || (side !== 'buy' && side !== 'sell')) throw new Error('invalid-fill');
    const market = pricing.market ?? instrument.market;
    const inverse = market?.startsWith('inverse-') === true;
    const linear = market?.startsWith('linear-') === true;
    const amount = await amountOf(pricing, instrument, side, qty, price);
    const size = inverse ? amount / qty : linear ? amount / (qty * price) : 1;
    const realized = applyFill(book, instrument, side, qty, price, size, inverse);
    if (dayOf(time) === today) {
      book.filledNotional += amount;
      book.pnl += realized ?? 0;
    }
    if (realized !== undefined) {
      const net = (outcomes.get(id) ?? 0) + realized;
      outcomes.delete(id);
      outcomes.set(id, net);
    }
  }
  for (const net of outcomes.values()) book.consecutiveLosses = net < 0 ? book.consecutiveLosses + 1 : 0;
  book.acceptedOrders = counted.size;
  return { book, orders, totals };
}

function limitsOf(header: ExecutorSessionHeader | undefined): { limits: RiskLimits; mode: string } | undefined {
  const value = record(header?.policies['risk']?.value);
  if (value === undefined) return undefined;
  const rawLimits = record(value['limits']);
  const limits = normalizeRiskLimits(rawLimits);
  /*
   * 旧的字符串白名单会被规整掉。少一项就等于放宽限制，所以这里按「策略缺失」
   * 处理（gate 会 deny），不带着空表把会话当成不限制标的。
   */
  const rawAllowlist = rawLimits?.['symbolAllowlist'];
  if (rawAllowlist !== undefined && (!Array.isArray(rawAllowlist) || rawAllowlist.length !== limits.symbolAllowlist.length)) {
    return undefined;
  }
  return {
    limits,
    mode: typeof value['mode'] === 'string' ? value['mode'] : 'human-approval',
  };
}

function intentOf(
  args: Record<string, unknown>,
  item: Pick<InboxItem, 'actionId' | 'rationale'>,
  executorSessionId: string,
  accountId: string,
  lastPriceOf: (instrument: OrderInstrumentRef) => number | undefined,
): OrderIntent | undefined {
  const instrument = orderInstrumentRefOf(args['instrument']);
  const side = args['side'] === 'buy' ? 'buy' as const : args['side'] === 'sell' ? 'sell' as const : undefined;
  const entry = args['type'];
  const group = entry === 'bracket' || entry === 'oco' || entry === 'oto';
  const price = positive(args['price']);
  const limit = entry === 'limit' || entry === 'stop-limit' || entry === 'take-profit-limit' || (group && price !== undefined);
  if (!limit && !group && entry !== 'market' && entry !== 'notional' && entry !== 'stop-market'
    && entry !== 'take-profit-market' && entry !== 'trailing-stop') return undefined;
  if (!instrument || !side) return undefined;
  const referencePrice = positive(args['referencePrice']);
  const notional = positive(args['notional']);
  if (args['notional'] !== undefined && (!notional || args['qty'] !== undefined)) return undefined;
  if (entry === 'notional' && !notional) return undefined;
  const estimate = limit ? price : referencePrice ?? price;
  const qty = notional && estimate ? notional / estimate : positive(args['qty']);
  if (!qty || !Number.isFinite(qty)) return undefined;
  const leverage = positive(args['leverage']);
  const base = {
    clientOrderId: typeof args['clientOrderId'] === 'string' ? args['clientOrderId'] : `${executorSessionId}-${item.actionId}`,
    executorSessionId,
    accountId,
    instrument,
    side,
    qty,
    ...(notional === undefined ? {} : { notional }),
    basis: typeof args['basis'] === 'string' ? args['basis'] : (item.rationale ?? ''),
    ...(args['reduceOnly'] === true ? { reduceOnly: true as const } : {}),
    ...(leverage === undefined ? {} : { leverage }),
  };
  if (limit) {
    return price === undefined ? undefined : { ...base, type: 'limit', limitPrice: price };
  }
  /*
   * 市价单没有价格输入；票据通常带 referencePrice。关闭仓位这类入口可能只带
   * qty/side，用同一标的的最后成交价作名义参考（成交价仍由执行器决定）。
   */
  const reference = referencePrice ?? price ?? lastPriceOf(instrument);
  return reference === undefined ? undefined : { ...base, type: 'market', referencePrice: reference };
}

/**
 * 造一个执行会话的 pretrade 风控门。
 * @param options - 会话反查、header、日志与时钟。
 * @returns RiskGate：allow / deny{reason} / ask{request}。
 */
export function createExecutorRiskGate(options: ExecutorRiskGateOptions): RiskGate {
  const now = options.now ?? Date.now;
  return async (item) => {
    const setting = item.name === 'account.setMarginMode' || item.name === 'account.setPositionMode';
    const modifying = item.name === 'order.modify';
    if (!setting && !modifying && item.name !== 'order.place') return { verdict: 'allow' };
    const executorSessionId = options.sessionOfTarget(item.target);
    if (executorSessionId === undefined) return { verdict: 'deny', reason: 'session-unresolved' };
    const args = record(item.args);
    if (args === undefined) return { verdict: 'deny', reason: 'bad-args' };
    // 预演不产生订单：闸门放行，限额判定由调用方按 snapshot 的 policy 自查。
    if (!setting && !modifying && args['dryRun'] === true) return { verdict: 'allow' };
    const header = options.headerOf(executorSessionId);
    const policy = limitsOf(header);
    if (policy === undefined) return { verdict: 'deny', reason: 'risk-policy-missing' };
    const target = item.target;
    if (target.kind !== 'executor') return { verdict: 'deny', reason: 'unsupported-target' };
    const account = header?.accounts.find((a) => a.accountId === target.accountId && a.executorId === target.executorId);
    if (!account) return { verdict: 'deny', reason: 'account-mismatch' };
    const { accountId } = account;
    const at = now();
    try {
      const pricing = await options.pricingOf?.(account) ?? {};
      const state = account.mode === 'paper' ? 'connected' : pricing.state;
      if (state !== 'connected') return { verdict: 'deny', reason: 'account-unavailable' };
      const events = await options.eventsOf(executorSessionId);
      // 审批通过后仍会重过风险门。等待期间策略可能已经停用。
      if (!automationOrderAllowed(events, item.actionId)) return { verdict: 'deny', reason: 'automation-inactive' };
      if (setting) {
        const latched = events.reduce((prior, event) => event.type === 'risk/kill-switch'
          ? record(event.data)?.['latched'] === true : prior, false);
        if (latched) return { verdict: 'deny', reason: 'kill-switch: latched' };
        if (policy.mode !== 'human-approval') return { verdict: 'allow' };
        return { verdict: 'ask', request: { policy: 'human', deadline: at + APPROVAL_TIMEOUT_MS, summary: '账户设置前需要人工确认' } };
      }
      const { book, orders, totals } = await foldBook(events, at, account, pricing);
      if (book.killSwitch) return { verdict: 'deny', reason: 'kill-switch: latched' };
      const changeId = modifying ? args['clientOrderId'] : undefined;
      let request = args;
      let found = false;
      let openNotional = 0;
      const pending = new Map<string, number>();
      for (const [id, order] of orders) {
        if (!modifying && id === (args['clientOrderId'] ?? executorSessionId + '-' + item.actionId)) {
          return { verdict: 'deny', reason: 'duplicate-order' };
        }
        if (order['status'] === 'unknown' || order['status'] === 'intent') return { verdict: 'deny', reason: 'order-unresolved' };
        if (!['partial', 'ack', 'adopted'].includes(String(order['status']))) continue;
        const filled = Math.max(positive(order['filledQty']) ?? 0, totals.get(id) ?? 0);
        const side = order['side'];
        const ref = orderInstrumentRefOf(order['instrument'], pricing.market);
        const instrument = ref && canonicalInstrument(ref, pricing.canonicalTicker);
        const qty = positive(id === changeId && args['qty'] !== undefined ? args['qty'] : order['qty']);
        const price = positive(id === changeId && args['price'] !== undefined ? args['price'] : order['price']);
        if (!instrument || !qty || !price || (side !== 'buy' && side !== 'sell') || qty <= filled) {
          return { verdict: 'deny', reason: 'open-order-unpriced' };
        }
        if (id === changeId) {
          request = { instrument, side, type: 'limit', price, qty: qty - filled };
          found = true;
        } else {
          const value = await amountOf(pricing, instrument, side, qty - filled, price);
          openNotional += value;
          const key = instrumentKey(instrument);
          pending.set(key, (pending.get(key) ?? 0) + value);
        }
      }
      if (modifying && !found) return { verdict: 'deny', reason: 'unknown-order' };
      if (account.mode === 'live' && (request['type'] === 'market' || request['type'] === 'notional')) {
        if (!pricing.liveMarketOrder || request['type'] !== 'market' || request['notional'] !== undefined) {
          return { verdict: 'deny', reason: 'market-not-allowed-live' };
        }
        const tif = request['timeInForce'];
        if (tif !== undefined && !pricing.liveMarketOrder.timeInForces.some((value) => value === tif)) {
          return { verdict: 'deny', reason: 'tif-not-supported' };
        }
      }
      const ref = orderInstrumentRefOf(request['instrument'], pricing.market);
      const instrument = ref && canonicalInstrument(ref, pricing.canonicalTicker);
      const intent = intentOf({ ...request, instrument }, item, executorSessionId, accountId,
        (ref) => lastPriceOf(book, ref));
      if (!intent) return { verdict: 'deny', reason: 'bad-args' };
      // 手工持仓可能早于本会话，双向持仓也不能由净额推断。审批后再读一次对应方向的真实持仓。
      const contractOrder = item.actionId.startsWith('automation:') && isAutomationContractMarket(intent.instrument.market ?? '');
      const held = book.positions.get(instrumentKey(intent.instrument));
      const snapshot = contractOrder ? await pricing.snapshot?.() : undefined;
      if (contractOrder) {
        if (!snapshot || intent.notional !== undefined) return { verdict: 'deny', reason: 'balance-unavailable' };
        const issue = contractPositionIssue(snapshot, account.positionMode === 'hedge', intent, pricing.canonicalTicker);
        if (issue) return { verdict: 'deny', reason: issue };
      } else if (intent.reduceOnly && held && (held.qty * (intent.side === 'buy' ? 1 : -1) >= 0
        || intent.qty > Math.abs(held.qty) || intent.notional !== undefined)) {
        return { verdict: 'deny', reason: 'invalid-reduce-only' };
      }
      const price = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      const amount = intent.notional ?? await amountOf(pricing, intent.instrument, intent.side, intent.qty, price);
      const cash = account.initialCash ?? 0;
      const cap = policy.limits.maxLeverage;
      const equity = account.mode !== 'paper' && cap !== undefined && !intent.reduceOnly
        ? await pricing.equity?.() : cash > 0 ? cash + book.realized : undefined;
      if (!intent.reduceOnly && cap !== undefined) {
        if (!positive(equity)) return { verdict: 'deny', reason: 'equity-unavailable' };
        if ((intent.leverage ?? account.leverage ?? 1) > cap) return { verdict: 'deny', reason: 'max-leverage' };
      }
      const inverse = (pricing.market ?? intent.instrument.market)?.startsWith('inverse-');
      const positions = snapshot?.positions.filter((p) => p.qty !== 0).map((p) => ({
        instrument: canonicalInstrument(p.instrument, pricing.canonicalTicker), notional: Math.abs(p.notional),
      })) ?? [];
      for (const entry of snapshot ? [] : book.positions.values()) {
        if (!entry.qty) continue;
        const notional = await amountOf(pricing, entry.instrument, entry.qty > 0 ? 'buy' : 'sell',
          Math.abs(entry.qty), inverse ? entry.qty / entry.cost : entry.cost / entry.qty);
        positions.push({ instrument: entry.instrument, notional });
      }
      const input: RiskInput = {
        at,
        account: { id: accountId, state },
        executorSession: { id: executorSessionId, status: 'running' },
        intent: { ...intent, notional: amount },
        exposure: {
          positions,
          drawdownPct: equity === undefined || equity >= cash ? 0 : ((cash - equity) / cash) * 100,
          consecutiveLosses: book.consecutiveLosses,
          ...(equity === undefined ? {} : { equity: inverse ? equity * price : equity }),
        },
        day: {
          filledNotional: book.filledNotional, openNotional,
          pendingForSymbol: pending.get(instrumentKey(intent.instrument)) ?? 0,
          acceptedOrders: book.acceptedOrders,
          pnl: book.pnl,
        },
        market: { sourceState: 'ready', slippageBps: 0 },
        killSwitch: book.killSwitch,
      };
      const limits = policy.limits;
      const verdict = checkRiskLimits(input, !pricing.canonicalTicker ? limits : {
        ...limits,
        symbolAllowlist: limits.symbolAllowlist.map((ref) =>
          ref.venue === intent.instrument.venue && (!ref.market || ref.market === intent.instrument.market)
            ? canonicalInstrument(ref, pricing.canonicalTicker) : ref),
      });
      if (verdict.decision === 'deny') {
        return { verdict: 'deny', reason: `${verdict.code}: ${verdict.detail}` };
      }
      if (policy.mode === 'human-approval') {
        return {
          verdict: 'ask',
          request: { policy: 'human', deadline: at + APPROVAL_TIMEOUT_MS, summary: '下单前需要人工确认' },
        };
      }
      return { verdict: 'allow' };
    } catch {
      return { verdict: 'deny', reason: 'risk-data-unavailable' };
    }
  };
}
