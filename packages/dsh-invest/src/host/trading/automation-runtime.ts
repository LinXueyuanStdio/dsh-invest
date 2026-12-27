import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import type { ComposedAccount, ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import {
  initialAutomationState, isAutomationMarket, isAutomationTicker, parseAutomationPlan, parseAutomationState, stepAutomation,
  type AutomationOrder, type AutomationStart, type AutomationState, type AutomationView,
} from '../../shared/trading/automation.ts';
import { instrumentKeyOf } from '../../shared/trading/types.ts';

export type { AutomationStart, AutomationView };

type Instrument = AutomationView['instrument'];
type Checkpoint = AutomationView & { readonly state: AutomationState };
type Price = { readonly instrument: Instrument; readonly close: number; readonly at: number };
type Row = Record<string, unknown>;

interface AutomationPorts {
  inspect(id: string): Promise<{ readonly state: string; readonly header: ExecutorSessionHeader } | undefined>;
  marketOf(executorId: string): string | undefined;
  read(id: string): Promise<readonly ExecutorEvent[]>;
  append(id: string, event: PendingExecutorEvent): Promise<void>;
  submit(id: string, call: ActionCall): Promise<{ readonly ok: boolean }>;
  now?(): number;
}

export interface AutomationRuntime {
  start(id: string, input: unknown): Promise<AutomationView>;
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

function definition(input: unknown): Omit<AutomationStart, 'confirmLive'> {
  const { id, accountId, instrument, plan } = row(input);
  const { venue, market, ticker } = row(instrument);
  if (typeof id !== 'string' || !UUID.test(id) || typeof accountId !== 'string' || !accountId
    || typeof venue !== 'string' || !venue || typeof market !== 'string' || !isAutomationMarket(market)
    || !isAutomationTicker(ticker)) fail('bad-args');
  try {
    return { id: id.toLowerCase(), accountId, instrument: { venue, market, ticker }, plan: parseAutomationPlan(plan) };
  } catch {
    fail('bad-args');
  }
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
        ...spec, status, state: parseAutomationState(spec.plan, data.state),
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
  const failed = new Set<string>();
  const settled = new Set<string>();
  const approvals = new Map<string, string>();
  let latched = false;
  for (const event of events) {
    const data = row(event.data);
    const { actionId, approvalId, clientOrderId } = data;
    if (event.type === 'risk/kill-switch') latched = data.latched === true;
    if (event.type.startsWith('order/') && typeof clientOrderId === 'string') orders.set(clientOrderId, data);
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
  return { orders, failed, latched, settled };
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

  async function advance(
    header: ExecutorSessionHeader, entry: Checkpoint, book: ReturnType<typeof facts>, price?: Price,
  ): Promise<Checkpoint> {
    const session = header.sessionId;
    const block = (reason: string) => save(session, { ...entry, status: 'blocked', reason });
    if (book.latched) return block('kill-switch');
    let account: ComposedAccount;
    try {
      account = accountOf(ports, header, entry);
    } catch {
      return block('account-mismatch');
    }
    const orders: AutomationOrder[] = [];
    for (const slot of entry.state.pending) {
      const { actionId, clientOrderId } = orderKey(session, entry.id, slot);
      if (book.failed.has(actionId)) return block('order-rejected');
      const order = book.orders.get(clientOrderId);
      if (!order || order.status === 'intent') {
        if (!queued.has(clientOrderId) || book.settled.has(actionId)) return block('order-unresolved');
        continue;
      }
      queued.delete(clientOrderId);
      if (order.executorId !== account.executorId || order.accountId !== entry.accountId
        || (order.instrument !== undefined && !isDeepStrictEqual(order.instrument, entry.instrument))
        || typeof order.status !== 'string') return block('order-mismatch');
      orders.push({ slot, status: order.status, ...(typeof order.filledQty === 'number' ? { filledQty: order.filledQty } : {}) });
    }
    const at = now();
    const sample = price && isDeepStrictEqual(entry.instrument, price.instrument)
      && Number.isSafeInteger(price.at) && price.at <= at && at - price.at <= 60_000
      && Number.isFinite(price.close) && price.close > 0 ? price : undefined;
    const { order, ...decision } = stepAutomation(entry.plan, entry.state, {
      now: at, orders, ...(sample ? { price: sample.close, priceAt: sample.at } : {}),
    });
    const next = { ...entry, ...decision };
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
    start(session, input) {
      return serialize(session, async () => {
        const spec = definition(input);
        const account = accountOf(ports, await running(session), spec);
        if (account.mode === 'live' && row(input).confirmLive !== true) fail('live-confirm-required');
        const events = await ports.read(session);
        const entries = checkpoints(events);
        const existing = entries.get(spec.id);
        if (existing) {
          if (!isDeepStrictEqual(definition(existing), spec)) fail('automation-conflict');
          return view(existing);
        }
        const book = facts(events);
        if (book.latched) fail('kill-switch');
        for (const other of entries.values()) {
          if (other.accountId !== spec.accountId || instrumentKeyOf(other.instrument) !== instrumentKeyOf(spec.instrument)) continue;
          if (other.status === 'running') fail('automation-conflict');
          // 停止只停止补单，尚在交易所的挂单仍然会成交。等撤单/成交确认后才允许新计划接手。
          for (const slot of other.state.pending) {
            const order = book.orders.get(orderKey(session, other.id, slot).clientOrderId);
            if (order && !['filled', 'canceled', 'rejected'].includes(String(order.status))) fail('automation-conflict');
          }
        }
        return view(await save(session, { ...spec, status: 'running', state: initialAutomationState(spec.plan) }));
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
        for (const entry of checkpoints(events).values()) {
          result.push(view(entry.status === 'running' ? await advance(header, entry, book, price) : entry));
        }
        return result;
      });
    },
  };
}
