import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import type { ComposedAccount, ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import {
  automationSide, initialAutomationState, isAutomationMarket, isAutomationTicker, parseAutomationBudget,
  parseAutomationContract, parseAutomationPlan, parseAutomationState, pendingAutomationOrder, stepAutomation,
  type AutomationOrder, type AutomationPlacement, type AutomationPlan, type AutomationStart, type AutomationState, type AutomationView,
} from '../../shared/trading/automation.ts';
import type { AutomationPreview } from '../../shared/trading/automation-preview.ts';
import { instrumentKeyOf } from '../../shared/trading/types.ts';

export type { AutomationStart, AutomationView };

type Instrument = AutomationView['instrument'];
type Checkpoint = AutomationView & { readonly state: AutomationState };
type Price = { readonly instrument: Instrument; readonly close: number; readonly at: number };
type Row = Record<string, unknown>;

export type AutomationDispatchOrder = Omit<AutomationPlacement, 'slot'> & {
  readonly instrument: Instrument;
  readonly accountId: string;
  readonly clientOrderId: string;
};

interface AutomationPorts {
  inspect(id: string): Promise<{ readonly state: string; readonly header: ExecutorSessionHeader } | undefined>;
  marketOf(executorId: string): string | undefined;
  canonicalTicker?(executorId: string, ticker: string): string;
  read(id: string): Promise<readonly ExecutorEvent[]>;
  append(id: string, event: PendingExecutorEvent): Promise<void>;
  submit(id: string, call: ActionCall): Promise<{ readonly ok: boolean }>;
  prepare?(id: string, input: AutomationStart, active: readonly AutomationView[]): Promise<AutomationPreview>;
  checkOrder?(id: string, entry: AutomationView, order: AutomationPlacement, active: readonly AutomationView[]): Promise<void>;
  now?(): number;
}

export type AutomationSend<T> = (checkBeforePlace: () => Promise<void>) => Promise<T>;

export interface AutomationRuntime {
  dispatch<T>(session: string, actionId: string, order: AutomationDispatchOrder, send: AutomationSend<T>): Promise<T>;
  preview(id: string, input: unknown): Promise<AutomationPreview>;
  start(id: string, input: unknown, signal?: AbortSignal): Promise<AutomationView>;
  stop(id: string, automationId: string): Promise<AutomationView>;
  list(id: string): Promise<readonly AutomationView[]>;
  tick(id: string, price?: Price): Promise<readonly AutomationView[]>;
}

const EVENT = 'plugin:automation';
const PREFIX = 'automation:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

function row(value: unknown): Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
}

function definition(input: unknown): AutomationStart {
  const data = row(input);
  const { id, accountId, instrument } = data;
  const { venue, market, ticker } = row(instrument);
  if (typeof id !== 'string' || !UUID.test(id) || typeof accountId !== 'string' || !accountId
    || typeof venue !== 'string' || !venue || typeof market !== 'string' || !isAutomationMarket(market)
    || !isAutomationTicker(ticker)) fail('bad-args');
  try {
    const plan = parseAutomationPlan(data.plan);
    const contract = parseAutomationContract(market, plan, data.contract);
    const budget = parseAutomationBudget(data.budget);
    if (contract && budget === undefined) fail('bad-args');
    return {
      id: id.toLowerCase(), accountId, instrument: { venue, market, ticker }, plan,
      ...(contract ? { contract } : {}), ...(budget === undefined ? {} : { budget }),
    };
  } catch {
    fail('bad-args');
  }
}

/** 历史量拆出的份额由宿主冻结到检查点，重试不能要求客户端再算一遍。 */
function requestedPlan(plan: AutomationPlan): AutomationPlan {
  if (plan.kind !== 'vwap') return plan;
  const { slices: _slices, ...request } = plan;
  return request;
}

function requiresReview(spec: AutomationStart): boolean {
  return spec.contract !== undefined || spec.plan.kind === 'vwap';
}

function reservation(spec: AutomationStart, reserved: unknown, reserveCurrency: unknown, notional: unknown) {
  if (!requiresReview(spec) && spec.budget === undefined && reserved === undefined
    && reserveCurrency === undefined && notional === undefined) return {};
  if (spec.budget === undefined || typeof reserved !== 'number' || !Number.isFinite(reserved) || reserved < 0
    || typeof reserveCurrency !== 'string' || !reserveCurrency.trim()
    || typeof notional !== 'number' || !Number.isFinite(notional) || notional <= 0) fail('preview-unavailable');
  if (notional > spec.budget * (1 + 8 * Number.EPSILON)) fail('budget-exceeded');
  return { reserved, reserveCurrency, notional };
}

