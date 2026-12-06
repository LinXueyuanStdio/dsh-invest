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
  ActionTarget,
  ExecutorEvent,
  ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';
import type { InboxItem } from 'dsh-invest-executor';
import type { RiskGate } from 'dsh-invest-executor-loop';
import { checkRiskLimits, type RiskInput } from './risk.ts';
import { orderInstrumentOf } from './executor-adapter.ts';
import { normalizeRiskLimits } from '../../shared/trading/schema.ts';
import type { OrderIntent, RiskLimits } from '../../shared/trading/types.ts';

const DAY_MS = 86_400_000;
const APPROVAL_TIMEOUT_MS = 120_000;

/** 一条会话的日志折叠结果；只保留判风控要用的那部分。 */
interface SessionBook {
  readonly positions: Map<string, { qty: number; cost: number; instrument: import('../../shared/trading/types.ts').OrderInstrumentRef }>;
  realized: number;
  filledNotional: number;
  acceptedOrders: number;
  pnl: number;
  killSwitch: boolean;
  /** 每个结构化标的最后一条成交价；市价单缺 referencePrice 时只用于名义判定。 */
  lastPrice: Map<string, number>;
}

export interface ExecutorRiskGateOptions {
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

function instrumentKey(instrument: import('../../shared/trading/types.ts').OrderInstrumentRef): string {
  return `${instrument.venue}\u0000${instrument.market ?? ''}\u0000${instrument.ticker}`;
}

function lastPriceOf(book: SessionBook, instrument: import('../../shared/trading/types.ts').OrderInstrumentRef): number | undefined {
  const exact = book.lastPrice.get(instrumentKey(instrument));
  if (exact !== undefined) return exact;
  /* 同一标的的市场段可能一边缺省（票据只给 ticker）：按 venue + ticker 兜一次，仍不拆字符串。 */
  for (const [key, price] of book.lastPrice) {
    const [venue, , ticker] = key.split('\u0000');
    if (venue === instrument.venue && ticker === instrument.ticker) return price;
  }
  return undefined;
}

function applyFill(book: SessionBook, instrument: import('../../shared/trading/types.ts').OrderInstrumentRef, side: string, qty: number, price: number): void {
  const key = instrumentKey(instrument);
  book.lastPrice.set(key, price);
  const entry = book.positions.get(key) ?? { qty: 0, cost: 0, instrument };
  let remaining = qty;
  const sign = side === 'buy' ? 1 : -1;
  if (entry.qty !== 0 && Math.sign(entry.qty) !== sign) {
    const held = Math.abs(entry.qty);
    const closed = Math.min(held, remaining);
    const average = entry.cost / entry.qty;
    const realized = (price - average) * closed * Math.sign(entry.qty);
    book.realized += realized;
    book.pnl += realized;
    entry.qty -= closed * Math.sign(entry.qty);
    entry.cost -= average * closed * Math.sign(entry.qty);
    remaining -= closed;
  }
  if (remaining > 0) {
    entry.qty += sign * remaining;
    entry.cost += sign * remaining * price;
  }
  book.positions.set(key, entry);
}

function foldBook(events: readonly ExecutorEvent[], at: number): SessionBook {
  const book: SessionBook = {
    positions: new Map(), realized: 0, filledNotional: 0, acceptedOrders: 0, pnl: 0, killSwitch: false, lastPrice: new Map(),
  };
  const today = dayOf(at);
  for (const event of events) {
    const data = record(event.data);
    if (data === undefined) continue;
    if (event.type === 'risk/kill-switch') {
      book.killSwitch = data['latched'] === true;
      continue;
    }
    if (event.type !== 'order/filled') continue;
    const price = positive(data['price']);
    const filled = positive(data['filledQty']) ?? positive(data['qty']);
    const instrument = data['instrumentRef'];
    const side = data['side'];
    if (price === undefined || filled === undefined || instrument === undefined) continue;
    if (typeof instrument !== 'object' || instrument === null || (side !== 'buy' && side !== 'sell')) continue;
    const ref = instrument as { venue?: unknown; ticker?: unknown; market?: unknown };
    if (typeof ref.venue !== 'string' || typeof ref.ticker !== 'string') continue;
    applyFill(book, { venue: ref.venue, ticker: ref.ticker, ...(typeof ref.market === 'string' ? { market: ref.market } : {}) }, side, filled, price);
    if (dayOf(event.at) === today) {
      book.filledNotional += filled * price;
      book.acceptedOrders += 1;
    }
  }
  return book;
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
    mode: typeof value['mode'] === 'string' ? value['mode'] : 'full-access',
  };
}

