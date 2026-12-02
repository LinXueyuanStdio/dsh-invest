import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api';
import { ChevronUp, Clock, TrendingUp } from 'lucide-react';
import { createConversationController, createJournalSupervisor, createJournalWindow, createSessionUiState, linkedAgentSessionIds, reduceSessionUi, type ApprovalDecisionError, type OrderChartSubject, type SessionUiAction, type SessionUiState, type TradeAccountStat } from 'dsh-invest-executor-session-ui';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { EquityPoint } from '../shared/trading/index.ts';
import { currentInvestService } from './invest/current.ts';
import { orderChartSymbol } from './chart/order-chart-model.ts';
import { ExecutorOrderChart } from './components/executor-order-chart.tsx';
import { ExecutorSessionEquityChart } from './components/session-equity-chart.tsx';
import { ExecutorSessionSurface } from './executor-session.tsx';
import type { ExecutorEquityPointView } from './executor-session-api.ts';
import { controlExecutorSession, decideExecutorSessionApproval, equitySeriesOf, linkExecutorSession, readExecutorSessionEquity, readExecutorSessionHistory, readExecutorSessionView, setExecutorSessionApprovalPolicy, submitExecutorSessionAction, subscribeExecutorEquity, subscribeExecutorJournal, subscribeExecutorSessionView } from './executor-session-api.ts';
import { IconGaugeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { createBookFeed } from './executor-depth.ts';
import { sharedMarketStream } from './chart/market-stream.ts';
import { fallbackTranslate, type Translate } from './i18n.ts';
import { isLiveExecutorSession } from '../shared/session.ts';
import { getSessionId, subscribeSessionId, withSessionHeader } from './session.ts';
import { readChatDisplayPrefs, writeChatDisplayPrefs } from './chat-prefs.ts';
import { agentSessionInfos, subscribeAgentSessions } from './session-directory.ts';

/* 轮/步复用宿主的 gauge 图标;时钟和趋势用 lucide(第三方),1.75 描边在 13px 下更轻。 */
function FootClock({ size }: { readonly size?: number }): ReactElement { return <Clock size={size} strokeWidth={1.75} />; }
function FootTrend({ size }: { readonly size?: number }): ReactElement { return <TrendingUp size={size} strokeWidth={1.75} />; }
const FOOT_ICONS = { gauge: IconGaugeOutlineRegular, clock: FootClock, trend: FootTrend };
function FoldChevron({ size }: { readonly size?: number }): ReactElement { return <ChevronUp size={size} strokeWidth={1.75} />; }
import { getOpenSession, subscribeNavigation } from './navigation.ts';
import { getShell } from './shell.ts';
import type { ExecutorInfo } from './trading-api.ts';
import { openPluginList, startAgentSession } from './navigation.ts';
import { openSymbolPicker } from './symbol-picker.ts';
import { downloadCsv, positionCsv, transactionCsv } from './session-exports.ts';

export interface ExecutorSessionPageProps {
  readonly executorSessionId: string;
  /** 页面栈里的返回键；局部视图（底页/面板）不传。 */
  onBack?(): void;
  /** 标的搜索弹窗的文案；缺省用字典回退（英文）。 */
  readonly t?: Translate;
  /** 页面栈会传入的语言；盘口走 Hub，宿主深度读固定中文，这里只保留调用面。 */
  readonly locale?: 'zh' | 'en';
}

/**
 * 首次读取会话的骨架。页面栈的背景是宿主 elevated surface，旧实现只画一行
 * 继承色的文字，深色主题下会变成白底白字。骨架沿用会话自己的布局与主题令牌，
 * 让「正在加载」看起来是页面正在成形，而不是空白。
 */
function ExecutorSessionLoading({ t, onBack }: { readonly t: Translate; readonly onBack?: (() => void) | undefined }): ReactElement {
  const label = t('executor.page.loading');
  return (
    <div className="dsh-invest-executor-session-loading" data-executor-session-loading aria-busy="true">
      <header className="dsh-invest-executor-session-loading-header">
        <div className="dsh-invest-executor-session-loading-title-row">
          {onBack === undefined ? null : (
            <button className="dsh-invest-executor-session-loading-back" type="button" data-loading-back onClick={onBack} aria-label={t('back')} title={t('back')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M19 12H5M11 18l-6-6 6-6" />
              </svg>
            </button>
          )}
          <span className="dsh-invest-executor-session-loading-title" aria-hidden="true" />
          <span className="dsh-invest-executor-session-loading-pill is-short" aria-hidden="true" />
          <span className="dsh-invest-executor-session-loading-pill" aria-hidden="true" />
        </div>
        <div className="dsh-invest-executor-session-loading-tabs" aria-hidden="true">
          <span className="dsh-invest-executor-session-loading-tab is-active" />
          <span className="dsh-invest-executor-session-loading-tab is-wide" />
          <span className="dsh-invest-executor-session-loading-tab" />
          <span className="dsh-invest-executor-session-loading-tab is-narrow" />
        </div>
      </header>
      <div className="dsh-invest-executor-session-loading-body">
        <div className="dsh-invest-executor-session-loading-status" role="status" aria-live="polite">
          <span className="dsh-invest-executor-session-loading-dot" aria-hidden="true" />
          <span>{label}</span>
        </div>
        <div className="dsh-invest-executor-session-loading-flow" aria-hidden="true">
          <span className="dsh-invest-executor-session-loading-bubble is-start is-tall" />
          <span className="dsh-invest-executor-session-loading-bubble is-end" />
          <span className="dsh-invest-executor-session-loading-bubble is-start is-wide" />
        </div>
      </div>
      <div className="dsh-invest-executor-session-loading-dock" aria-hidden="true">
        <span className="dsh-invest-executor-session-loading-dock-chip is-active" />
        <span className="dsh-invest-executor-session-loading-dock-chip" />
        <span className="dsh-invest-executor-session-loading-dock-chip is-short" />
        <span className="dsh-invest-executor-session-loading-dock-tail" />
      </div>
    </div>
  );
}

/**
 * 这条 `display` 通知要不要让执行会话页重读。
 *
 * 后台 agent 通过 `invest_action` 连上/停掉/改这条会话时，宿主只推一条 `display`
 * （见 broker 的 `notifyDisplay`）。不接住它，标题末尾的连接状态与状态标签就会停在
 * 动作之前 —— 而「连接成功」正是用户此刻在等的那个变化。别的动作（图表、自选）
 * 由各自的页面订阅同一个事件，不该在这里多读一次。
 * @param action - 刚执行完的宿主动作名。
 * @returns 是否属于执行会话。
 */
export function refreshesExecutorSession(action: string): boolean {
  // `session.*` 是旧名字，但它对 JSONL 会话同样会真的改状态（session.stop / start）。
  return action.startsWith('executor.') || action.startsWith('session.');
}

export function ExecutorSessionPage({ executorSessionId, onBack, t, locale }: ExecutorSessionPageProps): ReactElement {
  /* 下面这三条文案是页面外壳的；正文的 t 由 SessionShell 再收一次并下传。 */
  const translate = t ?? fallbackTranslate;
  const [view, setView] = useState<ExecutorSessionView | undefined>(undefined);
  const conversationController = useMemo(() => createConversationController(), [executorSessionId]);
  const conversationSnapshot = useSyncExternalStore(conversationController.subscribe, conversationController.snapshot, conversationController.snapshot);
  const journalWindow = useMemo(() => createJournalWindow({
    fetchPage: (request) => readExecutorSessionHistory(executorSessionId, request),
  }), [executorSessionId]);
  const journalSnapshot = useSyncExternalStore(journalWindow.subscribe, journalWindow.snapshot, journalWindow.snapshot);
  const chatHistory = useMemo(() => ({
    activity: journalSnapshot.entries,
    firstSeq: journalSnapshot.firstSeq,
    hasMore: journalSnapshot.hasMore,
    totalEvents: Math.max(view?.history?.totalEvents ?? 0, journalSnapshot.lastSeq),
    loadedEvents: journalSnapshot.entries.length,
    historyWasPartial: journalSnapshot.historyWasPartial,
    status: journalSnapshot.status,
    ...(journalSnapshot.error === undefined ? {} : { error: journalSnapshot.error }),
    loadOlder: () => journalWindow.loadOlder(),
    loadThrough: (targetSeq: number) => journalWindow.loadThrough(targetSeq),
    consumeOlder: () => true,
    retry: () => journalWindow.retry(),
  }), [journalSnapshot, journalWindow, view?.history?.totalEvents]);
  const [ui, setUi] = useState<SessionUiState | undefined>(undefined);
  /* 显示偏好是全局的，不跟 session 走；读不到就按默认值开局。 */
  const chatPrefs = useMemo(() => readChatDisplayPrefs(), []);
  const chatPrefsRef = useRef(chatPrefs.prefs);
  const [error, setError] = useState<string | undefined>(undefined);
  const [approvalError, setApprovalError] = useState<ApprovalDecisionError | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [nonce, setNonce] = useState(0);
  /* 权益推送到达时顺手刷一次账户汇总；没有定时器。 */
  const [statsTick, setStatsTick] = useState(0);
  const [streamDown, setStreamDown] = useState(false);
  const [joining, setJoining] = useState(false);
  /*
   * 标题末尾的「已连接」要能列出**每一条**连着这条执行会话的 agent session。
   * 目录在宿主 `sessions` 里（标题/运行状态/最近活动），只读快照，不发请求。
   */
  const linkedAgentIds = linkedAgentSessionIds(view?.link);
  const agentSessions = useSyncExternalStore(
    subscribeAgentSessions,
    () => agentSessionInfos(linkedAgentIds),
    () => agentSessionInfos(linkedAgentIds),
  );
  const currentSessionId = useSyncExternalStore(subscribeSessionId, getSessionId, getSessionId);
  /** 宿主的「切会话」能力可能晚到/缺席；缺席时徽标只报状态，不做一次空点击。 */
  const openSession = useSyncExternalStore(subscribeNavigation, getOpenSession, getOpenSession);
  const [tradeStats, setTradeStats] = useState<Readonly<Record<string, TradeAccountStat>>>({});
  /* 宿主推整份按账户的序列；账户筛选与汇总是这一帧的纯函数。 */
  const [equityAll, setEquityAll] = useState<readonly ExecutorEquityPointView[]>([]);
  const [equityLoading, setEquityLoading] = useState(true);
  const [equityError, setEquityError] = useState<string | undefined>(undefined);
  const [equityUnsupported, setEquityUnsupported] = useState(false);
  /* 订阅端口放弃后才置真：降级读只在这条路上发生。 */
  const [equityDown, setEquityDown] = useState(false);
  const [equityAttempt, setEquityAttempt] = useState(0);
  /* 账户筛选：空 = 全部（客户端按账户汇总，宿主只推一份序列）。 */
  const [equityAccount, setEquityAccount] = useState<string | undefined>(undefined);
  const equityPoints: readonly EquityPoint[] = useMemo(
    () => equitySeriesOf(equityAll, equityAccount),
    [equityAll, equityAccount],
  );
  const [instruments, setInstruments] = useState<Readonly<Record<string, readonly { readonly symbol: string; readonly label?: string }[]>>>({});
  const [executorInfos, setExecutorInfos] = useState<Readonly<Record<string, ExecutorInfo>>>({});
  /* 首屏快照与推送共用同一条查询；盘口随页面挂载，不需要按 instrument 重建。 */
  const bookFeed = useMemo(() => createBookFeed(sharedMarketStream()), []);

  useEffect(() => {
    if (view === undefined) return;
    conversationController.replace(journalSnapshot.entries, view.turns ?? [], {
      executorSessionId: view.executorSessionId,
      status: view.status,
      clock: view.clock,
      approvals: view.approvals,
      accounts: view.accounts,
      ...(journalSnapshot.baseline === undefined ? {} : { baseline: journalSnapshot.baseline }),
    });
  }, [conversationController, journalSnapshot.entries, view]);

  /*
   * 后台 agent 的动作（连接/停止/下单）是 display 类：宿主推一条 `display`，这里
   * 重读一次快照。SSE 也会带着新事件到，但那条流可能在断线重连里慢一拍 —— 用户点了
   * 「连接」之后标题末尾还写着「未连接」，是比多读一次严重得多的错。
   */
  useEffect(() => {
    const shell = getShell();
    if (shell === undefined) return undefined;
    return shell.onDisplayApplied((action) => {
      if (refreshesExecutorSession(action)) setNonce((value) => value + 1);
    });
  }, [executorSessionId]);

  useEffect(() => {
    let alive = true;
    setError(undefined);
    readExecutorSessionView(executorSessionId).then((next) => {
      if (!alive) return;
      journalWindow.open({ entries: next.activity, hasMore: next.history?.hasMore === true });
      setView(next);
      setUi((current) => current ?? createSessionUiState({
        executorIds: next.executors.map((entry) => entry.executorId),
        accountIds: next.accounts.map((entry) => entry.accountId),
        pendingApprovalIds: next.approvals.filter((entry) => entry.outcome === undefined).map((entry) => entry.actionId),
        chatMode: chatPrefs.prefs.mode,
        collapseTiming: chatPrefs.prefs.collapseTiming,
      }));
    }).catch((reason: unknown) => {
      if (alive) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { alive = false; };
  }, [executorSessionId, nonce]);

  useEffect(() => {
    if (view === undefined || view.asOfSeq === 0) return undefined;
    const supervisor = createJournalSupervisor({
      startFrom: view.asOfSeq + 1,
      cursor: () => Math.max(view.asOfSeq + 1, journalWindow.snapshot().lastSeq + 1),
      connect: (fromSeq, sink) => subscribeExecutorJournal(executorSessionId, fromSeq, { onFrame: sink.frame, onError: sink.error }),
      onFrame: (frame) => {
        if (frame.type === 'opened') journalWindow.open({ entries: frame.entries, hasMore: frame.hasMore, baseline: frame.chatBaseline });
        else journalWindow.append(frame.entry);
      },
    });
    supervisor.start();
    return () => { supervisor.stop(); };
  }, [executorSessionId, journalWindow, view === undefined, view?.asOfSeq === 0]);

  /*
   * 主视图的增量流：从首帧 asOfSeq 之后开始读；断线重连 3 次后降级为 15s 轮询。
   * 空日志（asOfSeq=0）不连 —— 没有事件可推，首帧快照就够。
   */
  useEffect(() => {
    if (view === undefined || view.asOfSeq === 0) return undefined;
    let alive = true;
    let stop: (() => void) | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const from = view.asOfSeq + 1;
    const connect = (): void => {
      stop = subscribeExecutorSessionView(executorSessionId, from, {
        onOpen: () => { failures = 0; if (alive) setStreamDown(false); },
        onView: (next) => {
          if (alive) {
            setView(next);
            setStreamDown(false);
          }
        },
        onPatch: (patch) => {
          if (alive) {
            setView((current) => current === undefined ? current : ({ ...current, ...patch } as ExecutorSessionView));
          }
        },
        onError: () => {
          if (!alive) return;
          failures += 1;
          if (failures < 3) retry = setTimeout(connect, 1_500);
          else setStreamDown(true);
        },
        /*
         * mux 上「断流」不是错误：连接层原地重连，页面一次请求都不该多发。
         * 只有连接层放弃时它才报 `onDown`，那才是切降级轮询的时机。
         */
        onDown: () => { if (alive) setStreamDown(true); },
      });
    };
    connect();
    return () => {
      alive = false;
      stop?.();
      if (retry !== undefined) clearTimeout(retry);
    };
  }, [executorSessionId, view === undefined, view?.asOfSeq === 0]);

  /* 流不可用（老宿主/代理截断）时的慢轮询；比原来的 3s 全量快照轻。 */
  useEffect(() => {
    if (!streamDown) return undefined;
    const timer = setInterval(() => { setNonce((value) => value + 1); }, 15_000);
    return () => { clearInterval(timer); };
  }, [streamDown]);

  /*
   * 旧详情页的统计卡口径：账户汇总给出权益、盈亏、持仓市值与起始权益；
   * view 里没有「无持仓时的 0」，也没有起始权益。读不到就回退 view。
   */
  const accountKey = view?.accounts.map((account) => account.accountId).join(',') ?? '';
  useEffect(() => {
    const accounts = view?.accounts ?? [];
    if (accounts.length === 0) { setTradeStats({}); return undefined; }
    let alive = true;
    void Promise.all(accounts.map(async (account): Promise<readonly [string, TradeAccountStat] | undefined> => {
      try {
        const headers = withSessionHeader();
        const response = await fetch(`/dsh-invest/executor-sessions/${encodeURIComponent(executorSessionId)}/accounts/${encodeURIComponent(account.accountId)}/summary`, { headers });
        if (!response.ok) return undefined;
        const body = await response.json() as { summary?: Record<string, unknown> };
        const summary = body.summary;
        if (summary === undefined) return undefined;
        const equity = summary['equity'];
        const pnl = summary['pnl'];
        const dayPnl = summary['dayPnl'];
        const positionsValue = summary['positionsValue'];
        const startingEquity = summary['startingEquity'];
        if (typeof equity !== 'number' || typeof pnl !== 'number' || typeof dayPnl !== 'number' || typeof positionsValue !== 'number') return undefined;
        return [account.accountId, { equity, pnl, dayPnl, positionsValue, ...(typeof startingEquity === 'number' ? { startingEquity } : {}) }] as const;
      } catch {
        return undefined;
      }
    })).then((entries) => {
      if (!alive) return;
      const next: Record<string, TradeAccountStat> = {};
      for (const entry of entries) if (entry !== undefined) next[entry[0]] = entry[1];
      setTradeStats(next);
    });
    return () => { alive = false; };
    // view 里的账户集合变化、显示动作、或权益推送（成交/对账）时重读；没有定时器。
  }, [executorSessionId, nonce, accountKey, statsTick]);

  /*
   * 权益曲线由宿主按会话日志合成，日志变化后推一帧完整序列；页面不轮询。
   * mux 层放弃时才退回 HTTP 读取（旧宿主没有这个 kind 也能画出曲线）。
   */
  useEffect(() => {
    let alive = true;
    setEquityLoading(true);
    const stop = subscribeExecutorEquity(executorSessionId, {
      onPoints: (points) => {
        if (!alive) return;
        setEquityAll(points);
        setEquityDown(false);
        setEquityUnsupported(false);
        setEquityError(undefined);
        setEquityLoading(false);
        setStatsTick((value) => value + 1);
      },
      onError: (error) => { if (alive) setEquityError(error.message); },
      onDown: () => { if (alive) setEquityDown(true); },
    });
    return () => { alive = false; stop(); };
  }, [executorSessionId, equityAttempt]);

  /* 降级：连接层放弃时按账户读一次 HTTP；账户切换也只在这条路上重读。 */
  useEffect(() => {
    if (!equityDown) return undefined;
    let alive = true;
    setEquityLoading(true);
    void readExecutorSessionEquity(executorSessionId, {
      ...(equityAccount === undefined ? {} : { account: equityAccount }),
      limit: 500,
    }).then((body) => {
      if (!alive) return;
      const points = body.points
        .filter((point) => Number.isFinite(point.at) && Number.isFinite(point.equity)
          && Number.isFinite(point.cash) && Number.isFinite(point.positionsValue))
        .map((point) => ({ ...point, ...(equityAccount === undefined ? {} : { accountId: equityAccount }) }));
      setEquityAll(points);
      setEquityUnsupported(false);
      setEquityError(undefined);
      setStatsTick((value) => value + 1);
    }).catch((reason: unknown) => {
      if (!alive) return;
      const message = reason instanceof Error ? reason.message : String(reason);
      if (message.includes('404')) setEquityUnsupported(true);
      else setEquityError(message);
    }).finally(() => { if (alive) setEquityLoading(false); });
    return () => { alive = false; };
  }, [equityDown, executorSessionId, equityAccount]);

  useEffect(() => {
    let alive = true;
    const trading = getShell()?.trading;
    if (trading === undefined) return () => { alive = false; };
    void trading.listExecutors().then((rows) => {
      if (!alive) return;
      setExecutorInfos(Object.fromEntries(rows.map((row) => [row.id, row])));
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [executorSessionId]);

  useEffect(() => {
    if (view === undefined) return;
    for (const executor of view.executors) {
      if (instruments[executor.pluginId] !== undefined) continue;
      void (async () => {
        const headers = withSessionHeader();
        const catalog = await fetch(`/dsh-invest/catalog/search?venues=${encodeURIComponent(executor.pluginId)}&limit=80`, { headers })
          .then(async (response) => response.ok ? await response.json() as { rows?: readonly { ticker: string; description?: string; name?: string }[] } : { rows: [] })
          .catch(() => ({ rows: [] as readonly { ticker: string; description?: string; name?: string }[] }));
        let rows = catalog.rows ?? [];
        if (rows.length === 0) {
          const data = await fetch(`/dsh-invest/data/${encodeURIComponent(executor.pluginId)}/symbols`, { headers })
            .then(async (response) => response.ok ? await response.json() as { symbols?: readonly { ticker: string; description?: string }[] } : { symbols: [] })
            .catch(() => ({ symbols: [] as readonly { ticker: string; description?: string }[] }));
          rows = data.symbols ?? [];
        }
        setInstruments((current) => current[executor.pluginId] !== undefined ? current : {
          ...current,
          [executor.pluginId]: rows.map((row) => ({ symbol: row.ticker, ...(row.description ?? row.name ? { label: row.description ?? row.name } : {}) })),
        });
      })();
    }
  }, [view, instruments]);

  if (error !== undefined) {
    return (
      <div className="dsh-invest-executor-session-page-error" role="alert">
        <p>{translate('executor.page.loadFailed', { error })}</p>
        <button type="button" onClick={() => setNonce((value) => value + 1)}>{translate('retry')}</button>
      </div>
    );
  }

  if (view === undefined || ui === undefined) {
    return <ExecutorSessionLoading t={translate} onBack={onBack} />;
  }

  const onUi = (action: SessionUiAction): void => {
    setUi((current) => current === undefined ? current : reduceSessionUi(current, action));
    if (action.type !== 'set-chat-mode' && action.type !== 'set-collapse-timing') return;
    const next = action.type === 'set-chat-mode'
      ? { ...chatPrefsRef.current, mode: action.mode }
      : { ...chatPrefsRef.current, collapseTiming: action.timing };
    chatPrefsRef.current = next;
    writeChatDisplayPrefs(next);
  };
  const onSubmitTicket = (call: ActionCall): void => {
    setBusy(true);
    void submitExecutorSessionAction(executorSessionId, call)
      .then(() => setNonce((value) => value + 1))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false));
  };
  const surfaceView = {
    ...view,
    actions: view.actions.map((action) => {
      if (action.target.kind !== 'executor') return action;
      const targetId = action.target.executorId;
      const executor = view.executors.find((entry) => entry.executorId === targetId);
      const list = executor === undefined ? undefined : instruments[executor.pluginId];
      const info = executorInfos[targetId];
      const capabilities = {
        ...action.capabilities,
        ...(list === undefined || list.length === 0 ? {} : { instruments: list }),
        ...(info?.orderEntryTypes === undefined ? {} : { orderTypes: info.orderEntryTypes }),
        ...(info?.timeInForces === undefined ? {} : { timeInForces: info.timeInForces }),
        ...(info?.postOnly === undefined ? {} : { postOnly: info.postOnly }),
      };
      return Object.keys(capabilities).length === 0 ? action : { ...action, capabilities };
    }),
  };
  const onDecideApproval = (actionId: string, outcome: 'approved' | 'rejected'): void => {
    setApprovalError(undefined);
    setBusy(true);
    void decideExecutorSessionApproval(executorSessionId, actionId, outcome)
      .then(() => setNonce((value) => value + 1))
      .catch((reason: unknown) => setApprovalError({ actionId, message: reason instanceof Error ? reason.message : String(reason) }))
      .finally(() => setBusy(false));
  };
  const onApprovalPolicy = (actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent'): Promise<void> => {
    setApprovalError(undefined);
    return setExecutorSessionApprovalPolicy(executorSessionId, actionId, policy)
      .then(() => { setNonce((value) => value + 1); })
      .catch((reason: unknown) => {
        setApprovalError({ actionId, message: reason instanceof Error ? reason.message : String(reason) });
        throw reason;
      });
  };
  const control = (action: 'stop'): void => {
    setBusy(true);
    void controlExecutorSession(executorSessionId, action)
      .then(() => setNonce((value) => value + 1))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false));
  };
  const pickSymbol = (venue: string, current: string, kind: string): Promise<string | undefined> =>
    openSymbolPicker({ venue, current, kind, t: t ?? fallbackTranslate });
  const onBrowsePlugins = (): void => { openPluginList(); };
  const onCreatePlugin = (): void => {
    const started = startAgentSession('Create a DSH Invest plugin: first ask what data or page it should provide, then implement and test it following the repository conventions.');
    if (!started) openPluginList();
  };
  const onDownloadTransactions = (): void => { downloadCsv(`transaction-${executorSessionId}.csv`, transactionCsv(view)); };
  const onDownloadPositions = (): void => { downloadCsv(`position-${executorSessionId}.csv`, positionCsv(view)); };
  /*
   * 当前会话就在连接里时，徽标不提供跳转；菜单里点它也只是关掉菜单。
   * 没有 `openSession` 的部署传 undefined —— 徽标不假装可点。
   */
  const onOpenAgentSession = openSession === undefined
    ? undefined
    : (sessionId: string): void => {
      if (sessionId === currentSessionId) return;
      openSession(sessionId);
    };
  /*
   * 把当前会话接进这条执行会话。HTTP 的 link 对「已经连着」回 404（写侧不重复 opened），
   * 所以失败时重读一次：只要当前会话已经在 sessionIds 里，就当成功，不把重复点击报成错。
   */
  const onJoinAgentSession = currentSessionId === undefined
    ? undefined
    : (): void => {
      setJoining(true);
      void linkExecutorSession(executorSessionId, currentSessionId)
        .then(() => { setNonce((value) => value + 1); })
        .catch(async () => {
          const next = await readExecutorSessionView(executorSessionId).catch(() => undefined);
          if (next?.link.sessionIds?.includes(currentSessionId) === true) {
            setView(next);
            return;
          }
          setError(translate('executor.page.joinFailed'));
        })
        .finally(() => { setJoining(false); });
    };
  const equityAccounts = view.accounts.map((account) => ({ accountId: account.accountId, label: account.label }));
  return (
    <div className="dsh-invest-session-page dsh-invest-executor-session-page" data-executor-session-page data-executor-session-id={executorSessionId}>
      <ExecutorSessionSurface t={translate} view={surfaceView} renderOrderChart={(subject: OrderChartSubject) => <ExecutorOrderChart t={translate} locale={locale ?? (t?.locale === 'en' ? 'en' : 'zh')} view={surfaceView} subject={subject} />} onOpenInstrument={(subject: OrderChartSubject) => { currentInvestService()?.openInstrument(orderChartSymbol(subject) ?? subject.instrument); }} onDownloadTransactions={onDownloadTransactions} onDownloadPositions={onDownloadPositions} agentSessions={agentSessions} {...(currentSessionId === undefined ? {} : { currentSessionId })} {...(onOpenAgentSession === undefined ? {} : { onOpenAgentSession })} {...(onJoinAgentSession === undefined ? {} : { onJoinAgentSession })} joining={joining} ui={ui} onUi={onUi} chatHistory={chatHistory} chatConversation={conversationSnapshot} {...(onBack === undefined ? {} : { onBack })} tradeStats={tradeStats} equityCard={<ExecutorSessionEquityChart
      t={t ?? fallbackTranslate}
      accounts={equityAccounts}
      {...(equityAccount === undefined ? {} : { account: equityAccount })}
      onAccountChange={(value: string) => { setEquityAccount(value === '' ? undefined : value); }}
      points={equityPoints}
      loading={equityLoading}
      {...(equityUnsupported ? { unsupported: true } : {})}
      {...(equityError === undefined ? {} : { error: equityError })}
      onRetry={() => { setEquityAttempt((value) => value + 1); }}
    />} foldIcon={FoldChevron} footIcons={FOOT_ICONS} approvalError={approvalError} onDecideApproval={onDecideApproval} onApprovalPolicy={onApprovalPolicy} onStop={view.status === 'running' && !isLiveExecutorSession(executorSessionId) ? () => control('stop') : undefined} onSubmitTicket={onSubmitTicket} busy={busy} now={() => Date.now()} loadBook={bookFeed.loadBook} subscribeBook={bookFeed.subscribeBook} pickSymbol={pickSymbol} onBrowsePlugins={onBrowsePlugins} onCreatePlugin={onCreatePlugin} />
    </div>
  );
}