function accountOf(ports: AutomationPorts, header: ExecutorSessionHeader, { accountId, instrument }: AutomationStart): ComposedAccount {
  const account = header.accounts.find((one) => one.accountId === accountId);
  if (!account || account.mode === 'backtest') fail('account-mismatch');
  const { venue, market, ticker } = instrument;
  if (venue !== account.venue || ports.marketOf(account.executorId) !== market
    || (account.instruments.length > 0 && !account.instruments.some((item) =>
      item.venue === venue && (item.market === undefined || item.market === market) && item.ticker === ticker))) {
    fail('instrument-mismatch');
  }
  return account;
}

function view({ state, ...summary }: Checkpoint): AutomationView {
  return {
    ...summary,
    progress: {
      filled: state.completed.reduce((total, count) => total + count, 0),
      pending: summary.status === 'running' ? state.pending.length : 0,
      ...(state.lastPrice === undefined ? {} : { lastPrice: state.lastPrice, lastPriceAt: state.lastPriceAt }),
    },
  };
}

/** 每次变更写完整检查点。只折叠各实例最新一份，损坏时不能跳过并恢复旧的 running。 */
function checkpoints(events: readonly ExecutorEvent[]): Map<string, Checkpoint> {
  const latest = new Map<string, Row>();
  const result = new Map<string, Checkpoint>();
  for (const event of events) {
    if (event.type !== EVENT) continue;
    const data = row(event.data);
    if (typeof data.id !== 'string') fail('automation-invalid-state');
    latest.set(data.id, data);
  }
  for (const [id, data] of latest) {
    try {
      const spec = definition(data);
      const { status, reason } = data;
      if (spec.id !== id || (status !== 'running' && status !== 'blocked' && status !== 'completed' && status !== 'stopped')) {
        fail('automation-invalid-state');
      }
      result.set(id, {
        ...spec, status, state: parseAutomationState(spec.plan, data.state, spec.contract),
        ...reservation(spec, data.reserved, data.reserveCurrency, data.notional),
        ...(typeof reason === 'string' ? { reason } : {}),
      });
    } catch {
      fail('automation-invalid-state');
    }
  }
  return result;
}

/** 已入队的动作在审批后还要过一次风控；此时必须仍归运行中策略的在途档位所有。 */
export function automationOrderAllowed(events: readonly ExecutorEvent[], actionId: string): boolean {
  if (!actionId.startsWith(PREFIX)) return true;
  const [, id, slot] = actionId.split(':');
  if (!id || !slot || actionId !== PREFIX + id + ':' + slot) return false;
  try {
    const current = checkpoints(events).get(id);
    return current?.status === 'running' && current.state.pending.includes(slot);
  } catch {
    return false;
  }
}

function orderKey(session: string, id: string, slot: string) {
  const actionId = PREFIX + id + ':' + slot;
  // 客户单号跨会话唯一，限在 32 个字母数字之内。
  const clientOrderId = 'auto' + createHash('sha256').update(session + '/' + actionId).digest('hex').slice(0, 28);
  return { actionId, clientOrderId };
}

function facts(events: readonly ExecutorEvent[]) {
  const orders = new Map<string, Row>();
  const placed = new Map<string, number>();
  const failed = new Set<string>();
  const settled = new Set<string>();
  const approvals = new Map<string, string>();
  let latched = false;
  for (const event of events) {
    const data = row(event.data);
    const { actionId, approvalId, clientOrderId } = data;
    if (event.type === 'risk/kill-switch') latched = data.latched === true;
    if (event.type.startsWith('order/') && typeof clientOrderId === 'string') {
      orders.set(clientOrderId, data);
      // 首次受理才开始计时。等待人工批准不消耗拆单间隔，恢复补查的 ack 也不能重置间隔。
      if (!placed.has(clientOrderId) && (event.type === 'order/ack' || event.type === 'order/partial'
        || event.type === 'order/filled')) placed.set(clientOrderId, event.at);
    }
    if (typeof actionId === 'string') {
      if (event.type === 'action/result') settled.add(actionId);
      if (event.type === 'action/rejected' || (event.type === 'action/result' && data.status !== 'accepted')) {
        failed.add(actionId);
      }
      if (event.type === 'approval/request' && typeof approvalId === 'string') approvals.set(approvalId, actionId);
    }
    if (typeof approvalId === 'string' && (event.type === 'approval/withdrawn'
      || (event.type === 'approval/decided' && data.outcome !== 'approved'))) {
      const action = approvals.get(approvalId);
      if (action) failed.add(action);
    }
  }
  return { orders, placed, failed, latched, settled };
}

