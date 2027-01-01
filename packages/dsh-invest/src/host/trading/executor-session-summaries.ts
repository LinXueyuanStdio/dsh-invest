/**
 * 执行会话摘要行的构造：把宿主读取的会话条目折成列表里的一行。
 *
 * `sessionIds` 除了执行会话自己绑定的 agent 会话，还带上它所属策略挂载的会话：
 * 策略的 executor session 由策略页创建时可能没有写 agent 关联，但当前对话仍
 * 应该能在会话面板看到这条策略的会话。
 */
import { projectExecutorSession, type ExecutorSessionSnapshot } from 'dsh-invest-executor-session-projection';
import { EXECUTOR_EVENT_TYPES, type ExecutorEvent, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { PAPER_DEFAULT_INITIAL_CASH } from './executor-session-paper-account.ts';
import type { ExecutorSessionSummaryView } from 'dsh-invest-executor-api';

/** 执行会话条目（宿主 list 的最小字段）。 */
export interface ExecutorSessionSummaryEntry extends SessionFigures {
  readonly sessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
  readonly state: ExecutorSessionSummaryView['status'];
}

/** inspect 返回的列表行字段（缺省 inspect 时为 undefined）。 */
export interface ExecutorSessionSummaryInspection {
  readonly title?: string;
  readonly strategyId?: string;
  readonly mode?: ExecutorSessionSummaryView['mode'];
  readonly riskMode?: string;
  readonly agents: readonly string[];
  readonly header: { readonly accounts: readonly { readonly accountId: string; readonly pluginId?: string; readonly kind?: string }[] };
}

/** 构造一行执行会话摘要。 */
export function executorSessionSummaryOf(
  entry: ExecutorSessionSummaryEntry,
  inspection: ExecutorSessionSummaryInspection | undefined,
  strategyAttachedSessionId?: string,
): ExecutorSessionSummaryView {
  const labels = inspection?.mode === 'paper' ? inspection.header.accounts.flatMap(account =>
    account.pluginId && account.kind ? [[account.accountId, account.pluginId + '/' + account.kind]] : []) : [];
  const sessionIds = [
    ...new Set([
      ...(inspection?.agents ?? []),
      ...(strategyAttachedSessionId === undefined || strategyAttachedSessionId === '' ? [] : [strategyAttachedSessionId]),
    ]),
  ];
  return {
    executorSessionId: entry.sessionId,
    createdAt: entry.createdAt,
    lastSeq: entry.lastSeq,
    ...(entry.startedAt === undefined ? {} : { startedAt: entry.startedAt }),
    ...(entry.stoppedAt === undefined ? {} : { stoppedAt: entry.stoppedAt }),
    ...(entry.metrics === undefined ? {} : { metrics: entry.metrics }),
    ...(inspection?.title === undefined ? {} : { title: inspection.title }),
    ...(inspection?.strategyId === undefined ? {} : { strategyId: inspection.strategyId }),
    ...(inspection?.mode === undefined ? {} : { mode: inspection.mode }),
    ...(inspection?.riskMode === undefined ? {} : { riskRuleId: inspection.riskMode }),
    status: entry.state,
    ...(labels.length ? { accountLabels: Object.fromEntries(labels) } : {}),
    ...(sessionIds.length === 0 ? {} : { sessionIds }),
    ...(inspection === undefined || inspection.header.accounts.length === 0
      ? {}
      : { accountIds: inspection.header.accounts.map((account) => account.accountId) }),
  };
}

export type SessionFigures = Pick<ExecutorSessionSummaryView, 'startedAt' | 'stoppedAt' | 'metrics'>;

export const FIGURE_EVENTS = [
  'session/started', 'session/stopped', 'session/failed',
  ...EXECUTOR_EVENT_TYPES.filter(type => type.startsWith('order/')),
  'fill/fill', 'book/snapshot', 'reconcile/snapshot', 'plugin:backtest-result',
];

interface Totals {
  lastSeq: number;
  startedAt?: number;
  stoppedAt?: number;
  ledger?: ExecutorSessionSnapshot;
  orders: number;
  trades: number;
  result?: { pnl: number; pnlPct: number };
  balances: Map<string, { equity: number; currency?: string }>;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function accumulate(totals: Totals, event: ExecutorEvent): void {
  switch (event.type) {
    case 'session/started':
      totals.startedAt ??= event.at;
      break;
    case 'session/stopped':
    case 'session/failed':
      totals.stoppedAt = event.at;
      break;
    case 'plugin:backtest-result': {
      // 回测引擎直接写终态和成交清单，不经过执行器的下单链。
      const result = event.data as { pnl?: unknown; pnlPct?: unknown; trades?: unknown } | null;
      if (finite(result?.pnl) && finite(result?.pnlPct)) totals.result = { pnl: result.pnl, pnlPct: result.pnlPct };
      if (Array.isArray(result?.trades)) totals.trades = result.trades.length;
      break;
    }
    case 'book/snapshot':
    case 'reconcile/snapshot': {
      const data = event.data as { accountId: string; balances?: { equity?: number; currency?: string } };
      if (data.balances && finite(data.balances.equity)) {
        const { equity, currency } = data.balances;
        totals.balances.set(data.accountId, { equity, ...(currency && { currency }) });
      }
      break;
    }
  }
}

/** 只对会话独占、初始资金已知的模拟账本计算收益，不能把实盘入金当收益。 */
function performance(totals: Totals, header: ExecutorSessionHeader) {
  if (totals.result) return totals.result;
  let initial = 0;
  let equity = 0;
  let currency: string | undefined;
  for (const account of header.accounts) {
    const balance = totals.balances.get(account.accountId);
    if (account.mode !== 'paper' || !balance) return {};
    if (header.accounts.length > 1 && !balance.currency) return {};
    if (currency && currency !== balance.currency) return {};
    currency = balance.currency;
    initial += account.initialCash ?? PAPER_DEFAULT_INITIAL_CASH;
    equity += balance.equity;
  }
  if (!header.accounts.length) return {};
  const pnl = equity - initial;
  return { pnl, ...(initial > 0 ? { pnlPct: pnl / initial * 100 } : {}), ...(currency && { currency }) };
}

/** 订单和成交复用会话页的去重规则，终态只保留计数和各账户最后一份权益。读到 list 的序号为止，后续只折新增事件。 */
export function createSessionFigures(persistence: ExecutorSessionPersistence) {
  const cache = new Map<string, Totals>();
  return async (header: ExecutorSessionHeader, lastSeq: number): Promise<SessionFigures> => {
    const previous = cache.get(header.sessionId);
    const base = previous && previous.lastSeq <= lastSeq ? previous : undefined;
    let totals: Totals = base ?? { lastSeq: 0, orders: 0, trades: 0, balances: new Map() };
    if (totals.lastSeq < lastSeq) {
      const events = await persistence.read(header.sessionId, {
        fromSeq: totals.lastSeq + 1, toSeq: lastSeq, types: FIGURE_EVENTS,
      });
      totals = { ...totals, lastSeq, balances: new Map(totals.balances) };
      const transactions = events.filter(event => event.type.startsWith('order/') || event.type === 'fill/fill');
      if (transactions.length) {
        const ledger = projectExecutorSession(transactions, { initial: totals.ledger });
        totals.ledger = ledger;
        totals.orders = Object.keys(ledger.orders).length;
        totals.trades = Object.keys(ledger.fills).length;
      }
      for (const event of events) accumulate(totals, event);
      if (totals.stoppedAt !== undefined) delete totals.ledger;
      cache.set(header.sessionId, totals);
    }
    const { startedAt, stoppedAt, orders, trades } = totals;
    return {
      ...(startedAt === undefined ? {} : { startedAt }),
      ...(stoppedAt === undefined ? {} : { stoppedAt }),
      metrics: { orders, trades, ...performance(totals, header) },
    };
  };
}
