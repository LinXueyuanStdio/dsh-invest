/**
 * Run 状态页:持仓/挂单/决策与手工下单。
 *
 * 只消费 host 已判定的事实;页面不复制风控规则。所有按钮的 disabled 条件都在
 * 这里显式写出,以免「看起来能点、点了报错」——错误仍由 host 兜底。
 *
 * @module dsh-invest/client/components/run-workspace
 */

import { useCallback, useEffect, useId, useState, type FormEvent, type KeyboardEvent, type ReactElement } from 'react';
import type { AccountSummary, PositionView, TradingRun, TriggerSpec, TriggerState } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getShell } from '../shell.ts';
import type { PendingApproval, PlaceOrderInput, RunFile, TradingApi, TradingState } from '../trading-api.ts';
import { messageOf } from '../trading-errors.ts';
import { formatDateTime, formatMoney, formatPct, formatSignedMoney, pnlTone } from '../trading-format.ts';
import { ManualOrderDrawer } from './manual-order-drawer.tsx';
import { RunContext } from './run-context.tsx';

/** 页面入参。 */
export interface RunWorkspaceProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  readonly runId: string;
  /** 手动下单抽屉是否打开;打开状态由页面持有(Header 按钮是唯一开关)。 */
  readonly manualOrderOpen?: boolean;
  /** 抽屉请求关闭;页面负责把焦点还给 Header 按钮。 */
  readonly onManualOrderClose?: () => void;
  /** 日期渲染用的语言标签;缺省时用 ISO。 */
  readonly locale?: string;
}

/** 缺失数据的占位符。 */
const MISSING = '—';

/**
 * `result.json` 的 metrics 是按 key 读的未知对象:只有有限数字才算「有值」。
 *
 * 关键在「读不到」与「0」的区别:手续费这条数据不存在时不能让界面画出 `$0.00`,
 * 那是把「不知道」说成「没有」。
 * @param metrics - `report.metrics`。
 * @param key - 指标名。
 * @returns 有限数字,或 undefined。
 */
function metricNumber(metrics: Record<string, unknown>, key: string): number | undefined {
  const value = metrics[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 敞口是比率,不是涨跌:不带 `+` 号,保留一位小数(设计稿 `14.2%`)。
 *
 * 刻意不用 `formatPct`:它给正数加 `+`,那是 PnL 的语法,用在敞口上会把
 * 「仓位占比」读成「今天赚了」。
 * @param value - 百分数。
 * @returns 例如 `14.2%`;缺失时 `—`。
 */
function percentOf(value: number | undefined): string {
  return value === undefined ? MISSING : `${value.toFixed(1)}%`;
}

/**
 * 数量:不分组、不带货币、最多 8 位小数(币的最小单位可以很小)。
 * @param value - 数量(带符号)。
 * @returns 例如 `0.012`、`-2`。
 */
function quantityOf(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 8, useGrouping: false }) : MISSING;
}

/** Run 页的四个明细页签。 */
type RunTab = 'orders' | 'triggers' | 'history' | 'trades';

/** 右栏记录流的两档。 */
type FeedTab = 'decisions' | 'logs';

/** 页签顺序就是方向键的行走顺序。 */
const RUN_TABS: readonly RunTab[] = ['orders', 'triggers', 'history', 'trades'];
const FEED_TABS: readonly FeedTab[] = ['decisions', 'logs'];

/**
 * 页签的键盘语义:Left/Right 环绕,Home/End 到两端。
 *
 * 只移动选中项与焦点,不改变面板内容之外的 DOM 结构 —— 面板由各自的 selected
 * 条件渲染,所以焦点必须落在页签本身上,不能等重渲染后再找。
 */
function tabKeyTarget<T extends string>(key: string, ids: readonly T[], current: T): number | undefined {
  const index = ids.indexOf(current);
  if (key === 'ArrowRight') return (index + 1) % ids.length;
  if (key === 'ArrowLeft') return (index - 1 + ids.length) % ids.length;
  if (key === 'Home') return 0;
  if (key === 'End') return ids.length - 1;
  return undefined;
}

/** 处理一次页签按键;返回是否消费了这次按键。 */
function moveTab<T extends string>(
  event: KeyboardEvent<HTMLButtonElement>,
  ids: readonly T[],
  current: T,
  select: (id: T) => void,
): void {
  const target = tabKeyTarget(event.key, ids, current);
  if (target === undefined) return;
  event.preventDefault();
  select(ids[target]!);
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target]?.focus();
}

/**
 * 决策流的类型。
 *
 * 只有这五档进字典:Journal 里的 `intent`/`order-*` 都读作订单,`signal` 与
 * 其余 Run 生命周期记录读作 `run`。界面上画的**标签**因此不会出现 journal 的
 * 内部类型名(明细在没别的字段时才把原始类型当兜底文本)。
 */
type FeedKind = 'order' | 'fill' | 'risk' | 'approval' | 'run';

/** 决策流的一行。 */
interface FeedItem {
  readonly at: number;
  readonly type: FeedKind;
  readonly label: string;
  readonly detail: string;
}

/** 文件卡的读取状态。 */
type FilesState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'ready'; readonly files: readonly RunFile[] }
  | { readonly kind: 'error'; readonly message: string };