type Book = ReturnType<typeof facts>;

/** 已停用/阻断的策略在交易所仍有挂单时继续占用预算，直到撤单或成交回报到达。 */
function peers(
  session: string, spec: AutomationStart, entries: Map<string, Checkpoint>, book: Book,
): AutomationView[] {
  const active: AutomationView[] = [];
  for (const other of entries.values()) {
    if (other.id === spec.id || other.accountId !== spec.accountId) continue;
    if (other.status === 'running' || other.state.pending.some((slot) => {
      const order = book.orders.get(orderKey(session, other.id, slot).clientOrderId);
      return order && !['filled', 'canceled', 'rejected'].includes(String(order.status));
    })) active.push(view(other));
  }
  return active;
}

function verifyLeg(entry: Checkpoint, order: AutomationPlacement) {
  const { contract } = entry;
  if (!contract) {
    if (order.leverage !== undefined || order.reduceOnly !== undefined) fail('bad-args');
    return;
  }
  // 合约的开平方向要从策略与订单两边校验，网格只有平仓腿允许反向。
  const reduceOnly = entry.plan.kind === 'grid' ? order.side !== automationSide(contract) : contract.reduceOnly;
  if (order.leverage !== contract.leverage || order.reduceOnly !== reduceOnly
    || order.side !== automationSide({ ...contract, reduceOnly })) fail('bad-args');
}

