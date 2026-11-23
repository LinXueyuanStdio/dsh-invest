/**
 * /strategy 的工作区壳:策略列表 → 策略详情 → Executor Session 状态。
 *
 * 列表/详情/Executor Session 各自是独立组件;Executor Session 页拥有下单、审批、触发器和 journal 行为。
 * 管理工作区负责创建 Strategy/Executor Session,不再复用旧的平铺页。
 *
 * Executor Session 的聚合指标(`ExecutorSessionSummary`)由**这一层**统一读一次:列表与详情要的是同一批数字,
 * 让每个组件各自去读就会变成 N+1,而且同一个 Executor Session 在两个页面上可能显示不同的值。
 *
 * @module dsh-invest/client/components/trading-workspace-page
 */

import { shouldPollNow } from '../panel-visibility.ts';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { ExecutorSession, ExecutorSessionSummary } from '../../shared/trading/index.ts';
import { listExecutorSessions } from '../executor-session-api.ts';
import { DEFAULT_LOCALE, resolveText, type LocaleId, type LocalizedText } from '../../shared/locale.ts';
import type { InvestSettings } from '../../shared/settings.ts';
import type { SettingsApi } from '../settings-api.ts';
import type { Translate } from '../i18n.ts';
import { getShell } from '../shell.ts';
import { reportToHost } from '../diagnostics.ts';
import { getRequestWorkspace, getSessionId, subscribeSessionId, subscribeWorkspace, withSessionHeader } from '../session.ts';
import { createDownloadsApi, type DownloadsApi, type InstallationView } from '../downloads-api.ts';
import type { ExecutorPageInfo, ExecutorPageOptions, PendingApproval, TradingApi, TradingState } from '../trading-api.ts';
import { useExecutorPager } from '../executor-pager.ts';
import type { InvestPagesApi } from '../invest/pages.ts';
import type { PageSeat } from '../../shared/pages.ts';
import { EXECUTOR_SESSION_PAGE, executorSessionPageTitle, type ExecutorSessionPageParams } from '../pages/executor-session-page.tsx';
import { findExecutorSession, findStrategy, listStrategies, resolveView, type TradingWorkspaceView } from '../trading-workspace.ts';
import { ActivityDialog } from './activity-dialog.tsx';
import { ExecutorSessionLauncher } from './session-launcher.tsx';
import { StrategyManage } from './strategy-manage.tsx';
import { ExecutorSessionWorkspace } from './session-workspace.tsx';
import { StrategyDetail } from './strategy-detail.tsx';
import { StrategyEditor } from './strategy-editor.tsx';
import { StrategyDisclaimer, disclaimerAcknowledged, rememberDisclaimer } from './strategy-disclaimer.tsx';
import { SettingsDialog, type SettingsDialogTab } from './settings-dialog.tsx';
import { StrategyList } from './strategy-list.tsx';
import { StrategyWizard } from './strategy-wizard.tsx';
import { SimulatorPage } from './simulator-page.tsx';
import { SimulatorDataPage } from './simulator-data-page.tsx';
import { TradingHeader, type TradingHeaderAction } from './trading-header.tsx';

/** 本页路径的 sessionStorage 前缀;关掉侧栏 tab 再回来不该退回策略列表。 */
const VIEW_KEY_PREFIX = 'dsh-invest:workspace-view:';

/* 会话投影的廉价签名:内容没变就不换引用,列表的 memo 才能真的省下工作。 */
function jsonlKeyOf(rows: readonly import('dsh-invest-executor-api').ExecutorSessionSummaryView[]): string {
  return rows.map((row) => `${row.executorSessionId}\u0000${row.status}\u0000${row.createdAt}\u0000${row.title ?? ''}`).join('\u0001');
}

/**
 * `/sources` 的 `label` 是双语的（{@link LocalizedText}），不是字符串。
 *
 * 与 `settings-api.ts` 的 `localizedOf` 同一判据：两种语言都非空才收；缺一种
 * 就退回 id，而不是把整条源丢掉。按当前界面语言选，不按浏览器语言猜 ——
 * `t.locale` 是语言服务给的那一个，没有语言服务时用共享的默认语言。
 * @param value - wire 上的 `label`。
 * @param fallback - 形状不认时的展示名（通常是源 id）。
 * @param locale - 当前界面语言。
 * @returns 该语言下的展示名。
 */
function sourceLabelOf(value: unknown, fallback: string, locale: LocaleId): string {
  if (typeof value !== 'object' || value === null) return fallback;
  const record = value as Record<string, unknown>;
  const zh = record['zh'];
  const en = record['en'];
  if (typeof zh !== 'string' || typeof en !== 'string' || zh.trim() === '' || en.trim() === '') return fallback;
  return resolveText({ zh, en }, locale);
}

/**
 * 这条 Executor Session 有没有「迁移后的整页」。
 *
 * JSONL 会话走页面栈里的新五 tab surface；这里的 displayView 只服务旧记录。
 * `ExecutorSessionWorkspace`（它的结果、决策流与文件区都长在旧组件里）。只有前
 * 者压进页面栈，回测留在底页，避免把「回测结果」塞进一个还在轮询交易接口的壳。
 * @param executorSession - 候选执行会话。
 * @returns 是否作为整页打开。
 */
function opensAsPage(executorSession: ExecutorSession): boolean {
  return executorSession.execution.kind === 'paper' || executorSession.execution.kind === 'live';
}