/** JSON 对象收窄。 */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** 标量转文本;空串与不可用值一律当作「没有」。 */
function textOf(value: unknown): string | undefined {
  if (typeof value === 'string' && value !== '') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

/**
 * Journal 的 `at` 是 epoch 毫秒;截到时分秒(UTC),与活动页同一套口径。
 * @param at - epoch 毫秒;0 表示记录没带时间。
 * @returns 例如 `08:14:22`;缺失时 `—`。
 */
function timeOf(at: number): string {
  return at > 0 ? new Date(at).toISOString().slice(11, 19) : MISSING;
}

/**
 * Journal 记录的原始类型 → 决策流五档。
 * @param type - `record.type`。
 * @returns 类型档。
 */
function feedKindOf(type: unknown): FeedKind {
  const raw = typeof type === 'string' ? type : '';
  if (raw === 'fill') return 'fill';
  if (raw.startsWith('approval')) return 'approval';
  if (raw.startsWith('risk')) return 'risk';
  if (raw === 'intent' || raw.startsWith('order')) return 'order';
  return 'run';
}

/**
 * 取一行的时刻:优先记录自己的 `at`,再读嵌套的成交/意图时刻,审批记录退回
 * `approval.createdAt`。
 *
 * journal 顶层的 `at` 是**落盘**时刻;回测成交要显示的是 K 线时刻,所以嵌套的
 * `fill.at` / `intent.at` 必须先读。
 * @param record - journal 记录。
 * @returns epoch 毫秒;都没有时 0。
 */
function feedAtOf(record: Record<string, unknown>): number {
  const nested = objectOf(record['fill'])?.['at'] ?? objectOf(record['intent'])?.['at'];
  if (typeof nested === 'number' && Number.isFinite(nested) && nested > 0) return nested;
  const at = record['at'];
  if (typeof at === 'number' && Number.isFinite(at)) return at;
  const createdAt = objectOf(record['approval'])?.['createdAt'];
  return typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : 0;
}

/**
 * 方向:协议值是 `buy` / `sell`,界面必须给字典里的词;未知值原样保留,
 * 免得把一个新的协议值悄悄说成买/卖。
 * @param t - 翻译函数。
 * @param value - 记录里的 side。
 * @returns 可读方向,或原值/undefined。
 */
function sideLabel(t: Translate, value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (value === 'buy') return t('trading.buy');
  if (value === 'sell') return t('trading.sell');
  return value;
}

/**
 * 触发器的协议 kind → 字典文案。未知值原样保留。
 * @param t - 翻译函数。
 * @param kind - `price.cross` / `pct.change`。
 * @returns 可读文案。
 */
function triggerKindLabel(t: Translate, kind: string): string {
  if (kind === 'price.cross') return t('trading.trigger.kind.priceCross');
  if (kind === 'pct.change') return t('trading.trigger.kind.pctChange');
  return kind;
}

/**
 * 一行的明细:只拼记录里已有的字段,读不到就空串。
 * @param record - journal 记录。
 * @param t - 翻译函数(方向这类协议值要落成字典文案)。
 * @returns 例如 `BTC/USDT Buy 0.01 @ 60000`、审批摘要或信号摘要。
 */
function feedDetailOf(record: Record<string, unknown>, t: Translate): string {
  const intent = objectOf(record['intent']);
  const fill = objectOf(record['fill']);
  const instrumentId = textOf(fill?.['instrumentId'] ?? intent?.['instrumentId']);
  const side = sideLabel(t, textOf(fill?.['side'] ?? intent?.['side']));
  const qty = textOf(fill?.['qty'] ?? intent?.['qty']);
  const price = textOf(fill?.['price'] ?? intent?.['limitPrice']);
  const parts = [instrumentId, side, qty].filter((part): part is string => part !== undefined);
  if (price !== undefined && parts.length > 0) parts.push(`@ ${price}`);
  if (parts.length > 0) return parts.join(' ');
  return textOf(objectOf(record['approval'])?.['summary'])
    ?? textOf(objectOf(record['signal'])?.['digest'])
    ?? textOf(fill?.['clientOrderId'])
    ?? textOf(intent?.['clientOrderId'])
    ?? textOf(record['clientOrderId'])
    ?? textOf(record['type'])
    ?? '';
}

/**
 * 造一条决策流行:类型走字典,不用 journal 的内部类型名。
 * @param record - journal 记录。
 * @param t - 翻译函数。
 * @returns 决策流行。
 */
function feedItemOf(record: Record<string, unknown>, t: Translate): FeedItem {
  const type = feedKindOf(record['type']);
  return { at: feedAtOf(record), type, label: t(`trading.feed.type.${type}`), detail: feedDetailOf(record, t) };
}

/**
 * 文件大小的显示串。
 * @param size - 字节数。
 * @returns 例如 `512 B`、`4.2 KB`、`5.0 MB`;非有限数时 `—`。
 */
function sizeOf(size: number): string {
  if (!Number.isFinite(size) || size < 0) return MISSING;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}


/**
 * Run 工作区。
 * @param props - 见 {@link RunWorkspaceProps}。
 * @returns 右侧栏正文。
 */
export function RunWorkspace({ t, api, runId, manualOrderOpen, onManualOrderClose, locale }: RunWorkspaceProps): ReactElement {
  const client = api ?? getShell()?.trading;
  /*
   * 页签 id 必须按实例唯一:同一页可能同时挂两个工作区(例如两栏布局),
   * 固定 id 会让 aria-controls 指到别人的面板。useId 的冒号只用于属性,这里
   * 去掉以便拼出无转义负担的 id。
   */
  const uid = useId().replace(/:/g, '');
  const runTabId = (id: RunTab): string => `run-tab-${uid}-${id}`;
  const runPanelId = (id: RunTab): string => `run-panel-${uid}-${id}`;
  const feedTabId = (id: FeedTab): string => `feed-tab-${uid}-${id}`;
  const feedPanelId = (id: FeedTab): string => `feed-panel-${uid}-${id}`;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [positions, setPositions] = useState<readonly PositionView[]>([]);
  const [summary, setSummary] = useState<AccountSummary | undefined>(undefined);
  /*
   * 账户事实(权益/持仓)的读取失败单独记:表与 KPI 是同一对请求的产物,失败时
   * 该画「读不到 + 重试」,而不是把空数组画成「这个账户没有持仓」。
   */
  const [factsError, setFactsError] = useState<string | undefined>(undefined);
  const [factsAttempt, setFactsAttempt] = useState(0);
  const [report, setReport] = useState<Record<string, unknown> | undefined>(undefined);
  const [transactions, setTransactions] = useState<readonly Record<string, unknown>[]>([]);
  const [events, setEvents] = useState<readonly Record<string, unknown>[]>([]);
  const [openOrders, setOpenOrders] = useState<readonly Record<string, unknown>[]>([]);
  const [triggers, setTriggers] = useState<readonly TriggerSpec[]>([]);
  const [triggerStates, setTriggerStates] = useState<readonly TriggerState[]>([]);
  const [triggerInstrument, setTriggerInstrument] = useState('BTC/USDT');
  const [triggerThreshold, setTriggerThreshold] = useState('100');
  const [triggerKind, setTriggerKind] = useState<'price.cross' | 'pct.change'>('price.cross');
  const [triggerDirection, setTriggerDirection] = useState<'above' | 'below'>('above');
  const [killed, setKilled] = useState(false);
  const [tab, setTab] = useState<RunTab>('orders');
  const [feedTab, setFeedTab] = useState<FeedTab>('decisions');
  const [files, setFiles] = useState<FilesState>({ kind: 'loading' });
  const [filesAttempt, setFilesAttempt] = useState(0);
  const [pending, setPending] = useState<{ approval: PendingApproval; order: PlaceOrderInput } | undefined>(undefined);
  const [factsNonce, setFactsNonce] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  const [confirmingUnknown, setConfirmingUnknown] = useState(false);

  /*
   * 关闭回调保持稳定:抽屉的 Esc 监听依赖它,页面每渲染一次就换一个函数会让监听
   * 每帧拆装一次。
   */
  const closeManualOrder = useCallback((): void => { onManualOrderClose?.(); }, [onManualOrderClose]);

  const load = useCallback(async (): Promise<void> => {
    if (client === undefined) { setError(t('trading.unavailable')); return; }
    try {
      const next = await client.readState();
      setState(next);
      setError(next.runs.some((run) => run.id === runId) ? undefined : t('trading.error.runNotFound'));
    } catch (caught) {
      setError(messageOf(caught, t));
    }
  }, [client, runId, t]);

  useEffect(() => { void load(); }, [load]);

  const run: TradingRun | undefined = state?.runs.find((item) => item.id === runId);
  const isBacktest = run?.kind === 'backtest';
  const account = state?.accounts.items.find((item) => item.id === run?.accountId);
  const portfolio = state?.portfolios.items.find((item) => item.id === run?.portfolioId);

  useEffect(() => {
    setKilled(run?.killSwitch === true);
  }, [run?.killSwitch, runId]);

  useEffect(() => {
    if (client === undefined || run === undefined) return undefined;
    /*
     * 回测 Run 不描述账户现状:账户权益/持仓属于 live 面,画在回测页上会让人以为
     * 回测动过那个账户。
     */
    if (run.kind === 'backtest') {
      setPositions([]);
      setSummary(undefined);
      setFactsError(undefined);
      return undefined;
    }
    let cancelled = false;
    // 重试/刷新时先收起上一条错误:否则读成功了还挂着旧失败说明。
    setFactsError(undefined);
    void Promise.all([
      client.accountPositions(run.accountId),
      client.accountSummary(run.accountId),
    ]).then(([nextPositions, nextSummary]) => {
      if (!cancelled) { setPositions(nextPositions); setSummary(nextSummary); }
    }).catch((caught: unknown) => {
      if (cancelled) return;
      /*
       * 不把 [] 当成结果:那是「账户没有持仓」,而这里的事实是「没读到」。数字
       * 一并退回未定义(KPI 画 —),免得拿成交前的旧权益冒充成交后的。
       */
      setPositions([]);
      setSummary(undefined);
      setFactsError(messageOf(caught, t));
    });
    return () => { cancelled = true; };
    /*
     * `factsNonce` 是成交/审批/熔断后的重读信号:没有它,下单成功后这一页会一直
     * 显示成交前的权益与持仓。`factsAttempt` 只服务上面那条「重试」。
     */
  }, [client, run?.accountId, run?.kind, runId, factsNonce, factsAttempt, t]);

  useEffect(() => {
    if (client === undefined) return undefined;
    let cancelled = false;
    void Promise.all([
      client.readRunReport(runId),
      client.readRunJournal(runId, 'transactions', 20),
      client.readRunJournal(runId, 'events', 20),
      client.openOrders(runId),
      client.listTriggers(runId),
      client.listTriggerStates(runId),
    ]).then(([nextReport, nextTransactions, nextEvents, nextOrders, nextTriggers, nextStates]) => {
      if (cancelled) return;
      setReport(nextReport);
      setTransactions(nextTransactions.records);
      setEvents(nextEvents.records);
      setOpenOrders(nextOrders as Array<Record<string, unknown>>);
      setTriggers(nextTriggers);
      setTriggerStates(nextStates);
    }).catch((caught: unknown) => { if (!cancelled) setError(messageOf(caught, t)); });
    return () => { cancelled = true; };
  }, [client, runId, factsNonce, t]);

  /*
   * 文件清单单独一条请求:旧 host 没有 `/files` 路由,它的失败只该让这一张卡说话,
   * 不能把整页事实一起压成错误。
   */
  useEffect(() => {
    if (client === undefined) return undefined;
    const readFiles = client.readRunFiles;
    if (readFiles === undefined) {
      setFiles({ kind: 'unsupported' });
      return undefined;
    }
    let cancelled = false;
    setFiles({ kind: 'loading' });
    void readFiles.call(client, runId).then((next) => {
      if (!cancelled) setFiles({ kind: 'ready', files: next });
    }).catch((caught: unknown) => {
      if (!cancelled) setFiles({ kind: 'error', message: messageOf(caught, t) });
    });
    return () => { cancelled = true; };
  }, [client, runId, filesAttempt, t]);

  useEffect(() => {
    if (pending === undefined) return undefined;
    const timer = setInterval(() => { setClock(Date.now()); }, 1000);
    return () => { clearInterval(timer); };
  }, [pending]);

  async function perform(task: () => Promise<unknown>, okKey = 'trading.done'): Promise<void> {
    /* v8 ignore next -- 渲染出按钮后 client 必在;保留防御分支避免回调里非空断言。 */
    if (client === undefined) return;
    setBusy(true);
    setNotice(undefined);
    try {
      await task();
      setNotice(t(okKey));
      await load();
      setFactsNonce((value) => value + 1);
    } catch (caught) {
      setError(messageOf(caught, t));
    } finally {
      setBusy(false);
    }
  }

  function doStart(): void {
    /* v8 ignore next -- 按钮只在 run 存在时渲染。 */
    if (run === undefined) return;
    const action = run.status === 'paused' || run.status === 'interrupted' ? 'resume' : 'start';
    /*
     * host 对 live + autonomous 的启动/恢复要求 `allowed-once`(一次人类明确确认),
     * 否则会留下一条启动失败的 `created` Run,把账户占住。所以先问;取消就不发请求。
     */
    const liveAutonomous = run.executionMode === 'live' && run.riskMode === 'autonomous';
    if (liveAutonomous && !window.confirm(t('trading.run.approvalConfirm'))) return;
    void perform(
      () => action === 'resume'
        ? (liveAutonomous ? client!.resumeRun(run.id, 'allowed-once') : client!.resumeRun(run.id))
        : (liveAutonomous ? client!.startRun(run.id, 'allowed-once') : client!.startRun(run.id)),
      `trading.run.${action}`,
    );
  }

  /**
   * 抽屉下单。失败时**重新抛出翻好的文案**而不是 setError:提示要画在遮罩里面的抽屉里,
   * 抽屉背后那行错误用户看不见。
   */
  async function submitManualOrder(order: PlaceOrderInput): Promise<void> {
    /* v8 ignore next -- 抽屉只在 run 存在时渲染,而 run 存在时 client 必在。 */
    if (client === undefined) return;
    try {
      const result = await client.placeOrder(order) as { approval?: PendingApproval };
      setPending(result.approval === undefined ? undefined : { approval: result.approval, order });
      // 需要审批时只提交了审批请求:说「订单已提交」会让用户以为已经在场上。
      setNotice(t(result.approval === undefined ? 'trading.order.placed' : 'trading.order.pendingSubmitted'));
      await load();
      setFactsNonce((value) => value + 1);
    } catch (caught) {
      throw new Error(messageOf(caught, t));
    }
  }

  function decide(outcome: 'allowed-once' | 'rejected'): void {
    /* v8 ignore next -- 按钮只在 pending 存在时渲染。 */
    if (pending === undefined) return;
    void perform(async () => {
      await client!.decideApproval(pending.approval.id, outcome);
      if (outcome === 'allowed-once') await client!.placeOrder({ ...pending.order, approvalId: pending.approval.id });
      setPending(undefined);
    }, outcome === 'allowed-once' ? 'trading.order.placed' : 'trading.order.rejected');
  }

  function addTrigger(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.addTrigger({
      runId, instrumentId: triggerInstrument, kind: triggerKind, threshold: Number(triggerThreshold),
      ...(triggerKind === 'price.cross' ? { direction: triggerDirection } : {}), cooldownMs: 60_000,
    }), 'trading.trigger.added');
  }

  function toggleKill(): void {
    /* v8 ignore next -- 按钮只在 run 存在时渲染。 */
    if (run === undefined) return;
    void perform(async () => {
      await client!.setKillSwitch(run.id, !killed);
      setKilled((current) => !current);
    }, killed ? 'trading.kill.resetDone' : 'trading.kill.latched');
  }

  const resolvedUnknown = new Set(transactions.filter((record) => record['type'] === 'order-resolved' && typeof record['clientOrderId'] === 'string').map((record) => record['clientOrderId'] as string));
  const unknownOrder = transactions.find((record) => {
    if (record['type'] !== 'order-unknown') return false;
    const intent = record['intent'];
    const id = typeof intent === 'object' && intent !== null ? (intent as { clientOrderId?: unknown }).clientOrderId : undefined;
    return typeof id !== 'string' || !resolvedUnknown.has(id);
  });
  const unknownOrderId = (() => {
    const intent = unknownOrder?.['intent'];
    return typeof intent === 'object' && intent !== null && typeof (intent as { clientOrderId?: unknown }).clientOrderId === 'string'
      ? (intent as { clientOrderId: string }).clientOrderId
      : undefined;
  })();
  const metrics = (report?.['metrics'] ?? {}) as Record<string, unknown>;
  /*
   * 回测的数字只从 result.json 读:finalEquity 用和 live 同一个 `equity` 键(host
   * 写的是期末权益),PnL/回撤/成交数各有一条。缺的那条画 —,不填 0。
   */
  const backtestPnl = metricNumber(metrics, 'pnl');
  const backtestDrawdown = metricNumber(metrics, 'maxDrawdownPct');
  /*
   * 路径 = `strategies/<portfolio.slug>/runs/<run.slug>`。portfolio 读不到(slug 为空)
   * 时整条不画:拿 portfolioId 顶替会指向一个不存在的目录。
   */
  const runPath = run === undefined || portfolio === undefined || portfolio.slug === '' ? undefined : `strategies/${portfolio.slug}/runs/${run.slug}`;
  const pendingExpired = pending !== undefined && pending.approval.expiresAt <= clock;
  const decisionRecords = pending === undefined ? events : [{ type: 'approval.pending', approval: pending.approval }, ...events];
  const decisionItems = decisionRecords.map((record) => feedItemOf(record, t));
  const logItems = transactions.map((record) => feedItemOf(record, t));
  const feedItems = feedTab === 'decisions' ? decisionItems : logItems;
  // 订单历史只收 intent(提交过的单),成交只收 fill;同一笔不在两处各算一次。
  const orderRecords = transactions.filter((record) => record['type'] === 'intent');
  const tradeRecords = transactions.filter((record) => record['type'] === 'fill');
  /*
   * journal 只读最近 20 条(10 笔成交就是 20 条记录),页签计数不能拿窗口长度冒充
   * 总数。总数优先读 result.json 的 metrics(host 每次刷新都写),没有才退回窗口;
   * 取 max 是为了不出现「表格 20 行、页签写 10」这种倒退。
   */
  const orderTotal = Math.max(metricNumber(metrics, 'orders') ?? 0, orderRecords.length);
  const tradeTotal = Math.max(metricNumber(metrics, 'trades') ?? 0, tradeRecords.length);

  return (
    <div className="dsh-invest-run-page">
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {notice === undefined ? null : <p className="dsh-invest-trade-notice" role="status">{notice}</p>}
      {unknownOrder === undefined ? null : (
        <div className="dsh-invest-trade-unknown" role="alert">
          <span>{t('trading.unknownOrder', { id: unknownOrderId ?? '—' })}</span>
          <span className="dsh-invest-trade-unknown-actions">
            <button type="button" onClick={() => { void perform(async () => { const result = await client!.reconcileRun(runId); if (!result.ok) throw new Error(result.message ?? t('trading.reconcile.failed')); }, 'trading.reconcile.done'); }}>{t('trading.reconcile')}</button>
            {unknownOrderId === undefined ? null : (
              <button type="button" className="is-danger" onClick={() => {
                if (!confirmingUnknown) { setConfirmingUnknown(true); return; }
                void perform(() => client!.resolveUnknown(runId, unknownOrderId), 'trading.unknown.resolved').then(() => { setConfirmingUnknown(false); });
              }}>{t(confirmingUnknown ? 'trading.unknown.confirm' : 'trading.unknown.resolve')}</button>
            )}
          </span>
        </div>
      )}
      {run === undefined ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : (
        <>
          <RunContext t={t} run={run} account={account?.label ?? run.accountId} path={runPath} startedAt={run.startedAt} />

          <div className="dsh-invest-run-controls">
            <button type="button" data-testid="run-start" disabled={busy || isBacktest || run.status === 'running' || run.status === 'stopped'} onClick={doStart}>{t(run.status === 'paused' || run.status === 'interrupted' ? 'trading.run.resume' : 'trading.run.start')}</button>
            <button type="button" data-testid="run-pause" disabled={busy || isBacktest || run.status !== 'running'} onClick={() => { void perform(() => client!.pauseRun(run.id), 'trading.run.pause'); }}>{t('trading.run.pause')}</button>
            <button type="button" data-testid="run-stop" disabled={busy || isBacktest || run.status === 'stopped'} onClick={() => { void perform(() => client!.stopRun(run.id), 'trading.run.stop'); }}>{t('trading.run.stop')}</button>
            <button type="button" data-testid="run-reconcile" disabled={busy || isBacktest} onClick={() => { void perform(async () => { const result = await client!.reconcileRun(run.id); if (!result.ok) throw new Error(result.message ?? t('trading.reconcile.failed')); }, 'trading.reconcile.done'); }}>{t('trading.reconcile')}</button>
            {/* 危险色是常驻的:熔断按钮不是「已经出事了才红」,它本身就是那个动作。 */}
            <button type="button" data-testid="run-kill" className="is-danger" disabled={busy || isBacktest} onClick={toggleKill}>{t(killed ? 'trading.kill.reset' : 'trading.kill.switch')}</button>
          </div>
          {/* 回测已完成:按钮禁用而不是隐藏,用户能看到「这里为什么不能点」。 */}
          {isBacktest ? <p className="dsh-invest-trade-muted">{t('trading.run.backtest.finished')}</p> : null}

          {isBacktest ? (
            <section className="dsh-invest-run-kpis" aria-label={t('trading.run.backtest.result')}>
              <div><span>{t('trading.backtest.finalEquity')}</span><strong>{formatMoney(metricNumber(metrics, 'equity'))}</strong></div>
              <div>
                <span>{t('trading.metric.pnl')}</span>
                <strong data-tone={pnlTone(backtestPnl ?? Number.NaN)}>
                  {backtestPnl === undefined ? MISSING : formatSignedMoney(backtestPnl)}
                  <small>{formatPct(metricNumber(metrics, 'returnPct'))}</small>
                </strong>
              </div>
              <div><span>{t('trading.backtest.maxDrawdown')}</span><strong>{backtestDrawdown === undefined ? MISSING : `${backtestDrawdown.toFixed(2)}%`}</strong></div>
              <div><span>{t('trading.backtest.trades')}</span><strong>{metricNumber(metrics, 'trades') ?? MISSING}</strong></div>
            </section>
          ) : (
            <section className="dsh-invest-run-kpis" aria-label={t('trading.run.accountSummary')}>
              <div><span>{t('trading.metric.equity')}</span><strong>{formatMoney(summary?.equity)}</strong></div>
              <div><span>{t('trading.account.cash')}</span><strong>{formatMoney(summary?.cash)}</strong></div>
              <div>
                <span>{t('trading.metric.pnl')}</span>
                <strong data-tone={pnlTone(summary?.pnl ?? Number.NaN)}>
                  {summary === undefined ? MISSING : formatSignedMoney(summary.pnl)}
                  <small>{formatPct(metricNumber(metrics, 'returnPct'))}</small>
                </strong>
              </div>
              <div><span>{t('trading.account.dayPnl')}</span><strong data-tone={pnlTone(summary?.dayPnl ?? Number.NaN)}>{summary === undefined ? MISSING : formatSignedMoney(summary.dayPnl)}</strong></div>
              <div><span>{t('trading.metric.exposure')}</span><strong>{percentOf(metricNumber(metrics, 'exposurePct'))}</strong></div>
              <div><span>{t('trading.metric.fees')}</span><strong>{formatMoney(metricNumber(metrics, 'fees'))}</strong></div>
            </section>
          )}

          <div className="dsh-invest-run-columns">
            <div className="dsh-invest-run-main">
              <section className="dsh-invest-run-card">
                <div className="dsh-invest-card-head dsh-invest-run-card-head">
                  <h3>{t('trading.positions')}</h3>
                  {/* 读失败时计数也是「不知道」,不能画成 0 条持仓。 */}
                  <span className="dsh-invest-run-card-count">{factsError === undefined ? positions.length : MISSING}</span>
                </div>
                {/*
                  * 七列都 nowrap,窄侧栏里必须让表格自己横向滚动,否则会把卡片撑破
                  * 或把数字裁掉(设计稿的 table-wrap 是同一个处理)。
                  */}
                {factsError === undefined ? null : (
                  <div className="dsh-invest-run-files-error" data-testid="run-facts-error">
                    <p className="dsh-invest-trade-muted" role="alert">{t('trading.account.factsError', { message: factsError })}</p>
                    <button type="button" data-testid="run-facts-retry" onClick={() => { setFactsAttempt((value) => value + 1); }}>{t('trading.files.retry')}</button>
                  </div>
                )}
                {factsError === undefined ? (
                  <div className="dsh-invest-run-table-wrap">
                    <table className="dsh-invest-run-table dsh-invest-position-table">
                      <thead>
                        <tr>
                          <th data-col="symbol">{t('trading.instrument')}</th>
                          <th data-col="side">{t('trading.side')}</th>
                          <th data-col="qty">{t('trading.qty')}</th>
                          <th data-col="avg">{t('trading.avgPrice')}</th>
                          <th data-col="mark">{t('trading.markPrice')}</th>
                          <th data-col="upnl">{t('trading.upnl')}</th>
                          <th data-col="notional">{t('trading.notional')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {positions.map((position) => {
                          const upnl = (position.markPrice - position.avgPrice) * position.qty;
                          return (
                            <tr key={position.instrumentId}>
                              <td data-col="symbol">{position.instrumentId}</td>
                              <td data-col="side">
                                <span className="dsh-invest-position-side" data-side={position.qty < 0 ? 'short' : 'long'}>
                                  {t(position.qty < 0 ? 'trading.position.short' : 'trading.position.long')}
                                </span>
                              </td>
                              <td data-col="qty">{quantityOf(position.qty)}</td>
                              <td data-col="avg">{formatMoney(position.avgPrice)}</td>
                              <td data-col="mark">{formatMoney(position.markPrice)}</td>
                              <td data-col="upnl" data-tone={pnlTone(upnl)}>{formatSignedMoney(upnl)}</td>
                              <td data-col="notional">{formatMoney(position.notional)}</td>
                            </tr>
                          );
                        })}
                        {positions.length === 0 ? <tr><td colSpan={7} className="dsh-invest-trade-muted">{t('trading.positions.empty')}</td></tr> : null}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>

              <section className="dsh-invest-run-card">
                <div className="dsh-invest-card-head">
                  <div className="dsh-invest-run-tabs" role="tablist" aria-label={t('trading.run.details')}>
                    <button type="button" role="tab" id={runTabId('orders')} aria-controls={tab === 'orders' ? runPanelId('orders') : undefined} data-testid="run-tab-orders" aria-selected={tab === 'orders'} tabIndex={tab === 'orders' ? 0 : -1} onKeyDown={(event) => { moveTab(event, RUN_TABS, tab, setTab); }} onClick={() => { setTab('orders'); }}>{t('trading.openOrders')}<span className="dsh-invest-run-tab-count">{openOrders.length}</span></button>
                    <button type="button" role="tab" id={runTabId('triggers')} aria-controls={tab === 'triggers' ? runPanelId('triggers') : undefined} data-testid="run-tab-triggers" aria-selected={tab === 'triggers'} tabIndex={tab === 'triggers' ? 0 : -1} onKeyDown={(event) => { moveTab(event, RUN_TABS, tab, setTab); }} onClick={() => { setTab('triggers'); }}>{t('trading.triggers')}<span className="dsh-invest-run-tab-count">{triggers.length}</span></button>
                    <button type="button" role="tab" id={runTabId('history')} aria-controls={tab === 'history' ? runPanelId('history') : undefined} data-testid="run-tab-history" aria-selected={tab === 'history'} tabIndex={tab === 'history' ? 0 : -1} onKeyDown={(event) => { moveTab(event, RUN_TABS, tab, setTab); }} onClick={() => { setTab('history'); }}>{t('trading.run.history')}<span className="dsh-invest-run-tab-count">{orderTotal}</span></button>
                    <button type="button" role="tab" id={runTabId('trades')} aria-controls={tab === 'trades' ? runPanelId('trades') : undefined} data-testid="run-tab-trades" aria-selected={tab === 'trades'} tabIndex={tab === 'trades' ? 0 : -1} onKeyDown={(event) => { moveTab(event, RUN_TABS, tab, setTab); }} onClick={() => { setTab('trades'); }}>{t('trading.run.trades')}<span className="dsh-invest-run-tab-count">{tradeTotal}</span></button>
                  </div>
                </div>

                {tab === 'orders' ? (
                  <div className="dsh-invest-run-panel" role="tabpanel" id={runPanelId('orders')} aria-labelledby={runTabId('orders')} tabIndex={0} data-testid="run-panel-orders">
                    <ul className="dsh-invest-run-list">
                      {openOrders.map((order, index) => <li key={index}><span>{String(order['clientOrderId'] ?? order['id'] ?? 'order')}</span><span>{sideLabel(t, textOf(order['side'])) ?? ''} {String(order['qty'] ?? '')}</span></li>)}
                      {openOrders.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.openOrders.empty')}</li> : null}
                    </ul>
                  </div>
                ) : null}

                {tab === 'triggers' ? (
                  <div className="dsh-invest-run-panel" role="tabpanel" id={runPanelId('triggers')} aria-labelledby={runTabId('triggers')} tabIndex={0} data-testid="run-panel-triggers">
                    <form className="dsh-invest-run-trigger-form" onSubmit={addTrigger}>
                      <input aria-label={t('trading.order.instrument')} value={triggerInstrument} onChange={(event) => { setTriggerInstrument(event.target.value); }} />
                      <select aria-label={t('trading.trigger.kind')} value={triggerKind} onChange={(event) => { setTriggerKind(event.target.value as 'price.cross' | 'pct.change'); }}><option value="price.cross">{t('trading.trigger.kind.priceCross')}</option><option value="pct.change">{t('trading.trigger.kind.pctChange')}</option></select>
                      <input aria-label={t('trading.trigger.threshold')} value={triggerThreshold} inputMode="decimal" onChange={(event) => { setTriggerThreshold(event.target.value); }} />
                      {triggerKind === 'price.cross' ? <select aria-label={t('trading.trigger.direction')} value={triggerDirection} onChange={(event) => { setTriggerDirection(event.target.value as 'above' | 'below'); }}><option value="above">{t('trading.trigger.direction.above')}</option><option value="below">{t('trading.trigger.direction.below')}</option></select> : null}
                      <button type="submit" disabled={busy || triggerInstrument.trim() === '' || Number(triggerThreshold) <= 0}>{t('trading.trigger.add')}</button>
                    </form>
                    <ul className="dsh-invest-run-list">
                      {triggers.map((trigger) => {
                        const state = triggerStates.find((item) => item.id === trigger.id);
                        return <li key={trigger.id}><span>{trigger.instrumentId} · {triggerKindLabel(t, trigger.kind)} {String(trigger.threshold)}</span><span className="dsh-invest-run-trigger-actions">{state === undefined ? null : <span className="dsh-invest-trade-muted">{t('trading.trigger.fired', { count: state.fireCount })}</span>}<button type="button" disabled={busy} onClick={() => { void perform(() => client!.removeTrigger(trigger.id), 'trading.trigger.removed'); }}>{t('trading.trigger.remove')}</button></span></li>;
                      })}
                      {triggers.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.trigger.empty')}</li> : null}
                    </ul>
                  </div>
                ) : null}

                {/* 历史与成交都来自同一份 transactions journal,不另造 host 路由。 */}
                {tab === 'history' ? (
                  <div className="dsh-invest-run-panel" role="tabpanel" id={runPanelId('history')} aria-labelledby={runTabId('history')} tabIndex={0} data-testid="run-panel-history">
                    {orderTotal > orderRecords.length ? <p className="dsh-invest-trade-muted">{t('trading.run.recent', { shown: orderRecords.length, total: orderTotal })}</p> : null}
                    <ul className="dsh-invest-run-list">
                      {orderRecords.map((record, index) => <li key={index}><time className="dsh-invest-run-list-time">{timeOf(feedAtOf(record))}</time><span className="dsh-invest-run-list-main">{feedDetailOf(record, t)}</span></li>)}
                      {orderRecords.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.run.historyEmpty')}</li> : null}
                    </ul>
                  </div>
                ) : null}

                {tab === 'trades' ? (
                  <div className="dsh-invest-run-panel" role="tabpanel" id={runPanelId('trades')} aria-labelledby={runTabId('trades')} tabIndex={0} data-testid="run-panel-trades">
                    {tradeTotal > tradeRecords.length ? <p className="dsh-invest-trade-muted">{t('trading.run.recent', { shown: tradeRecords.length, total: tradeTotal })}</p> : null}
                    <ul className="dsh-invest-run-list">
                      {tradeRecords.map((record, index) => {
                        const fee = objectOf(record['fill'])?.['feeNotional'];
                        return <li key={index}><time className="dsh-invest-run-list-time">{timeOf(feedAtOf(record))}</time><span className="dsh-invest-run-list-main">{feedDetailOf(record, t)}</span><span className="dsh-invest-trade-muted">{formatMoney(typeof fee === 'number' ? fee : undefined)}</span></li>;
                      })}
                      {tradeRecords.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.run.tradesEmpty')}</li> : null}
                    </ul>
                  </div>
                ) : null}
              </section>

              <section className="dsh-invest-run-card">
                {/* 标题复用已有的 trading.riskPolicies,不再造一个同义的 trading.risk.policies。 */}
                <h3>{t('trading.riskPolicies')}</h3>
                <ul className="dsh-invest-run-list">
                  {run.riskPolicies.map((policy) => <li key={policy.id}><span>{policy.id}</span><span className="dsh-invest-trade-muted">{policy.version ?? '—'}</span></li>)}
                  {run.riskPolicies.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.risk.none')}</li> : null}
                </ul>
              </section>

              <section className="dsh-invest-run-card" data-testid="run-files">
                <div className="dsh-invest-card-head dsh-invest-run-card-head">
                  <h3>{t('trading.files.title')}</h3>
                  {runPath === undefined ? null : <span className="dsh-invest-run-path">{runPath}</span>}
                </div>
                {files.kind === 'ready' ? (
                  files.files.length === 0 ? <p className="dsh-invest-trade-muted">{t('trading.run.filesEmpty')}</p> : (
                    <div className="dsh-invest-run-table-wrap">
                      <table className="dsh-invest-run-table">
                        <thead>
                          <tr>
                            <th data-col="name">{t('trading.files.name')}</th>
                            <th data-col="size">{t('trading.files.size')}</th>
                            <th data-col="updated">{t('trading.files.updated')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {files.files.map((file) => (
                            <tr key={file.name}>
                              <td data-col="name"><span className="dsh-invest-run-file-name">{file.name}</span></td>
                              <td data-col="size">{sizeOf(file.size)}</td>
                              <td data-col="updated">{formatDateTime(file.updatedAt, locale)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : files.kind === 'loading' ? <p className="dsh-invest-trade-muted" role="status">{t('trading.files.loading')}</p>
                  : files.kind === 'unsupported' ? <p className="dsh-invest-trade-muted">{t('trading.run.filesUnavailable')}</p>
                    : (
                      <div className="dsh-invest-run-files-error">
                        <p className="dsh-invest-trade-muted" role="alert">{t('trading.run.filesError', { message: files.message })}</p>
                        <button type="button" data-testid="run-files-retry" onClick={() => { setFilesAttempt((value) => value + 1); }}>{t('trading.files.retry')}</button>
                      </div>
                    )}
              </section>
            </div>

            <aside className="dsh-invest-run-side">
              {pending === undefined ? null : (
                <section className="dsh-invest-run-card dsh-invest-trade-pending">
                  <h3>{t('trading.order.pending')}</h3>
                  <p>{pending.approval.summary}</p>
                  <p className="dsh-invest-trade-muted">{pendingExpired ? t('trading.order.expired') : t('trading.order.expires', { seconds: Math.max(0, Math.ceil((pending.approval.expiresAt - clock) / 1000)) })}</p>
                  <div className="dsh-invest-run-order-row">
                    <button type="button" disabled={pendingExpired || busy} onClick={() => { decide('allowed-once'); }}>{t('trading.order.approve')}</button>
                    <button type="button" disabled={pendingExpired || busy} onClick={() => { decide('rejected'); }}>{t('trading.order.reject')}</button>
                  </div>
                </section>
              )}

              <section className="dsh-invest-run-card">
                <div className="dsh-invest-card-head dsh-invest-run-feed-head">
                  <div className="dsh-invest-run-tabs" role="tablist" aria-label={t('trading.run.records')}>
                    <button type="button" role="tab" id={feedTabId('decisions')} aria-controls={feedTab === 'decisions' ? feedPanelId('decisions') : undefined} data-testid="feed-tab-decisions" aria-selected={feedTab === 'decisions'} tabIndex={feedTab === 'decisions' ? 0 : -1} onKeyDown={(event) => { moveTab(event, FEED_TABS, feedTab, setFeedTab); }} onClick={() => { setFeedTab('decisions'); }}>{t('trading.run.decision')}<span className="dsh-invest-run-tab-count">{decisionItems.length}</span></button>
                    <button type="button" role="tab" id={feedTabId('logs')} aria-controls={feedTab === 'logs' ? feedPanelId('logs') : undefined} data-testid="feed-tab-log" aria-selected={feedTab === 'logs'} tabIndex={feedTab === 'logs' ? 0 : -1} onKeyDown={(event) => { moveTab(event, FEED_TABS, feedTab, setFeedTab); }} onClick={() => { setFeedTab('logs'); }}>{t('trading.run.log')}<span className="dsh-invest-run-tab-count">{logItems.length}</span></button>
                  </div>
                  {/* LIVE 只在 Run 真的在跑时出现:停着的 Run 不会再有新决策。 */}
                  {run.status === 'running' ? <span className="dsh-invest-run-feed-live"><span className="dsh-invest-run-feed-dot" />{t('trading.run.live')}</span> : null}
                </div>
                <div className="dsh-invest-run-feed-panel" role="tabpanel" id={feedPanelId(feedTab)} aria-labelledby={feedTabId(feedTab)}>
                  <ul className="dsh-invest-decision-feed" data-testid="decision-feed" tabIndex={0}>
                    {feedItems.map((item, index) => (
                      <li key={index} className="dsh-invest-decision-post" data-kind={item.type}>
                        <time className="dsh-invest-decision-time">{timeOf(item.at)}</time>
                        <span className="dsh-invest-decision-label">{item.label}</span>
                        {item.detail === '' ? null : <span className="dsh-invest-decision-detail">{item.detail}</span>}
                      </li>
                    ))}
                    {feedItems.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.run.noEvents')}</li> : null}
                  </ul>
                </div>
              </section>
            </aside>
          </div>

          {/*
            * 抽屉由**这里**托管而不是页面:它要的 summary/positions 与下单后的 facts
            * 刷新都住在本组件;页面只持有 open。key=run.id 让「首次确认」按 Run 归零 ——
            * 换一个 Run 就是一次新的首次下单。
            */}
          {account === undefined || isBacktest ? null : (
            <ManualOrderDrawer
              key={run.id}
              t={t}
              open={manualOrderOpen === true}
              onClose={closeManualOrder}
              run={run}
              account={account}
              summary={summary}
              onSubmit={submitManualOrder}
            />
          )}
        </>
      )}
    </div>
  );
}