function intentOf(
  args: Record<string, unknown>,
  item: Pick<InboxItem, 'actionId' | 'rationale'>,
  executorSessionId: string,
  accountId: string,
  venue: string,
  lastPriceOf: (instrument: import('../../shared/trading/types.ts').OrderInstrumentRef) => number | undefined,
): OrderIntent | undefined {
  const instrumentId = args['instrument'];
  const side = args['side'] === 'buy' ? 'buy' as const : args['side'] === 'sell' ? 'sell' as const : undefined;
  const type = args['type'] === 'limit' ? 'limit' as const : args['type'] === 'market' ? 'market' as const : undefined;
  const qty = positive(args['qty']);
  if (typeof instrumentId !== 'string' || instrumentId === '' || qty === undefined) return undefined;
  if (side === undefined || type === undefined) return undefined;
  const price = positive(args['price']);
  const referencePrice = positive(args['referencePrice']);
  const leverage = positive(args['leverage']);
  const instrumentRef = orderInstrumentOf(instrumentId, venue);
  if (instrumentRef === undefined) return undefined;
  const base = {
    clientOrderId: typeof args['clientOrderId'] === 'string' ? args['clientOrderId'] : `${executorSessionId}-${item.actionId}`,
    executorSessionId,
    accountId,
    instrument: instrumentRef,
    side,
    qty,
    basis: typeof args['basis'] === 'string' ? args['basis'] : (item.rationale ?? ''),
    ...(args['reduceOnly'] === true ? { reduceOnly: true as const } : {}),
    ...(leverage === undefined ? {} : { leverage }),
  };
  if (type === 'limit') {
    return price === undefined ? undefined : { ...base, type: 'limit', limitPrice: price };
  }
  /*
   * 市价单没有价格输入；票据通常带 referencePrice。关闭仓位这类入口可能只带
   * qty/side，用同一标的的最后成交价作名义参考（成交价仍由执行器决定）。
   */
  const reference = referencePrice ?? price
    ?? (instrumentRef === undefined ? undefined : lastPriceOf(instrumentRef));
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
    /*
     * 账户级设置也跟随会话的风控规则：full-access 直接过，human-approval 仍然 ask。
     * 票据里不允许再另写一套「账户设置永远免审」的旁路。
     */
    if (item.name === 'account.setMarginMode' || item.name === 'account.setPositionMode') {
      const executorSessionId = options.sessionOfTarget(item.target);
      if (executorSessionId === undefined) return { verdict: 'deny', reason: 'session-unresolved' };
      const policy = limitsOf(options.headerOf(executorSessionId));
      if (policy === undefined) return { verdict: 'deny', reason: 'risk-policy-missing' };
      if (policy.mode !== 'human-approval') return { verdict: 'allow' };
      return {
        verdict: 'ask',
        request: {
          policy: 'human',
          deadline: (options.now ?? Date.now)() + APPROVAL_TIMEOUT_MS,
          summary: '账户设置前需要人工确认',
        },
      };
    }
    if (item.name !== 'order.place') return { verdict: 'allow' };
    const executorSessionId = options.sessionOfTarget(item.target);
    if (executorSessionId === undefined) return { verdict: 'deny', reason: 'session-unresolved' };
    const args = record(item.args);
    if (args === undefined) return { verdict: 'deny', reason: 'bad-args' };
    // 减仓单必须始终能走，否则满仓亏损时平不掉。
    if (args['reduceOnly'] === true) return { verdict: 'allow' };
    const header = options.headerOf(executorSessionId);
    const policy = limitsOf(header);
    if (policy === undefined) return { verdict: 'deny', reason: 'risk-policy-missing' };
    const accountId = item.target.kind === 'executor' ? item.target.accountId : '';
    /* 结构化身份来自 header 里冻结的账户：执行器的 venue 是已知字段，不靠拆字符串。 */
    const account = header?.accounts.find((entry) => entry.accountId === accountId);
    const at = now();
    const book = foldBook(await options.eventsOf(executorSessionId), at);
    const intent = intentOf(args, item, executorSessionId, accountId, account?.pluginId ?? account?.venue ?? '',
      (instrument) => lastPriceOf(book, instrument));
    if (intent === undefined) return { verdict: 'deny', reason: 'bad-args' };
    const cash = header?.accounts.find((account) => account.accountId === accountId)?.initialCash ?? 0;
    const equity = cash > 0 ? cash + book.realized : undefined;
    const positions = [...book.positions.values()].flatMap((entry) => {
      const average = entry.qty === 0 ? 0 : Math.abs(entry.cost / entry.qty);
      const notional = Math.abs(entry.qty) * average;
      return notional > 0 ? [{ instrument: entry.instrument, notional }] : [];
    });
    const input: RiskInput = {
      at,
      account: { id: accountId, state: 'connected' },
      executorSession: { id: executorSessionId, status: 'running' },
      intent,
      exposure: {
        positions,
        drawdownPct: equity === undefined || equity >= cash ? 0 : ((cash - equity) / cash) * 100,
        consecutiveLosses: 0,
        ...(equity === undefined ? {} : { equity }),
      },
      day: {
        filledNotional: book.filledNotional,
        acceptedOrders: book.acceptedOrders,
        pnl: book.pnl,
      },
      market: { sourceState: 'ready', slippageBps: 0 },
      killSwitch: book.killSwitch,
    };
    if (book.killSwitch) return { verdict: 'deny', reason: 'kill-switch: latched' };
    const verdict = checkRiskLimits(input, policy.limits);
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
  };
}