/** 读回上次停的页面;非法/形状不对一律当没有。 */
function restoreView(sessionId: string | undefined): TradingWorkspaceView | undefined {
  if (sessionId === undefined) return undefined;
  try {
    const key = `${VIEW_KEY_PREFIX}${sessionId}`;
    // localStorage 跨客户端重启存活;sessionStorage 只用于迁移上一版留下的路径。
    let raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    if (raw === null && typeof sessionStorage !== 'undefined') {
      raw = sessionStorage.getItem(key);
      if (raw !== null && typeof localStorage !== 'undefined') {
        localStorage.setItem(key, raw);
        sessionStorage.removeItem(key);
      }
    }
    if (raw === null) return undefined;
    const value = JSON.parse(raw) as Partial<TradingWorkspaceView>;
    if (value.kind === 'list') return { kind: 'list' };
    if (value.kind === 'strategy' && typeof value.strategyId === 'string') return { kind: 'strategy', strategyId: value.strategyId };
    if (value.kind === 'session' && typeof value.strategyId === 'string' && typeof value.executorSessionId === 'string') {
      return { kind: 'session', strategyId: value.strategyId, executorSessionId: value.executorSessionId };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** 记住本页停在哪个策略/Executor Session;按 agent session 隔离。 */
function persistView(sessionId: string | undefined, view: TradingWorkspaceView): void {
  if (sessionId === undefined) return;
  try {
    const key = `${VIEW_KEY_PREFIX}${sessionId}`;
    const store = typeof localStorage === 'undefined' ? sessionStorage : localStorage;
    store.setItem(key, JSON.stringify(view));
  } catch {
    // 配额满/隐私模式:记不住路径不该影响页面。
  }
}

/** 页面入参。 */
export interface TradingWorkspacePageProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  /** 页面语言标签;它只影响日期这类格式化,不改变文案(t 已定语言)。 */
  readonly locale?: string;
  /**
   * 设置客户端;缺省取壳上的那个。
   *
   * 显式入参是**测试注入**与「交易页单独挂载」的接缝:设置对话框和向导第 3 步的
   * 「添加账户/数据源」都要它,而壳在单元测试里没有。
   */
  readonly settingsApi?: SettingsApi;
  /**
   * 行情湖客户端;测试注入下载页的假 API。
   *
   * 壳阶段下载页不读数据,所以缺省时不创建真实客户端;面板接入后由这里接上
   * 壳的客户端或测试替身。
   */
  readonly downloadsApi?: DownloadsApi;
  /**
   * 宿主页面栈；有它时 Executor Session 压栈成整页，没有时退回本页的局部视图。
   *
   * 显式入参而不是读 `currentInvestService()`：单测里的工作区常常单独挂载，
   * 模块单例可能是上一个用例留下的。接线在 `client/index.ts` 的导航注册处。
   */
  readonly pages?: InvestPagesApi;
  /** 本页画在哪个席位；页面栈只在右侧栏 tab 渲染，`main` 席位保持局部视图。 */
  readonly seat?: PageSeat;
  /**
   * 在系统文件管理器里打开一个宿主目录。
   *
   * 缺省表示宿主没有这个能力（网页端/旧宿主）：数据页仍画路径与复制，但不画
   * 「打开目录」，而不是画一个按下去必然失败的按钮。
   */
  readonly revealPath?: (path: string) => Promise<boolean>;
}

/**
 * 这条 `display` 通知是否该让本页重读。
 *
 * 名单按**这一页实际画了什么**来定,而不是按「动作改没改状态」:
 * - `session.` / `trade.` / `protective.` / `trigger.` —— Executor Session 详情里的事实
 * - `strategy.` —— 左侧策略列表与目录
 * - `account.` —— 账户段
 * - `approval.` —— 面包屑上的待处理徽标
 *
 * 刻意**不含** `chart.`(图表页自己订阅同一个事件)、`allocation.`(本页不画)、
 * `signal.`(本页不画)。多认一个前缀的代价是每次动作白读一遍本页状态。
 * @param action - 动作名,例如 `session.start`。
 * @returns 是否属于本页关心的一类。
 */
export function refreshesTradingPage(action: string): boolean {
  return [
    'session.', 'trade.', 'protective.', 'trigger.', 'strategy.', 'account.', 'approval.',
  ].some((prefix) => action.startsWith(prefix));
}

/**
 * 交易工作区。
 * @param props - 见 {@link TradingWorkspacePageProps}。
 * @returns 工作区页面。
 */
export function TradingWorkspacePage({ t, api, locale, settingsApi: injectedSettings, downloadsApi, pages, seat: pageSeat, revealPath }: TradingWorkspacePageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const seat: PageSeat = pageSeat ?? 'tab';
  /** `/sources` 的双语字段按界面语言选；语言变了要重读那一次投影。 */
  const sourceLocale = t.locale ?? DEFAULT_LOCALE;
  /*
   * 会话 id 可能晚于 tab 正文到达。第一次 load 若不带会话头,Host 会回退到默认
   * 工作区,读出一份空策略列表;之后 id 到了,页面却不知道该重读。订阅它,并把
   * 它放进 load 的依赖里。
   */
  const sessionId = useSyncExternalStore(subscribeSessionId, getSessionId, getSessionId);
  const workspace = useSyncExternalStore(subscribeWorkspace, getRequestWorkspace, getRequestWorkspace);
  /* 设置面:图表页与这里共用同一个壳客户端;没有它就不画「去设置添加」按钮。 */
  const settingsApi = injectedSettings ?? getShell()?.settings;
  /* 行情湖客户端：生产路径自己造；测试/单独挂载可注入。 */
  const simulatorApi = useMemo(
    () => downloadsApi ?? createDownloadsApi((input, init) => globalThis.fetch(input, init)),
    [downloadsApi],
  );
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [summaries, setSummaries] = useState<Readonly<Record<string, ExecutorSessionSummary>>>({});
  const [jsonlSessions, setJsonlSessions] = useState<readonly import('dsh-invest-executor-api').ExecutorSessionSummaryView[]>([]);
  /* JSONL 列表读没读过：读到之前，保存的 session 路径不能因为「legacy state 里没有」就被否掉。 */
  const [jsonlLoaded, setJsonlLoaded] = useState(false);
  /** 卸载后不再 setState（轮询与页内加载共用一个回调）。 */
  const jsonlAlive = useRef(true);
  const [view, setView] = useState<TradingWorkspaceView>(() => restoreView(sessionId) ?? { kind: 'list' });
  /**
   * 读一次 session.v1.jsonl 的会话列表。
   *
   * 单独抽出来的理由：新建会话只写 JSONL，启动器关闭后必须先把这份投影读回来
   * 再打开整页；否则随后的一次 legacy `load()` 会把「state 里没有这条会话」当成
   * 事实，把刚打开的页退回列表。
   */
  const loadJsonlSessions = useCallback(async (): Promise<void> => {
    try {
      const rows = await listExecutorSessions();
      if (!jsonlAlive.current) return;
      setJsonlSessions((previous) => (jsonlKeyOf(previous) === jsonlKeyOf(rows) ? previous : rows));
    } catch {
      if (!jsonlAlive.current) return;
      setJsonlSessions((previous) => (previous.length === 0 ? previous : []));
    } finally {
      if (jsonlAlive.current) setJsonlLoaded(true);
    }
  }, []);
  useEffect(() => {
    jsonlAlive.current = true;
    void loadJsonlSessions();
    // 面板不可见时不轮询;可见性由宿主 tab 切换驱动,下一次可见后的 5s 会补上。
    const timer = setInterval(() => { if (shouldPollNow()) void loadJsonlSessions(); }, 5_000);
    return () => { jsonlAlive.current = false; clearInterval(timer); };
  }, [loadJsonlSessions]);
  const skipPersist = useRef(false);
  /*
   * 页面栈相关的最新值。`baseView` 是整页退栈后要回到的那一层（列表 / 策略详情）；
   * `openPage` 是我们压进去的 entry id，用来判断「页面是被用户退掉的」还是被我们
   * 换掉的。都放在 ref 里：页面导航发生在整页里，闭包必须读当下挂载的实例。
   */
  const baseView = useRef<TradingWorkspaceView>({ kind: 'list' });
  const openPage = useRef<string | undefined>(undefined);
  const stateRef = useRef<TradingState | undefined>(undefined);
  const pagesRef = useRef<InvestPagesApi | undefined>(pages);
  stateRef.current = state;
  pagesRef.current = pages;
  const [legacy, setLegacy] = useState(false);
  /*
   * 模拟交易是**同一 tab 正文里的局部视图**,不是 shell 路由:投资策略页是固定 page,
   * 切路由就没有「回到策略」的入口。manager 与单执行器台账共用这一层开关。
   */
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [simulatorRow, setSimulatorRow] = useState<InstallationView | undefined>(undefined);
  const [availableInstallations, setAvailableInstallations] = useState<readonly InstallationView[] | undefined>(undefined);
  /** 插件声明的全部本地模拟执行器；管理页用它补「从未下载过」的空行。 */
  /*
   * 模拟交易管理页的执行器清单：游标分页 + 空闲预取。它可能有 200+ 行，且每行都带
   * 湖覆盖；一次拉全量会把首帧和滚动都变重。策略页本身不读它（enabled 只在管理页打开）。
   */
  const executorPageFetcher = useCallback(async (request: ExecutorPageOptions): Promise<ExecutorPageInfo> => {
    if (client === undefined) return { executors: [], hasNext: false };
    if (typeof client.listExecutorsPage === 'function') return client.listExecutorsPage(request);
    // 旧 host 没有分页字段：退回全量，hasNext=false，页面自然只画一页。
    return { executors: await client.listExecutors(), hasNext: false };
  }, [client]);
  const executorPager = useExecutorPager(executorPageFetcher, { enabled: simulatorOpen, pageSize: 40 });
  const [wizard, setWizard] = useState(false);
  /*
   * 免责提示是创建流程的**门**:同一会话只问一次(输入 35)。已确认就直接进向导,
   * 没确认就先弹提示 —— 取消等于结束整个流程,不打开向导、不留草稿。
   */
  const [disclaimer, setDisclaimer] = useState(false);
  /*
   * 向导的第 3 步要能独立选数据源:来源是**设置里启用的数据源**,不是账户的副产物。
   * 没有设置客户端(测试注入 / 旧宿主)时退回「账户声明的源」,至少不是空的。
   */
  const [configuredSources, setConfiguredSources] = useState<readonly string[]>([]);
  /** `/sources` 里的插件源(公开行情);微内核之后它们不在 `InvestSettings` 里。 */
  const [pluginSources, setPluginSources] = useState<ReadonlyArray<{ id: string; label: string }>>([]);
  /** 数据源 id → 设置里的名字;缺失时界面退回 id(旧账户没有 label)。 */
  const [configuredSourceLabels, setConfiguredSourceLabels] = useState<Readonly<Record<string, string>>>({});
  /** 设置对话框停在哪一页;undefined = 关着。 */
  const [settingsTab, setSettingsTab] = useState<SettingsDialogTab | undefined>(undefined);
  /** 每次 +1 重读设置(在设置里加/删数据源之后)。 */
  const [settingsReload, setSettingsReload] = useState(0);
  const [backtest, setBacktest] = useState<string | undefined>(undefined);

  /* 打开运行弹窗时读一次已安装执行器；undefined = 还在读，弹窗不做过滤。 */
  useEffect(() => {
    if (backtest === undefined) {
      setAvailableInstallations(undefined);
      return undefined;
    }
    let cancelled = false;
    void simulatorApi.listInstallations().then((list) => {
      if (!cancelled) setAvailableInstallations(list.installations.filter((item) => item.state === 'installed'));
    }).catch(() => {
      if (!cancelled) setAvailableInstallations([]);
    });
    return () => { cancelled = true; };
  }, [backtest, simulatorApi]);
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [documentNonce, setDocumentNonce] = useState(0);
  const [error, setError] = useState<string | undefined>(undefined);
  /*
   * 下载入口的引用:从下载页返回后把焦点还给它。Header 在下载页里也一直挂着,
   * 所以这里是同步 focus,不需要等卸载后的下一帧。
   */
  const downloadsButton = useRef<HTMLButtonElement | null>(null);
  /** 从下载页返回时，等 Header 重新挂载后再还焦点。 */
  const restoreDownloadsFocus = useRef(false);
  /*
   * 待审批与审计是**工作区级**的:它们不属于某个 Executor Session,所以入口是 Header 面包屑
   * 末尾的 inbox(带待处理计数),内容在对话框里。这里只持开关与计数。
   */
  const [activityOpen, setActivityOpen] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  /* 对话框里处理完审批后,Executor Session 页的事实要跟着重读 —— 这个计数就是信号。 */
  const [refreshNonce, setRefreshNonce] = useState(0);
  /*
   * 是否已经有过一次「可信」的加载。重启之后 host 的策略投影可能还没把 Executor Session
   * 装进 strategies，此时用 `resolveView` 判「这个 Executor Session 不存在」会把它降级成
   * 列表 —— 而紧接着的 persist 会把列表写回 localStorage，用户记住的路径就
   * 被永久抹掉了。首次加载不据此降级，之后的加载才按事实纠正。
   */
  const resolvedOnce = useRef(false);

  /*
   * 会话 id 晚到时恢复该会话的路径;换会话则退回列表,不能把上一个会话的
   * Executor Session 详情带过来。恢复这一帧的 setView 不应再写回存储。
   */
  useEffect(() => {
    const saved = restoreView(sessionId);
    const next = saved ?? { kind: 'list' as const };
    /*
     * 整页退栈要回到哪一层：恢复的是 Executor Session 时退回它所属的策略详情
     * （那是这次打开的来处里最具体的一层）；否则就是恢复出来的底页本身。
     */
    baseView.current = next.kind === 'session' ? { kind: 'strategy', strategyId: next.strategyId } : next;
    skipPersist.current = true;
    setView(next);
  }, [sessionId]);

  // 底页变化时记下来给整页的返回用；session 视图不覆盖它（否则退栈会回到自己）。
  useEffect(() => {
    if (view.kind !== 'session') baseView.current = view;
  }, [view]);

  // 每次导航后记住路径;恢复的那一帧跳过。
  useEffect(() => {
    if (skipPersist.current) {
      skipPersist.current = false;
      return;
    }
    persistView(sessionId, view);
  }, [sessionId, view]);

  /** 「新建策略」:先过会话级免责门,再打开向导。 */
  const openWizard = useCallback((): void => {
    if (disclaimerAcknowledged()) setWizard(true);
    else setDisclaimer(true);
  }, []);

  const loadSeq = useRef(0);
  const inFlight = useRef<{ key: string; promise: Promise<TradingState | undefined> } | null>(null);
  const emptyRetries = useRef(0);
  /* 空投影重试的总预算起点；2s 到了就停，不能把 18s 退避白烧在一次打开上。 */
  const emptyRetryStarted = useRef(0);
  const emptyRetryTimer = useRef<number | undefined>(undefined);
  /** 空投影重试期间暂时退回列表;拿到真实数据后把原来的详情页恢复回来。 */
  const pendingView = useRef<TradingWorkspaceView | undefined>(undefined);
  const loadKey = `${sessionId ?? ''}|${workspace ?? ''}`;
  const load = useCallback(async (options?: { readonly force?: boolean }): Promise<TradingState | undefined> => {
    // 请求真正带的会话/工作区必须以模块持有者为准(调用时读),不能只看 React state:
    // tab 正文可能还没收到新 props,而模块已经被当前可见的 tab 设成正确值。
    const requestKey = `${getSessionId() ?? ''}|${getRequestWorkspace() ?? ''}`;
    /*
     * 合并在途请求是对的:两处同时要同一份状态时只该打一枪。
     *
     * 但**推送通知不能合并**。agent 刚 `session.start`，若此刻正好有一轮 10 秒轮询在飞，
     * 直接复用它的 promise 拿到的是**动作之前**的状态 —— 界面于是原地不动，看上去
     * 和「通知没送到」一模一样（2026-11-01 实测：日志证明处理器跑了，页面却没变）。
     * 所以通知走 `force`：新开一轮，靠 `loadSeq` 让那一轮旧的自然作废。
     */
    if (options?.force !== true && inFlight.current?.key === requestKey) return inFlight.current.promise;
    const seq = ++loadSeq.current;
    const run = async (): Promise<TradingState | undefined> => {
      if (client === undefined) {
        if (seq === loadSeq.current) setError(t('trading.unavailable'));
        return undefined;
      }
      try {
        /*
         * 审批计数与状态同一轮读:徽标是「现在有几条要我处理」,不能等下一次
         * 手动刷新。审批读失败只让徽标停在上一轮,不该把整页压成错误。
         */
        const readApprovals = client.listApprovals;
        const [next, approvals] = await Promise.all([
          client.readState(),
          readApprovals === undefined
            ? Promise.resolve([] as readonly PendingApproval[])
            : readApprovals.call(client).catch(() => [] as readonly PendingApproval[]),
        ]);
        // 会话/工作区在请求途中变了:旧响应不能盖掉新会话的状态,立刻补一轮。
        if (seq !== loadSeq.current) return undefined;
        const currentKey = `${getSessionId() ?? ''}|${getRequestWorkspace() ?? ''}`;
        if (requestKey !== currentKey) {
          window.setTimeout(() => { void load(); }, 0);
          return undefined;
        }
        /*
         * 空列表先不落成「没有策略」:切 session/工作区的那一帧,host 可能还没把
         * 新会话的列表投影出来。自动退避重试几次,效果等同于用户立刻点刷新。
         */
        if (next.strategies.items.length === 0 && emptyRetries.current < 20) {
          const started = emptyRetryStarted.current === 0 ? Date.now() : emptyRetryStarted.current;
          emptyRetryStarted.current = started;
          if (Date.now() - started < 2_000) {
            emptyRetries.current += 1;
            /*
             * 先落一个可交互的空列表(工具条/「更多」/刷新都在),同时保存原来的
             * 详情页。重试拿到非空数据后恢复详情,不让路径在空投影里丢掉。
             */
            setView((current) => {
              if (current.kind !== 'list') pendingView.current = current;
              return { kind: 'list' };
            });
            setState(next);
            setPendingApprovals(approvals.filter((entry) => entry.status === 'pending').length);
            setError(undefined);
            if (emptyRetryTimer.current !== undefined) window.clearTimeout(emptyRetryTimer.current);
            const delay = Math.min(150 * 2 ** (emptyRetries.current - 1), 1_000);
            emptyRetryTimer.current = window.setTimeout(() => {
              emptyRetryTimer.current = undefined;
              if (!shouldPollNow()) return;
              void load();
            }, delay);
            return next;
          }
        }
        emptyRetries.current = 0;
        emptyRetryStarted.current = 0;
        const saved = pendingView.current;
        pendingView.current = undefined;
        setState(next);
        if (resolvedOnce.current) {
          setView((current) => resolveView(next, saved ?? current, jsonlSessionIdsRef.current));
        } else {
          resolvedOnce.current = true;
          // 首次：只把「因空投影而暂存的路径」放回来，不因为没找到 Executor Session 就降级。
          if (saved !== undefined) setView(saved);
        }
        setPendingApprovals(approvals.filter((entry) => entry.status === 'pending').length);
        setError(undefined);
        const readSummaries = client.readExecutorSessionSummaries;
        if (readSummaries === undefined) {
          setSummaries({});
          return next;
        }
        const known = new Set(next.strategies.items.map((strategy) => strategy.id));
        // 孤儿 Executor Session 不进列表,也就不该进这次请求。
        const ids = next.executorSessions.filter((executorSession) => known.has(executorSession.strategyId)).map((executorSession) => executorSession.id);
        if (ids.length === 0) {
          setSummaries({});
          return next;
        }
        try {
          const value = await readSummaries.call(client, ids);
          if (seq === loadSeq.current) setSummaries(value);
        } catch (caught) {
          // 读不到指标就明说,并把上一批数字收起来:旧数字配新状态比空白更误导。
          if (seq === loadSeq.current) {
            setSummaries({});
            setError(caught instanceof Error ? caught.message : String(caught));
          }
        }
        return next;
      } catch (caught) {
        if (seq === loadSeq.current) setError(caught instanceof Error ? caught.message : String(caught));
        return undefined;
      }
    };
    const promise = run();
    inFlight.current = { key: requestKey, promise };
    try {
      return await promise;
    } finally {
      if (inFlight.current?.promise === promise) inFlight.current = null;
    }
  }, [client, loadKey, t]);

  /*
   * agent 通过 `invest_action` 改了 Executor Session 的状态(启动/暂停/总闸/恢复/下单)时,
   * host 会向本会话的页面推一条 `display` 通知。不接住它,用户眼前这一页就会
   * 一直停在「interrupted」:agent 已经 session.start 成功,屏幕上却还是旧的,
   * 要等下一次 10 秒轮询,而页面在后台时那一轮还会被跳过。
   *
   * 只认交易类的动作前缀:图表类动作由图表页自己订阅同一个事件,不该让这里
   * 多一次无意义的重读。
   */
  useEffect(() => {
    const shell = getShell();
    if (shell === undefined) return undefined;
    reportToHost('trading.subscribed', {});
    return shell.onDisplayApplied((action) => {
      reportToHost('trading.display', { action, refresh: refreshesTradingPage(action) });
      if (!refreshesTradingPage(action)) return;
      /*
       * 整页在栈顶时底页被盖住，状态由整页自己订阅；这里再读一遍只是浪费一次
       * 请求。退栈时 subscribe 会补一次 force 重读，不会留下过期列表。
       */
      if (openPage.current !== undefined) return;
      setRefreshNonce((value) => value + 1);
      // 必须 force：复用一轮在途轮询就会把「动作之前」的状态画回来。
      void load({ force: true });
    });
  }, [load]);

  /*
   * 切换 agent session/工作区时先把上一份状态收起:否则新会话的首屏会短暂
   * 显示上一个会话的策略列表(看起来像「空/错数据」),等新请求回来才换。
   */
  useEffect(() => {
    emptyRetries.current = 0;
    emptyRetryStarted.current = 0;
    pendingView.current = undefined;
    if (emptyRetryTimer.current !== undefined) {
      window.clearTimeout(emptyRetryTimer.current);
      emptyRetryTimer.current = undefined;
    }
    setState(undefined);
    setSummaries({});
    setError(undefined);
  }, [loadKey]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => () => {
    if (emptyRetryTimer.current !== undefined) window.clearTimeout(emptyRetryTimer.current);
  }, []);

  /*
   * 模块里的会话/工作区可能被另一个 tab 正文改写,而 React 的 session/workspace
   * 订阅晚一帧才到。每 250ms 对一次身份:变了就立刻 load,不靠 10 秒轮询兜底。
   */
  useEffect(() => {
    let seen = `${getSessionId() ?? ''}|${getRequestWorkspace() ?? ''}`;
    const timer = window.setInterval(() => {
      if (!shouldPollNow()) return;
      const key = `${getSessionId() ?? ''}|${getRequestWorkspace() ?? ''}`;
      if (key === seen) return;
      seen = key;
      emptyRetries.current = 0;
      emptyRetryStarted.current = 0;
      setState(undefined);
      setSummaries({});
      setError(undefined);
      void load();
    }, 250);
    return () => { window.clearInterval(timer); };
  }, [load]);

  /*
   * tab 从后台切回/窗口重新聚焦时立刻重读,不等下一次 10 秒轮询;同一身份
   * 的并发 load 由 inFlight 合并,不会重复打两枪。
   */
  useEffect(() => {
    const wake = (): void => {
      if (!shouldPollNow() || openPage.current !== undefined) return;
      void load();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
  }, [load]);

  /*
   * 投资策略页每 10 秒自己重读一次。状态与审批计数是外部世界的事实(agent 可能在
   * 另一个会话里启动/停止 Executor Session),没有轮询时列表会一直停在打开那一刻。
   *
   * 只在这一页做:Executor Session 页自己还有 5 秒一轮的账户事实刷新,两边叠在一起也只是
   * 一次读状态 + 一次读账户快照。页面在后台时跳过,不为一个看不见的 tab 拉请求。
   */
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!shouldPollNow() || openPage.current !== undefined) return;
      void load();
    }, 10_000);
    return () => { window.clearInterval(timer); };
  }, [load]);

  /** 把一份设置投影成向导第 3 步的数据源列表与名字。 */
  const applySettings = useCallback((value: InvestSettings): void => {
    // 交易所 Key 派生的源也是可绑定的 venue —— 它们只在这里(settings.exchangeSources),
    // 不在插件注册表里。
    const providers = [
      ...value.builtins.filter((provider) => provider.enabled),
      ...value.custom.filter((provider) => provider.enabled),
      ...value.exchangeSources.filter((source) => source.enabled),
    ];
    setConfiguredSources([...new Set(providers.map((provider) => provider.id))]);
    setConfiguredSourceLabels(Object.fromEntries(providers.map((provider) => [provider.id, provider.label.trim() === '' ? provider.id : provider.label])));
  }, []);

  useEffect(() => {
    if (settingsApi === undefined) return undefined;
    let cancelled = false;
    void settingsApi.read().then((value) => {
      if (!cancelled) applySettings(value);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [applySettings, settingsApi, settingsReload]);

  /*
   * 插件源(binance / tencent / ccxt 的公开行情)不在 `InvestSettings` 里 —— 微内核之后
   * 设置只存用户可编辑的 builtins/custom 与交易所派生源。向导第 3 步要能把插件源也
   * 列出来,所以额外读一次 `/sources`;读不到就只显示设置里的源,不阻塞建策略。
   */
  useEffect(() => {
    let cancelled = false;
    void fetch('/dsh-invest/sources', { headers: withSessionHeader() })
      .then((response) => response.ok ? response.json() : undefined)
      .then((body: unknown) => {
        if (cancelled) return;
        const list = typeof body === 'object' && body !== null && Array.isArray((body as { sources?: unknown }).sources)
          ? (body as { sources: Array<Record<string, unknown>> }).sources
          : [];
        // 只收**能取数**的插件源:metadata-only 的目录条目没有 venue,绑给策略也取不到行情。
        setPluginSources(list.flatMap((entry) => {
          const id = entry['id'];
          if (typeof id !== 'string' || id === '') return [];
          if (typeof entry['venue'] !== 'object' || entry['venue'] === null) return [];
          return [{ id, label: sourceLabelOf(entry['label'], id, sourceLocale) }];
        }));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [settingsReload, sourceLocale]);

  /** 第 3 步的「添加数据源 / 添加交易账户」:打开同一份设置对话框。 */
  const openSettings = useCallback((tab: SettingsDialogTab): void => { setSettingsTab(tab); }, []);

  /**
   * 关闭设置后重读两侧状态:账户来自工作区账本,数据源来自 settings.json。
   * 不重读就会拿着打开对话框之前的那份列表 —— 用户刚加的账户看不见。
   */
  const closeSettings = useCallback((): void => {
    setSettingsTab(undefined);
    void load();
    setSettingsReload((count) => count + 1);
  }, [load]);

  /*
   * 它同时是下面 `strategiesWithJsonl` 的 memo 依赖:不 memo 的话每次渲染都得到
   * 新数组,memo 永远不命中,而 `listStrategies` 自己要对每个 strategy 做两次 filter。
   */
  const strategies = useMemo(() => (state === undefined ? [] : listStrategies(state)), [state]);
  /*
   * 新执行会话只活在 session.v1.jsonl 里，旧 state 里没有它。列表必须把这份投影
   * 合并进来，否则「刚建的会话」在列表里永远是 0，用户只能靠刷新碰运气。
   */
  const strategiesWithJsonl = useMemo(() => strategies.map((strategy) => {
    const rows = jsonlSessions.filter((row) => row.strategyId === strategy.id);
    if (rows.length === 0) return strategy;
    return {
      ...strategy,
      executorSessions: [
        ...strategy.executorSessions,
        ...rows.map((row) => ({
          id: row.executorSessionId,
          slug: row.executorSessionId,
          name: row.title ?? row.executorSessionId,
          strategyId: strategy.id,
          execution: { kind: 'paper' as const, accounts: [] },
          sessionId: '',
          status: (row.status === 'failed' ? 'interrupted' : row.status ?? 'created'),
          startedAt: row.createdAt,
          riskRuleId: '',
          createdAt: row.createdAt,
        })),
      ],
    };
  }), [strategies, jsonlSessions]);
  const jsonlSessionIds = useMemo(() => new Set(jsonlSessions.map((row) => row.executorSessionId)), [jsonlSessions]);
  /*
   * 主 load 的 effect 只跑一次，但 `resolveView` 必须知道 JSONL 里有哪些会话，
   * 否则 JSONL-only 的会话会在下一次轮询时被当成「不存在」退回列表。
   */
  const jsonlSessionIdsRef = useRef(jsonlSessionIds);
  jsonlSessionIdsRef.current = jsonlSessionIds;
  // 可绑定源 = 设置里的 builtins/custom/exchangeSources + 插件 venue；账户不再携带数据源（18 §2.5）。
  const sources = [...new Set([
    ...configuredSources,
    ...pluginSources.map((one) => one.id),
  ])];
  const sourceLabels: Readonly<Record<string, string>> = {
    ...Object.fromEntries(pluginSources.map((one) => [one.id, one.label])),
    ...configuredSourceLabels,
  };
  /*
   * Executor Session 的落点：
   * - 有页面栈且是 paper/live ⇒ 压栈成整页，底页回到进入前那一层；
   * - 没有页面栈（旧宿主/测试）或回测 ⇒ 保持本页的局部视图。
   *
   * 状态还没到时按「可能压栈」处理并先压上去：整页自己读数，底页只是背景；
   * 等状态确认是回测再退掉它。反过来等状态会先闪一帧策略详情，甚至在读失败时
   * 永远不打开。
   */
  const sessionFound = state === undefined || view.kind !== 'session'
    ? undefined
    : findExecutorSession(state, view.executorSessionId);
  /** 保存的会话是否只活在 JSONL 列表里；它的状态/标题以那份投影为准。 */
  const jsonlRow = view.kind === 'session'
    ? jsonlSessions.find((row) => row.executorSessionId === view.executorSessionId)
    : undefined;
  const targetIsJsonl = jsonlRow !== undefined;
  const pageSession = view.kind === 'session'
    && pages !== undefined
    /*
     * 页面栈只画在右侧栏 tab 里（D-18 的席位约定）。左栏面板即便拿到同一个
     * `pages` 也不能压栈：压进去没人渲染，表现就是「点了没反应」。那边保持
     * 局部视图。
     */
    && seat === 'tab'
    /*
     * JSONL 会话不在 `state.executorSessions` 里；列表还没读到时也不能先判「不存在」，
     * 否则保存的路径会在第一帧把整页退掉（表现：自动打开失败 / 一开一关）。
     */
    && (state === undefined
      || targetIsJsonl
      || !jsonlLoaded
      || (sessionFound !== undefined && opensAsPage(sessionFound.executorSession)));
  /** 底页的策略在整页打开期间被删掉时，不要拿一个不存在的 id 去画详情。 */
  const baseStale = pageSession
    && baseView.current.kind === 'strategy'
    && state !== undefined
    && findStrategy(state, baseView.current.strategyId) === undefined;
  const displayView: TradingWorkspaceView = pageSession
    ? (baseView.current.kind === 'session' || baseStale ? { kind: 'list' } : baseView.current)
    : view;
  const strategy = state === undefined || displayView.kind === 'list' ? undefined : findStrategy(state, displayView.strategyId);
  /* 详情页只在策略真的存在时画；state 未到 / 策略已删时退回列表，不能拿 strategy! 硬渲染。 */
  const detailStrategy = displayView.kind === 'strategy' ? strategy : undefined;
  const found = state === undefined || displayView.kind !== 'session' ? undefined : findExecutorSession(state, displayView.executorSessionId);
  /** 压栈目标；也是 Open effect 的依赖键（对象每次重建，字符串稳定）。 */
  const sessionTarget = view.kind === 'session' ? `${view.strategyId}\u0000${view.executorSessionId}` : '';
  const statePhase = state === undefined ? 'loading' : 'ready';

  /*
   * 压栈 / 复用已有的整页。
   *
   * `state` 从 loading 到 ready 会让这个 effect 再跑一次：同一目标只记住 entry id，
   * 不重复 open。回测或目标消失时退掉我们压的那一页；用户手动退栈由下面的
   * subscribe 负责。
   */
  useEffect(() => {
    const stackPages = pagesRef.current;
    if (stackPages === undefined || seat !== 'tab' || view.kind !== 'session') return;
    const target = view;
    const currentState = stateRef.current;
    const targetSession = currentState === undefined ? undefined : findExecutorSession(currentState, target.executorSessionId);
    const targetIsJsonl = jsonlSessionIds.has(target.executorSessionId);
    const existing = stackPages.stack().find((entry) => entry.kind === EXECUTOR_SESSION_PAGE);
    const closeOpened = (): void => {
      const opened = openPage.current;
      openPage.current = undefined;
      if (opened !== undefined && stackPages.top()?.id === opened) stackPages.back();
    };
    // 已确认不是整页的会话（回测）：把 loading 时压上去的那一页退掉。
    if (targetSession !== undefined && !opensAsPage(targetSession.executorSession)) {
      closeOpened();
      return;
    }
    // 状态已经到了却找不到这条会话：页面没有可显示的主体，等 resolveView 把视图
    // 退回列表；不要留一个空整页挡在底页上。
    if (currentState !== undefined && targetSession === undefined && !targetIsJsonl && jsonlLoaded) {
      closeOpened();
      return;
    }
    if (existing !== undefined) {
      const params = existing.params as Partial<ExecutorSessionPageParams> | undefined;
      if (params?.executorSessionId === target.executorSessionId) {
        openPage.current = existing.id;
        return;
      }
      // 换了一条：先退旧页，下面再压新的；否则 back 会回到上一条而不是底页。
      openPage.current = undefined;
      if (stackPages.top()?.id === existing.id) stackPages.back();
    }
    const executorSession = targetSession?.executorSession;
    const name = executorSession?.name
      ?? (targetIsJsonl ? jsonlRow?.title : undefined);
    const params: ExecutorSessionPageParams = {
      executorSessionId: target.executorSessionId,
      ...(name === undefined ? {} : { name }),
      ...(client === undefined ? {} : { api: client }),
    };
    openPage.current = stackPages.open({
      kind: EXECUTOR_SESSION_PAGE,
      params,
      title: executorSessionPageTitle(params),
    });
  }, [pages, sessionTarget, statePhase, client, seat, jsonlLoaded, jsonlSessionIds, jsonlRow]);

  /*
   * 用户退了整页（返回键 / Esc）：底页回到进入前那一层，并补一次重读 ——
   * 整页在栈顶时底页的轮询是停的。
   */
  useEffect(() => {
    if (pages === undefined) return undefined;
    return pages.subscribe(() => {
      const opened = openPage.current;
      if (opened === undefined) return;
      if (pages.stack().some((entry) => entry.id === opened)) return;
      openPage.current = undefined;
      const back = baseView.current.kind === 'session' ? { kind: 'list' as const } : baseView.current;
      setView(back);
      void load({ force: true });
    });
  }, [pages, load]);

  /*
   * 视图已不是 Executor Session（数据刷新把失效的路径退回列表、或回测走了局部
   * 视图）：把我们压的那一页一起收掉。程序化退栈先清 `openPage`，避免上面的
   * subscribe 把这一帧的 setView 覆盖回底页。
   */
  useEffect(() => {
    if (view.kind === 'session') return;
    const stackPages = pagesRef.current;
    const opened = openPage.current;
    if (opened === undefined) return;
    openPage.current = undefined;
    if (stackPages !== undefined && stackPages.top()?.id === opened) stackPages.back();
  }, [view.kind]);

  useEffect(() => {
    if (simulatorOpen || !restoreDownloadsFocus.current) return;
    restoreDownloadsFocus.current = false;
    downloadsButton.current?.focus();
  }, [simulatorOpen]);

  /*
   * Header 的动作集中解释一次:策略列表/详情/Executor Session/下载页共用同一个 Header,动作语义
   * 只有一份。从下载页点「新建策略」这类动作先退回策略页 —— 否则按钮只改一个看不见
   * 的状态;反过来从任何一页点下载,都先让下载页在。
   */
  const onHeaderAction = (action: TradingHeaderAction): void => {
    if (action === 'downloads') {
      setSimulatorRow(undefined);
      setSimulatorOpen(true);
      return;
    }
    setSimulatorOpen(false);
    setSimulatorRow(undefined);
    if (action === 'session-strategy') setBacktest(strategy?.id);
    if (action === 'edit-strategy') setEditing(strategy?.id);
    if (action === 'new-strategy') openWizard();
    if (action === 'activity') setActivityOpen(true);
  };

  /*
   * 从底页打开一条 Executor Session：记下进入前那一层（退栈要回到它），再把
   * 视图切到 session。有页面栈时由上面的 effect 压栈；没有时退回局部视图。
   */
  const openExecutorSession = (strategyId: string, executorSessionId: string): void => {
    if (displayView.kind !== 'session') baseView.current = displayView;
    setView({ kind: 'session', strategyId, executorSessionId });
  };
  /*
   * JSONL 会话不在旧 state 里：只切换视图，由上面的压栈 effect 决定整页还是局部
   * （它认识 seat、名字来源与 JSONL 列表）。这里直接压栈会绕过那三条判据，
   * 表现是左栏面板「点了没反应」、标题只剩裸 id、底页也回不到来处。
   */
  const openJsonlExecutorSession = (executorSessionId: string, _title?: string, strategyId?: string): void => {
    const targetStrategy = strategyId
      ?? (view.kind === 'session'
        ? view.strategyId
        : displayView.kind === 'strategy' ? displayView.strategyId : undefined);
    if (targetStrategy === undefined) return;
    if (displayView.kind !== 'session') baseView.current = displayView;
    setView({ kind: 'session', strategyId: targetStrategy, executorSessionId });
  };

  /** 四个视图共用同一个 Header(面包屑 + 工作区动作),只换正文。 */
  const header = (
    <TradingHeader
      t={t}
      view={displayView}
      strategies={strategies}
      {...(strategy === undefined ? {} : { strategy })}
      {...(found === undefined ? {} : { executorSession: found.executorSession })}
      pendingApprovals={pendingApprovals}
      downloadsButtonRef={downloadsButton}
      onNavigate={(next) => {
        setSimulatorOpen(false);
        setSimulatorRow(undefined);
        const resolved = state === undefined ? next : resolveView(state, next);
        if (resolved.kind !== 'session') baseView.current = resolved;
        setView(resolved);
      }}
      onAction={onHeaderAction}
    />
  );

  /*
   * 三个分支共用同一份对话框 jsx(宿主 `Modal` 会 portal 到 body,挂在哪个根下都不影响落点)。
   * 审批一旦处理,重读本页状态(徽标)并让 Executor Session 页重读事实(refreshNonce)。
   */
  const activityDialog = (
    <ActivityDialog
      t={t}
      open={activityOpen}
      onClose={() => { setActivityOpen(false); }}
      onChanged={() => { setRefreshNonce((value) => value + 1); void load(); }}
      {...(client === undefined ? {} : { api: client })}
    />
  );

  if (legacy) {
    return (
      <>
      <div className="dsh-invest-workspace-legacy">
        <div className="dsh-invest-workspace-legacy-bar">
          <button
            type="button"
            className="dsh-invest-workspace-action"
            onClick={() => { setLegacy(false); void load(); }}
          >
            <ArrowLeft size={11} aria-hidden="true" />
            {t('trading.workspace.backToStrategies')}
          </button>
        </div>
        <StrategyManage
          t={t}
          api={client}
          onOpenExecutorSession={(executorSessionId, strategyId) => { void load().then((next) => { if (next !== undefined) { setLegacy(false); openExecutorSession(strategyId, executorSessionId); } }); }}
          {...(client === undefined ? {} : { onNewStrategy: () => { setLegacy(false); openWizard(); } })}
        />
      </div>
      {activityDialog}
      </>
    );
  }

  if (simulatorOpen) {
    return (
      <>
      <div className="dsh-invest-workspace-page dsh-invest-trade-root">
        {/* 管理页/台账有自己的返回与标题；不要再套策略面包屑。 */}
        {simulatorRow === undefined ? (
          <SimulatorPage
            t={t}
            api={simulatorApi}
            executors={executorPager.executors}
            executorsHasNext={executorPager.hasNext}
            executorsLoading={executorPager.loading}
            {...(executorPager.error === undefined ? {} : { executorsError: executorPager.error })}
            onLoadMoreExecutors={executorPager.loadMore}
            {...(settingsApi === undefined ? {} : { settings: settingsApi })}
            onBack={() => {
              restoreDownloadsFocus.current = true;
              setSimulatorOpen(false);
            }}
            onOpenData={(row) => { setSimulatorRow(row); }}
          />
        ) : (
          <SimulatorDataPage
            t={t}
            executors={executorPager.executors}
            api={simulatorApi}
            row={simulatorRow}
            onBack={() => { setSimulatorRow(undefined); }}
            {...(revealPath === undefined ? {} : { revealPath })}
          />
        )}
      </div>
      {activityDialog}
      </>
    );
  }

  /*
   * 局部视图里的 JSONL 会话没有 legacy `found`：它只活在 session.v1.jsonl 里。
   * 没页面栈时（左栏面板 / 旧宿主）也要能画出来，否则点了没反应。
   */
  if (displayView.kind === 'session' && strategy !== undefined && (found !== undefined || jsonlRow !== undefined)) {
    return (
      <>
      <div className="dsh-invest-workspace-page dsh-invest-trade-root">
        {header}
        <ExecutorSessionWorkspace
          t={t}
          api={client}
          executorSessionId={displayView.executorSessionId}
          refreshNonce={refreshNonce}
          {...(locale === undefined ? {} : { locale })}
        />
      </div>
      {activityDialog}
      </>
    );
  }

  return (
    <>
    <div className="dsh-invest-trade-root dsh-invest-workspace-page">
      {header}
      {error === undefined ? null : (
        <div className="dsh-invest-workspace-error">
          <p className="dsh-invest-trade-error" role="alert">{error}</p>
          {/* 读失败自带重试:刷新整页会丢掉当前这一页的选择。 */}
          <button type="button" data-testid="workspace-retry" onClick={() => { void load(); }}>{t('trading.files.retry')}</button>
        </div>
      )}
      {state === undefined ? (error === undefined ? (
        <div
          className="dsh-invest-board-skeleton"
          data-testid="trading-skeleton"
          role="status"
          aria-busy="true"
          aria-label={t('trading.loading')}
        >
          {[0, 1, 2, 3, 4, 5].map((row) => <div key={row} className="dsh-invest-board-skeleton-row" />)}
        </div>
      ) : null) : detailStrategy === undefined ? (
        <StrategyList
          t={t}
          strategies={strategiesWithJsonl}
          summaries={summaries}
          sourceLabels={sourceLabels}
          {...(locale === undefined ? {} : { locale })}
          onOpenStrategy={(strategyId) => { setView({ kind: 'strategy', strategyId }); }}
          onOpenExecutorSession={(strategyId, executorSessionId) => {
            if (jsonlSessionIds.has(executorSessionId)) openJsonlExecutorSession(executorSessionId, undefined, strategyId);
            else openExecutorSession(strategyId, executorSessionId);
          }}
          // 列表页没有「当前策略」:必须用行自己的 id,不能碰 strategy!。
          onRunStrategy={(strategyId) => { setBacktest(strategyId); }}
          onNewStrategy={openWizard}
          onManage={() => { setLegacy(true); }}
          onRefresh={() => { void load(); }}
        />
      ) : (
        <StrategyDetail
          key={`${detailStrategy.id}-${documentNonce}`}
          t={t}
          strategy={detailStrategy}
          summaries={summaries}
          sourceLabels={sourceLabels}
          {...(locale === undefined ? {} : { locale })}
          {...(client === undefined ? {} : { api: client })}
          onOpenExecutorSession={(executorSessionId) => { openExecutorSession(detailStrategy.id, executorSessionId); }}
          onOpenJsonlExecutorSession={(executorSessionId, title) => { openJsonlExecutorSession(executorSessionId, title, detailStrategy.id); }}
          onRunStrategy={() => { setBacktest(detailStrategy.id); }}
          onBack={() => { setView({ kind: 'list' }); }}
          onRefresh={() => { void load(); }}
          onManage={() => { setLegacy(true); }}
        />
      )}
      <StrategyDisclaimer
        t={t}
        open={disclaimer}
        onCancel={() => { setDisclaimer(false); }}
        onConfirm={() => { rememberDisclaimer(); setDisclaimer(false); setWizard(true); }}
      />
      {wizard && client !== undefined ? (
        <StrategyWizard
          t={t}
          api={client}
          sources={sources}
          sourceLabels={sourceLabels}
          templates={strategies}
          {...(settingsApi === undefined ? {} : { onOpenSettings: openSettings })}
          onClose={() => { setWizard(false); }}
          onCreated={() => {
            setWizard(false);
            // 新建的 Strategy 还不在这一帧的 state 里:读完再回列表,列表才是真的。
            void load().then(() => { setView({ kind: 'list' }); });
          }}
        />
      ) : null}
      {/* 设置对话框挂在页面这一层:向导只发「打开哪一页」,不实现设置面。 */}
      {settingsTab === undefined ? null : (
        <SettingsDialog
          t={t}
          initialTab={settingsTab}
          {...(settingsApi === undefined ? {} : { api: settingsApi })}
          {...(client === undefined ? {} : { trading: client })}
          onSaved={applySettings}
          onClose={closeSettings}
        />
      )}
      {editing === undefined || client === undefined ? null : <StrategyEditor t={t} api={client} strategyId={editing} onClose={() => { setEditing(undefined); }} onSaved={() => { setDocumentNonce((value) => value + 1); }} />}
      {backtest === undefined || client === undefined || state === undefined ? null : (() => {
        const chosen = findStrategy(state, backtest);
        return chosen === undefined ? null : (
          <ExecutorSessionLauncher
            t={t}
            api={client}
            strategy={chosen}
            accounts={state.accounts.items}
            sourceLabels={sourceLabels}
            availableExecutors={availableInstallations}
            onOpenSimulator={() => { setBacktest(undefined); setSimulatorRow(undefined); setSimulatorOpen(true); }}
            // 默认停在「实时 / 模拟盘」;回测是用户的显式选择(输入 66)。
            mode="live"
            onClose={() => { setBacktest(undefined); }}
            onStarted={(executorSessionId) => {
              setBacktest(undefined);
              // 新建的 Executor Session 只活在 JSONL 里:先读回投影再打开,别用 legacy state 判存在。
              void loadJsonlSessions().then(() => { openJsonlExecutorSession(executorSessionId, undefined, chosen.id); });
            }}
          />
        );
      })()}
    </div>
    {activityDialog}
    </>
  );
}
