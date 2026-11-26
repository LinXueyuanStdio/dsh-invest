/**
 * 图表里的执行器下单面板。
 *
 * 图表只认识 ticker；这里按 ticker 的 provider/市场找到对应 executor，确保有一条
 * JSONL 执行会话，然后把 `buildDockViews` 解析出的 provider ticket 画出来。提交走
 * `order.place` 的 ActionCall，和 Executor Session 页面是同一条路。
 *
 * @module dsh-invest/client/chart/executor-ticket
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ExecutorSessionCreateInput } from 'dsh-invest-executor-api';
import { ensureActionUiStyles, type ApprovalPolicy } from 'dsh-invest-executor-action-ui';
import { buildDockViews, createSessionUiState, ensureSessionUiStyles, pendingApprovalOf, SessionApprovalComposer, translatorFor, type Translate } from 'dsh-invest-executor-session-ui';
import { createExecutorSession, decideExecutorSessionApproval, readExecutorSessionView, setExecutorSessionApprovalPolicy, submitExecutorSessionAction } from '../executor-session-api.ts';
import type { TradingApi } from '../trading-api.ts';
import { instrumentOfSymbol, matchingExecutors, type ExecutorMatch } from './executor-match.ts';
import { createBookFeed } from '../executor-depth.ts';
import { sharedMarketStream } from './market-stream.ts';

/** 稳定复用：同一个 executor/账户在同一个浏览器里只建一条手动会话。 */
const STORE_PREFIX = 'dsh-invest:chart-executor-session:';
const memoryStore = new Map<string, string>();

function storeKey(match: ExecutorMatch): string {
  return `${STORE_PREFIX}${match.executor.id}:${match.account?.id ?? 'paper'}`;
}

function readStored(key: string): string | undefined {
  try {
    return globalThis.localStorage?.getItem(key) ?? memoryStore.get(key);
  } catch {
    return memoryStore.get(key);
  }
}

function writeStored(key: string, executorSessionId: string): void {
  memoryStore.set(key, executorSessionId);
  try {
    globalThis.localStorage?.setItem(key, executorSessionId);
  } catch {
    // 隐私模式：内存里复用即可。
  }
}

function newSessionId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return `es_${uuid === undefined ? Math.random().toString(36).slice(2, 14) : uuid.replaceAll('-', '').slice(0, 12)}`;
}

function createInputOf(match: ExecutorMatch, executorSessionId: string): ExecutorSessionCreateInput {
  const executor = match.executor;
  const pluginId = executor.venue ?? executor.id.split(':')[1] ?? 'unknown';
  const kind = executor.kind ?? executor.market ?? 'spot';
  const account = match.account;
  const mode = account === undefined ? 'paper' : (account.mode === 'testnet' ? 'testnet' : 'live');
  return {
    sessionId: executorSessionId,
    by: 'human',
    accounts: [{
      executorId: executor.id,
      pluginId,
      kind,
      mode,
      accountId: account?.id ?? `paper:${executorSessionId}:${executor.id.replaceAll(':', '-')}`,
      venue: pluginId,
      accountRef: account?.id ?? `paper:${executorSessionId}:${executor.id}`,
      ...(account === undefined ? { initialCash: 10_000 } : {}),
    }],
    scheduler: { kind: 'every', everyMs: 60_000 },
    riskMode: mode === 'paper' ? 'full-access' : 'human-approval',
  };
}

/**
 * 找一条能渲染的会话：先读上次记下的 id；缺失/已停止就新建。
 *
 * @param match - 已匹配的 executor/账户。
 * @returns 新会话视图。
 */
async function ensureSession(match: ExecutorMatch): Promise<ExecutorSessionView> {
  const key = storeKey(match);
  const known = readStored(key);
  if (known !== undefined) {
    try {
      const view = await readExecutorSessionView(known);
      if (view.status !== 'stopped' && view.executors.some((entry) => entry.executorId === match.executor.id)) return view;
    } catch {
      // 旧 id 不在这个工作区/已被删；下面重建。
    }
  }
  const executorSessionId = newSessionId();
  const created = await createExecutorSession(createInputOf(match, executorSessionId));
  writeStored(key, created.executorSessionId);
  return created;
}