/** 一个会话的启停和行情/时钟共用一条串行链；跨会话的写锁仍由会话宿主管理。 */
export function createAutomationRuntime(ports: AutomationPorts): AutomationRuntime {
  const tails = new Map<string, Promise<unknown>>();
  // 仅本次挂载亲自入队的动作允许等待审批。重启后只信持久化的交易所订单事实。
  const queued = new Set<string>();
  const now = ports.now ?? Date.now;

  function serialize<T>(session: string, run: () => Promise<T>): Promise<T> {
    const prior = tails.get(session) ?? Promise.resolve();
    const task = prior.then(run, run).finally(() => {
      if (tails.get(session) === task) tails.delete(session);
    });
    tails.set(session, task);
    return task;
  }

  async function running(session: string) {
    const info = await ports.inspect(session);
    if (info?.state !== 'running' || info.header.sessionId !== session) fail('session-not-running');
    return info.header;
  }

  async function save(session: string, entry: Checkpoint) {
    await ports.append(session, { v: 2, type: EVENT, ignorable: true, data: entry });
    if (entry.status !== 'running') {
      for (const slot of entry.state.pending) queued.delete(orderKey(session, entry.id, slot).clientOrderId);
    }
    return entry;
  }

  async function prepare(session: string, input: unknown, start: boolean) {
    const spec = definition(input);
    if (spec.plan.kind === 'vwap' && spec.plan.slices !== undefined) fail('bad-args');
    const account = accountOf(ports, await running(session), spec);
    if (start && account.mode === 'live' && row(input).confirmLive !== true) fail('live-confirm-required');
    const events = await ports.read(session);
    const entries = checkpoints(events);
    const existing = entries.get(spec.id);
    if (existing) {
      const prior = definition(existing);
      if (!start || !isDeepStrictEqual({ ...prior, plan: requestedPlan(prior.plan) },
        { ...spec, ...(spec.budget === undefined && prior.budget !== undefined ? { budget: prior.budget } : {}) })) {
        fail('automation-conflict');
      }
      return { existing } as const;
    }
    const book = facts(events);
    if (book.latched) fail('kill-switch');
    const active = peers(session, spec, entries, book);
    const keyOf = (ref: Instrument) => instrumentKeyOf({
      ...ref, ticker: ports.canonicalTicker?.(account.executorId, ref.ticker) ?? ref.ticker,
    });
    const key = keyOf(spec.instrument);
    if (active.some((other) => keyOf(other.instrument) === key)) {
      fail('automation-conflict');
    }
    const reviewed = row(input).reviewed;
    if (!ports.prepare || !ports.checkOrder) {
      if (!start || requiresReview(spec) || spec.budget !== undefined || reviewed !== undefined) fail('preview-unavailable');
      return { spec } as const;
    }
    const preview = await ports.prepare(session, spec, active);
    const plan = parseAutomationPlan(preview.plan);
    const budget = parseAutomationBudget(preview.budget);
    if (budget === undefined || (spec.budget !== undefined && budget !== spec.budget)
      || !isDeepStrictEqual(spec.plan, requestedPlan(plan)) || (plan.kind === 'vwap' && !plan.slices)
      || preview.accountId !== spec.accountId || !isDeepStrictEqual(preview.instrument, spec.instrument)
      || !isDeepStrictEqual(preview.contract, spec.contract)) fail('preview-changed');
    const prepared = { ...spec, plan, budget };
    const held = reservation(prepared, preview.reserved, preview.reserveCurrency, preview.notional);
    // 通过 HTTP 往返时未提供的可选字段会被 JSON 省略，比较相同的 wire 表示。
    if (start && (requiresReview(spec) || reviewed !== undefined)
      && !isDeepStrictEqual(reviewed, preview) && !isDeepStrictEqual(reviewed, JSON.parse(JSON.stringify(preview)))) {
      fail('preview-changed');
    }
    return { spec: { ...prepared, ...held }, preview } as const;
  }

  async function advance(
    header: ExecutorSessionHeader, entry: Checkpoint, book: Book, entries: Map<string, Checkpoint>, price?: Price,
  ): Promise<Checkpoint> {
    const session = header.sessionId;
    let blocked = book.latched ? 'kill-switch' : undefined;
    if ((requiresReview(entry) || entry.budget !== undefined) && (!ports.prepare || !ports.checkOrder)) {
      blocked ??= 'preview-unavailable';
    }
    let account: ComposedAccount;
    try {
      account = accountOf(ports, header, entry);
    } catch {
      return save(session, { ...entry, status: 'blocked', reason: 'account-mismatch' });
    }
    const orders: AutomationOrder[] = [];
    for (const slot of entry.state.pending) {
      const { actionId, clientOrderId } = orderKey(session, entry.id, slot);
      if (book.failed.has(actionId)) blocked ??= 'order-rejected';
      const order = book.orders.get(clientOrderId);
      if (!order || order.status === 'intent') {
        if (!queued.has(clientOrderId) || book.settled.has(actionId)) blocked ??= 'order-unresolved';
        continue;
      }
      queued.delete(clientOrderId);
      if (order.executorId !== account.executorId || order.accountId !== entry.accountId
        || (order.instrument !== undefined && !isDeepStrictEqual(order.instrument, entry.instrument))
        || typeof order.status !== 'string') {
        blocked ??= 'order-mismatch';
        continue;
      }
      orders.push({
        slot, status: order.status, placedAt: book.placed.get(clientOrderId),
        ...(typeof order.filledQty === 'number' ? { filledQty: order.filledQty } : {}),
      });
    }
    const at = now();
    const sample = price && isDeepStrictEqual(entry.instrument, price.instrument)
      && Number.isSafeInteger(price.at) && price.at <= at && at - price.at <= 60_000
      && Number.isFinite(price.close) && price.close > 0 ? price : undefined;
    const { order, beforeOrder, ...decision } = stepAutomation(entry.plan, entry.state, {
      now: at, orders, blocked, contract: entry.contract, ...(sample ? { price: sample.close, priceAt: sample.at } : {}),
    });
    const next = { ...entry, ...decision };
    if (order) {
      try {
        verifyLeg(entry, order);
        await ports.checkOrder?.(session, view(entry), order, peers(session, entry, entries, book));
      } catch (error) {
        const code = row(error).code;
        const reason = typeof code === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(code) ? code : 'order-check-failed';
        return save(session, { ...entry, state: beforeOrder ?? entry.state, status: 'blocked', reason });
      }
    }
    if (!isDeepStrictEqual(next, entry)) await save(session, next);
    if (!order) return next;
    // 先记在途档位再提交。两个写入之间崩溃时恢复为待复核，绝不猜测委托未送达而补发。
    const { actionId, clientOrderId } = orderKey(session, entry.id, order.slot);
    try {
      const result = await ports.submit(session, {
        actionId, actor: 'automation', name: 'order.place', admission: 'next-step',
        target: { kind: 'executor', executorId: account.executorId, accountId: entry.accountId },
        args: {
          type: 'limit', instrument: entry.instrument, clientOrderId,
          side: order.side, qty: order.qty, price: order.price,
          ...(entry.contract ? { leverage: order.leverage, reduceOnly: order.reduceOnly } : {}),
        },
        rationale: entry.plan.kind + ' ' + entry.id + ' / ' + order.slot,
      });
      if (result.ok) {
        queued.add(clientOrderId);
        return next;
      }
    } catch {
      return save(session, { ...next, status: 'blocked', reason: 'order-unresolved' });
    }
    return save(session, { ...next, status: 'blocked', reason: 'order-rejected' });
  }

  return {
    dispatch(session, actionId, order, send) {
      return serialize(session, async () => {
        const header = await running(session);
        if (!ports.checkOrder) fail('preview-unavailable');
        const events = await ports.read(session);
        const entries = checkpoints(events);
        const [, id, slot] = actionId.split(':');
        const entry = id && entries.get(id);
        if (!entry || entry.status !== 'running' || !slot) fail('automation-inactive');
        const key = orderKey(session, entry.id, slot);
        const expected = pendingAutomationOrder(entry.plan, entry.state, slot, entry.contract);
        if (!expected || actionId !== key.actionId) fail('automation-inactive');
        accountOf(ports, header, entry);
        if (order.accountId !== entry.accountId || !isDeepStrictEqual(order.instrument, entry.instrument)
          || order.clientOrderId !== key.clientOrderId || order.side !== expected.side
          || order.qty !== expected.qty || order.price !== expected.price || order.leverage !== expected.leverage
          || (order.reduceOnly === true) !== (expected.reduceOnly === true)) fail('order-mismatch');
        const assertUnsent = (book: Book) => {
          if (book.latched) fail('kill-switch');
          if (book.failed.has(actionId) || book.settled.has(actionId) || book.orders.has(order.clientOrderId)
            || !queued.has(order.clientOrderId)) fail('automation-inactive');
        };
        const book = facts(events);
        assertUnsent(book);
        await ports.checkOrder(session, view(entry), expected, peers(session, entry, entries, book));
        // 同会话启停已串行，但外部熔断和订单回报仍可能在资金复核期间到达。
        assertUnsent(facts(await ports.read(session)));
        queued.delete(order.clientOrderId);
        // 适配器写入 intent 期间外部仍能熔断。此时已有自己的意图，不能再用 assertUnsent。
        return send(async () => {
          if (facts(await ports.read(session)).latched) fail('kill-switch');
        });
      });
    },
    preview(session, input) {
      return serialize(session, async () => {
        const result = await prepare(session, input, false);
        return result.preview ?? fail('preview-unavailable');
      });
    },
    start(session, input, signal) {
      return serialize(session, async () => {
        signal?.throwIfAborted();
        const { existing, spec } = await prepare(session, input, true);
        signal?.throwIfAborted();
        if (existing) return view(existing);
        return view(await save(session, {
          ...spec, status: 'running', state: initialAutomationState(spec.plan, spec.contract),
        }));
      });
    },
    stop(session, id) {
      return serialize(session, async () => {
        await running(session);
        const entry = checkpoints(await ports.read(session)).get(id.toLowerCase());
        if (!entry) fail('automation-not-found');
        return view(entry.status === 'running' ? await save(session, { ...entry, status: 'stopped' }) : entry);
      });
    },
    list(session) {
      return serialize(session, async () => {
        const entries = [...checkpoints(await ports.read(session)).values()];
        if (!entries.some((entry) => entry.status === 'running')) return entries.map(view);
        // 会话结束后写锁已释放，历史回放只投影终态，不往已封存的日志补写停止事件。
        const state = (await ports.inspect(session))?.state;
        const terminal = state === 'stopped' || state === 'failed';
        return entries.map((entry) => view(terminal && entry.status === 'running'
          ? { ...entry, status: 'stopped' } : entry));
      });
    },
    tick(session, price) {
      return serialize(session, async () => {
        const header = await running(session);
        const events = await ports.read(session);
        const book = facts(events);
        const result: AutomationView[] = [];
        const entries = checkpoints(events);
        for (const entry of entries.values()) {
          const next = entry.status === 'running' ? await advance(header, entry, book, entries, price) : entry;
          entries.set(entry.id, next);
          result.push(view(next));
        }
        return result;
      });
    },
  };
}