export interface ChartExecutorTicketProps {
  /** 图表（Vela）语言下的本地短句；chart 面板已有自己的文案函数。 */
  readonly text: (zh: string, en: string) => string;
  readonly api: TradingApi;
  readonly locale: 'zh' | 'en';
  readonly symbol: string;
  /** ticket 是否接管了面板；false 时调用方保留旧表单。 */
  onActive?(active: boolean): void;
  onError?(message: string | undefined): void;
}

export function ChartExecutorTicket({ text, api, locale, symbol, onActive, onError }: ChartExecutorTicketProps): ReactElement {
  const [match, setMatch] = useState<ExecutorMatch | undefined>(undefined);
  const [view, setView] = useState<ExecutorSessionView | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalError, setApprovalError] = useState<{ actionId: string; message: string } | undefined>(undefined);
  const [approvalPolicy, setApprovalPolicy] = useState<ApprovalPolicy>('auto-reject');
  const alive = useRef(true);
  const t: Translate = useMemo(() => translatorFor(locale), [locale]);

  useEffect(() => {
    ensureSessionUiStyles();
    ensureActionUiStyles();
  }, []);

  useEffect(() => {
    alive.current = true;
    setMatch(undefined);
    setView(undefined);
    setError(undefined);
    onActive?.(false);
    void (async () => {
      try {
        const [executors, state] = await Promise.all([api.listExecutors(), api.readState()]);
        const first = matchingExecutors(executors, state.accounts.items, symbol)[0];
        if (first === undefined) {
          if (alive.current) {
            setError(text('这张图没有匹配的执行器', 'No executor matches this chart'));
            onError?.(text('这张图没有匹配的执行器', 'No executor matches this chart'));
          }
          return;
        }
        if (!alive.current) return;
        setMatch(first);
        const ensured = await ensureSession(first);
        if (!alive.current) return;
        setView(ensured);
        onError?.(undefined);
      } catch (caught) {
        if (!alive.current) return;
        const message = caught instanceof Error ? caught.message : String(caught);
        setError(message);
        onError?.(message);
      }
    })();
    return () => { alive.current = false; };
  }, [api, symbol, text]);

  const viewId = view?.executorSessionId;
  useEffect(() => {
    if (viewId === undefined) return undefined;
    const timer = setInterval(() => {
      void readExecutorSessionView(viewId).then((next) => {
        if (!alive.current) return;
        /*
         * 3 秒一次只是兜底轮询:快照没前进时保留上一份引用,票据(含输入框与
         * 开平仓表格)就不用每个周期重渲染一次。
         */
        setView((previous) => previous !== undefined && previous.asOfSeq === next.asOfSeq && previous.status === next.status
          ? previous
          : next);
      }).catch(() => { /* 保留上一帧 */ });
    }, 3_000);
    return () => { clearInterval(timer); };
  }, [viewId]);

  /* 首屏快照与推送共用同一条查询（与执行会话页同一个实现）。 */
  const bookFeed = useMemo(() => createBookFeed(sharedMarketStream()), []);
  const seed = useMemo(() => {
    if (match === undefined) return undefined;
    return {
      executorId: match.executor.id,
      instrument: instrumentOfSymbol(symbol),
      side: 'buy' as const,
      type: 'limit' as const,
      qty: '',
      nonce: Date.now(),
    };
  }, [symbol, match?.executor.id]);

  const refresh = async (): Promise<void> => {
    if (viewId === undefined) return;
    try {
      const next = await readExecutorSessionView(viewId);
      if (alive.current) setView(next);
    } catch {
      // 保留上一帧；下一轮轮询再试。
    }
  };

  const submit = (call: ActionCall): void => {
    if (viewId === undefined || busy) return;
    setBusy(true);
    setError(undefined);
    void submitExecutorSessionAction(viewId, call)
      .then(() => refresh())
      .catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : String(caught);
        if (alive.current) { setError(message); onError?.(message); }
      })
      .finally(() => { if (alive.current) setBusy(false); });
  };

  const ui = view !== undefined && match !== undefined
    ? {
      ...createSessionUiState({
        executorIds: [match.executor.id],
        ...(match.account === undefined ? {} : { accountIds: [match.account.id] }),
      }),
      collapsed: false,
    }
    : undefined;
  const pending = view !== undefined && ui !== undefined ? pendingApprovalOf(view, ui) : [];
  const surfaceView = view === undefined
    ? undefined
    : {
      ...view,
      actions: view.actions.map((action) => action.target.kind === 'executor' && action.name === 'order.place'
        ? {
          ...action,
          capabilities: {
            ...action.capabilities,
            ...(match?.executor.orderEntryTypes === undefined ? {} : { orderTypes: match.executor.orderEntryTypes }),
            ...(match?.executor.timeInForces === undefined ? {} : { timeInForces: match.executor.timeInForces }),
            ...(match?.executor.postOnly === undefined ? {} : { postOnly: match.executor.postOnly }),
          },
        }
        : action),
    };
  const dock = surfaceView !== undefined && ui !== undefined && seed !== undefined
    ? buildDockViews({
      t,
      view: surfaceView,
      ui,
      onSubmitTicket: submit,
      ticketSeed: seed,
      /* 图表里的下单面板和会话页一样有盘口；少了这一对，ticket 的盘口整块不出现。 */
      loadBook: bookFeed.loadBook,
      subscribeBook: bookFeed.subscribeBook,
    })
    : undefined;
  const decide = (actionId: string, outcome: 'approved' | 'rejected'): void => {
    if (viewId === undefined) return;
    setApprovalError(undefined);
    setApprovalBusy(true);
    void decideExecutorSessionApproval(viewId, actionId, outcome).then(() => refresh()).catch((caught: unknown) => {
      const message = caught instanceof Error ? caught.message : String(caught);
      /* 决定失败留在卡里重试；不要换成整张图表的错误页。 */
      if (alive.current) setApprovalError({ actionId, message });
    }).finally(() => { if (alive.current) setApprovalBusy(false); });
  };
  const changePolicy = (actionId: string, next: ApprovalPolicy): void => {
    if (viewId === undefined) return;
    setApprovalError(undefined);
    void setExecutorSessionApprovalPolicy(viewId, actionId, next).then(() => {
      if (!alive.current) return;
      setApprovalPolicy(next);
      return refresh();
    }).catch((caught: unknown) => {
      const message = caught instanceof Error ? caught.message : String(caught);
      if (alive.current) setApprovalError({ actionId, message });
    });
  };

  const active = pending.length > 0 || dock?.orderKind === 'ticket';
  useEffect(() => {
    onActive?.(active);
  }, [active, onActive]);

  if (error !== undefined && view === undefined) {
    return <p className="dsh-invest-chart-executor-ticket-status" role="status">{error}</p>;
  }
  if (pending.length > 0) {
    return (
      <div className="dsh-invest-chart-executor-ticket" data-chart-executor-ticket data-executor-id={match?.executor.id}>
        {error === undefined ? null : <p className="dsh-invest-chart-executor-ticket-error" role="alert">{error}</p>}
        <SessionApprovalComposer
          t={t}
          approvals={pending}
          view={view}
          busy={approvalBusy}
          {...(approvalError === undefined ? {} : { error: approvalError })}
          policy={approvalPolicy}
          onDecide={decide}
          onPolicyChange={changePolicy}
        />
      </div>
    );
  }
  if (dock === undefined) {
    return <p className="dsh-invest-chart-executor-ticket-status" role="status">{text('正在准备执行器…', 'Preparing executor…')}</p>;
  }
  return (
    <div className="dsh-invest-chart-executor-ticket" data-chart-executor-ticket data-executor-id={match?.executor.id}>
      {error === undefined ? null : <p className="dsh-invest-chart-executor-ticket-error" role="alert">{error}</p>}
      {dock.order}
    </div>
  );
}
