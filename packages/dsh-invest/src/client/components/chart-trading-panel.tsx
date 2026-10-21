/**
 * 图表底部的交易面板。
 *
 * 它是图表页的常驻区域：标签页跟随图表宽度滚动，右侧是账户选择与设置入口。
 * 没有账户时只显示空态和「连接 Binance」；有账户时读取该账户的余额/持仓，
 * 以及该账户第一条 Run 的当前订单、算法、交易历史。
 *
 * @module dsh-invest/client/components/chart-trading-panel
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { Bitcoin, ChevronDown, ChevronUp, RefreshCw, SettingsIcon } from 'lucide-react';
import { accountIdsOfRuns, accountIdOfRun, type AccountSummary, type FundingView, type Strategy, type HoldingView, type TradingAccount, type TradingRun, type TriggerSpec } from '../../shared/trading/index.ts';
import { createFrameBatcher, type FrameScheduler } from '../frame-batch.ts';
import type { Translate } from '../i18n.ts';
import type { TradingApi } from '../trading-api.ts';
import { formatMoney, formatSignedMoney, pnlTone } from '../trading-format.ts';

type PanelTab = 'balance' | 'positions' | 'orders' | 'algos' | 'trades' | 'orderHistory' | 'strategies';

const TABS: ReadonlyArray<{ id: PanelTab; label: string }> = [
  { id: 'balance', label: 'chart.trading.tab.balance' },
  { id: 'positions', label: 'chart.trading.tab.positions' },
  { id: 'orders', label: 'chart.trading.tab.orders' },
  { id: 'algos', label: 'chart.trading.tab.algos' },
  { id: 'trades', label: 'chart.trading.tab.trades' },
  { id: 'orderHistory', label: 'chart.trading.tab.orderHistory' },
  { id: 'strategies', label: 'chart.trading.tab.strategies' },
];

/** 面板展开时的默认高度;CSS 里的 238px 与它同源,改一处要改两处。 */
const DEFAULT_PANEL_HEIGHT = 238;

/**
 * 可拖范围的下界:表头 36px 加上一整行表格还能看见,再矮就只剩一条缝。
 * 上界是固定值,同时还会被「图表至少留下 {@link MIN_CHART_HEIGHT}」进一步压低。
 */
const MIN_PANEL_HEIGHT = 132;
const MAX_PANEL_HEIGHT = 620;
const MIN_CHART_HEIGHT = 180;

/** 方向键一次移动的像素。16 与拖动条的可视高度同量级,按住能连续调。 */
const KEYBOARD_STEP = 16;

/** 高度的本机记忆键。它是浏览器侧的界面尺寸,不进工作区文件。 */
const HEIGHT_STORAGE_KEY = 'dsh-invest:trading-panel-height';

/** 生产用的帧调度器;组件把它作为可注入项暴露给测试。 */
const FRAME_SCHEDULER: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => { cancelAnimationFrame(handle); },
};

/** 把高度夹进固定区间。 */
function clampHeight(value: number): number {
  return Math.min(Math.max(value, MIN_PANEL_HEIGHT), MAX_PANEL_HEIGHT);
}

/**
 * 当前图表还装得下多高的面板。
 *
 * 只留一个固定上限会在矮窗口里把图表挤没:面板是 `height` 定的,图表是 `flex: 1`
 * 剩下的那一点。父容器量不到高度(测试环境没有布局)时退回固定上限。
 */
function maxHeightFor(panel: HTMLElement | null): number {
  const parent = panel?.parentElement;
  if (parent === null || parent === undefined || parent.clientHeight <= 0) return MAX_PANEL_HEIGHT;
  return Math.min(MAX_PANEL_HEIGHT, Math.max(MIN_PANEL_HEIGHT, parent.clientHeight - MIN_CHART_HEIGHT));
}

/** 读上次拖出来的高度;没有记录、存储不可用或值不可解析时返回 undefined。 */
function readStoredHeight(): number | undefined {
  try {
    const raw = localStorage.getItem(HEIGHT_STORAGE_KEY);
    if (raw === null) return undefined;
    const value = Number.parseFloat(raw);
    return Number.isFinite(value) ? clampHeight(value) : undefined;
  } catch {
    return undefined;
  }
}

/** 记住这次高度;存储不可用只影响「刷新后还记不记得」,不影响本次拖动。 */
function storeHeight(value: number): void {
  try {
    localStorage.setItem(HEIGHT_STORAGE_KEY, String(Math.round(value)));
  } catch {
    // 隐私模式等场景下 localStorage 会抛;下一次重新拖即可。
  }
}

/** 面板入参。 */
export interface ChartTradingPanelProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  /** 打开设置里的交易账户页。 */
  readonly onConnect: () => void;
  /** 打开设置(通用页)。 */
  readonly onSettings: () => void;
  /** 拖动调整高度时的帧调度器;测试注入以摆脱 requestAnimationFrame。 */
  readonly scheduler?: FrameScheduler;
}

/** 安全读对象字段。 */
function obj(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

/** 读一个字符串字段。 */
function field(value: unknown, key: string): string {
  const raw = obj(value)[key];
  return typeof raw === 'string' ? raw : '';
}

/** 数量:不分组、不带货币、最多 8 位小数(与持仓表同一套口径)。 */
function quantity(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 8, useGrouping: false }) : '—';
}

/** 订单方向 → 字典;未知值原样保留。 */
function sideLabel(t: Translate, side: string): string {
  // 交易所回的是大写(BUY/SELL),Run 的 journal 是小写:两边都要读成同一个词。
  const value = side.toLowerCase();
  if (value === 'buy') return t('trading.order.buy');
  if (value === 'sell') return t('trading.order.sell');
  return side === '' ? '—' : side;
}

/** 已知的订单状态 → 字典 key;未知值原样保留,不悄悄说成 open。 */
const ORDER_STATUS_KEYS: Readonly<Record<string, string>> = {
  // 交易所的 open orders 回的是 NEW/PARTIALLY_FILLED;journal 与 paper 用 open/filled。
  new: 'chart.trading.orderStatus.open',
  opened: 'chart.trading.orderStatus.open',
  open: 'chart.trading.orderStatus.open',
  partially_filled: 'chart.trading.orderStatus.partiallyFilled',
  partiallyfilled: 'chart.trading.orderStatus.partiallyFilled',
  partial: 'chart.trading.orderStatus.partiallyFilled',
  venue: 'chart.trading.orderStatus.venue',
  filled: 'chart.trading.orderStatus.filled',
  canceled: 'chart.trading.orderStatus.canceled',
  cancelled: 'chart.trading.orderStatus.cancelled',
  expired: 'chart.trading.orderStatus.expired',
  rejected: 'chart.trading.orderStatus.rejected',
};

/** 协议里的订单状态 → 字典。 */
/** 资金费率 → 百分比；没有费率时由调用方画 —。 */
function formatFunding(rate: number): string {
  return `${(rate * 100).toFixed(4)}%`;
}

function orderStatusLabel(t: Translate, status: string): string {
  if (status === '') return '—';
  const key = ORDER_STATUS_KEYS[status.toLowerCase()];
  return key === undefined ? status : t(key);
}

/** 触发器方向 → 字典;未知值原样保留。 */
function directionLabel(t: Translate, direction: string | undefined): string {
  if (direction === undefined || direction === '') return '—';
  if (direction === 'above') return t('trading.trigger.direction.above');
  if (direction === 'below') return t('trading.trigger.direction.below');
  return direction;
}

/** 协议里的触发器 kind → 字典;未知值原样保留。 */
function triggerKindLabel(t: Translate, kind: string): string {
  if (kind === 'price.cross') return t('trading.trigger.kind.priceCross');
  if (kind === 'pct.change') return t('trading.trigger.kind.pctChange');
  return kind;
}

/** journal 记录类型 → 日志的六档(与 Run 页同一套字典)。 */
function recordKindLabel(t: Translate, type: string): string {
  if (type === 'fill' || type === 'order.fill') return t('trading.feed.type.fill');
  if (type.startsWith('approval')) return t('trading.feed.type.approval');
  if (type === 'signal' || type.startsWith('risk')) return t('trading.feed.type.risk');
  if (type === 'intent' || type.startsWith('order')) return t('trading.feed.type.order');
  return t('trading.feed.type.run');
}

/** 一行空的提示。 */
function Empty({ children }: { children: string }): ReactElement {
  return <p className="dsh-invest-chart-trading-empty">{children}</p>;
}

/**
 * 图表底部交易面板。
 * @param props - 见 {@link ChartTradingPanelProps}。
 * @returns 标签页、账户视图或连接空态。
 */
export function ChartTradingPanel({ t, api, onConnect, onSettings, scheduler = FRAME_SCHEDULER }: ChartTradingPanelProps): ReactElement {
  // 默认折叠:底部面板是常驻的次要区域,展开与否交给用户决定。
  const [open, setOpen] = useState(false);
  /** 用户拖出来的高度;undefined 表示还没拖过,高度仍由 CSS(含窄容器那一档)决定。 */
  const [height, setHeight] = useState<number | undefined>(readStoredHeight);
  const [resizing, setResizing] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  /** 拖动中挂在 window 上的监听;卸载时用它收尾,避免留下改别人高度的回调。 */
  const detachRef = useRef<(() => void) | undefined>(undefined);
  const [tab, setTab] = useState<PanelTab>('balance');
  const [accounts, setAccounts] = useState<readonly TradingAccount[]>([]);
  const [strategies, setStrategys] = useState<readonly Strategy[]>([]);
  const [runs, setRuns] = useState<readonly TradingRun[]>([]);
  const [accountId, setAccountId] = useState<string | undefined>(undefined);
  const [summary, setSummary] = useState<AccountSummary | undefined>(undefined);
  const [positions, setPositions] = useState<readonly HoldingView[]>([]);
  const [orders, setOrders] = useState<readonly unknown[]>([]);
  const [funding, setFunding] = useState<Readonly<Record<string, FundingView>>>({});
  const [triggers, setTriggers] = useState<readonly TriggerSpec[]>([]);
  const [records, setRecords] = useState<ReadonlyArray<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);

  const load = useCallback(async (): Promise<void> => {
    if (api === undefined) { setLoading(false); return; }
    setLoading(true);
    try {
      const state = await api.readState();
      setAccounts(state.accounts.items);
      setStrategys(state.strategies.items);
      setRuns(state.runs);
      setAccountId((current) => state.accounts.items.some((account) => account.id === current)
        ? current
        : state.accounts.items[0]?.id);
      setError(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  const account = accounts.find((item) => item.id === accountId);
  // 只读**这个账户**的 Run:退回到别的账户的 Run 会把别人的订单画在这个账户下。
  const run = runs.find((item) => accountIdOfRun(item) === accountId);

  const loadAccount = useCallback(async (): Promise<void> => {
    if (api === undefined || account === undefined) {
      setSummary(undefined); setPositions([]); setOrders([]); setTriggers([]); setRecords([]);
      return;
    }
    try {
      if (run !== undefined) {
        try { await api.syncOrders?.(run.id); } catch { /* 同步失败不该把挂单表也变成错误 */ }
      }
      const [nextSummary, nextPositions, nextOrders, nextTriggers, nextJournal] = await Promise.all([
        api.accountSummary(account.id),
        api.accountPositions(account.id),
        run === undefined ? Promise.resolve<readonly unknown[]>([]) : api.openOrders(run.id),
        run === undefined ? Promise.resolve<readonly TriggerSpec[]>([]) : api.listTriggers(run.id),
        run === undefined ? Promise.resolve({ records: [], lastSeq: 0, badTail: false }) : api.readRunJournal(run.id, 'transactions', 50),
      ]);
      setSummary(nextSummary);
      setPositions(nextPositions);
      /*
       * 资金费率是标的级信息：只有衍生品账户有，所以按持仓逐个取、失败就当没有，
       * 不让一个不可用的资金费率把整个持仓表变成错误。
       */
      const nextFunding: Record<string, FundingView> = {};
      if (api.funding !== undefined) {
        const entries = await Promise.all(nextPositions.map(async (position) => {
          try { return [position.instrumentId, await api.funding!(position.instrumentId, account.id)] as const; } catch { return undefined; }
        }));
        for (const entry of entries) if (entry !== undefined) nextFunding[entry[0]] = entry[1];
      }
      setFunding(nextFunding);
      setOrders(nextOrders);
      setTriggers(nextTriggers);
      setRecords(nextJournal.records);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, [api, account, run]);

  useEffect(() => { void loadAccount(); }, [loadAccount]);

  const orderRecords = records.filter((record) => ['intent', 'fill', 'order-unknown', 'order-resolved'].includes(String(record['type'])));

  // 卸载时把拖动监听摘掉:指针还按着就换页的话,监听会一直改一个已经不存在的面板。
  useEffect(() => () => { detachRef.current?.(); detachRef.current = undefined; }, []);

  /** 面板此刻的实际高度:CSS 可能比默认值矮(窄容器那一档),所以优先量。 */
  function measuredHeight(): number {
    const measured = panelRef.current?.getBoundingClientRect().height ?? 0;
    return measured > 0 ? measured : height ?? DEFAULT_PANEL_HEIGHT;
  }

  /** 一次「用户把高度改成这个值」的收尾:状态、本机记忆一起落。 */
  function commitHeight(value: number): void {
    const next = clampHeight(value);
    setHeight(next);
    storeHeight(next);
  }

  function startResize(event: ReactPointerEvent<HTMLDivElement>): void {
    const current = panelRef.current;
    // 只响应主键:右键在窗口管理器里另有语义,不该顺手开始调高度。
    if (current === null || event.button !== 0) return;
    // 闭包里再判一次 null 只会把每处都写脏;判过之后就固定下来。
    const panel: HTMLElement = current;
    event.preventDefault();
    detachRef.current?.();

    const startY = event.clientY;
    const startHeight = measuredHeight();
    const ceiling = maxHeightFor(panel);
    let latest = startHeight;
    // 拖动期间直写 DOM,松手才提交 state:每帧一次,且不触发 React 重渲染。
    const batcher = createFrameBatcher<number>((value) => { panel.style.height = `${value}px`; }, scheduler);

    function detach(): void {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onCommit);
      window.removeEventListener('pointercancel', onAbort);
      detachRef.current = undefined;
    }

    function onMove(move: { clientY: number }): void {
      // 指针往上 → 面板变高,所以是 startY - clientY。
      latest = Math.min(Math.max(startHeight + startY - move.clientY, MIN_PANEL_HEIGHT), ceiling);
      batcher.schedule(latest);
    }

    function onCommit(): void {
      detach();
      // 先落地最后一帧,再写 state/store:反过来松手瞬间会弹回上一帧。
      batcher.flush();
      setResizing(false);
      // 只点了一下没拖动时不固化成内联高度,窄容器那一档的响应式值才留得住。
      if (latest !== startHeight || height !== undefined) commitHeight(latest);
    }

    function onAbort(): void {
      detach();
      // 中断(pointercancel)时「用户想要的最后位置」并不存在,丢掉待提交值。
      batcher.cancel();
      panel.style.height = height === undefined ? '' : `${height}px`;
      setResizing(false);
    }

    detachRef.current = () => { detach(); batcher.cancel(); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onCommit);
    window.addEventListener('pointercancel', onAbort);
    setResizing(true);
  }

  function resizeBy(delta: number): void {
    const panel = panelRef.current;
    if (panel === null) return;
    const next = Math.min(Math.max(measuredHeight() + delta, MIN_PANEL_HEIGHT), maxHeightFor(panel));
    // 键盘调整走 state(不需要逐帧),但先写一次 DOM 让这一下立刻可见。
    panel.style.height = `${next}px`;
    commitHeight(next);
  }

  function onHandleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'ArrowUp') { event.preventDefault(); resizeBy(KEYBOARD_STEP); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); resizeBy(-KEYBOARD_STEP); }
  }


  function body(): ReactElement {
    /*
     * 顺序就是数据态:先「还在读」,再「读失败」,最后才是「确实没有账户」。
     * 把空态放在最前面会把一次读取失败说成「你还没连接」。
     */
    if (loading) return <Empty>{t('chart.trading.loading')}</Empty>;
    if (error !== undefined) {
      return (
        <div className="dsh-invest-chart-trading-error">
          <p role="alert">{error}</p>
          <button type="button" data-testid="chart-trading-retry" onClick={() => { void load(); }}>{t('trading.files.retry')}</button>
        </div>
      );
    }
    if (accounts.length === 0) {
      return (
        <div className="dsh-invest-chart-trading-connect">
          <Bitcoin size={30} strokeWidth={1.6} aria-hidden="true" />
          <strong>{t('chart.trading.connectTitle')}</strong>
          <span>{t('chart.trading.connectDesc')}</span>
          <button type="button" data-testid="chart-trading-connect" onClick={onConnect}>{t('chart.trading.connect')}</button>
        </div>
      );
    }

    if (tab === 'balance') {
      return (
        <dl className="dsh-invest-chart-trading-metrics">
          <div><dt>{t('trading.account.cash')}</dt><dd>{formatMoney(summary?.cash)}</dd></div>
          <div><dt>{t('trading.account.equity')}</dt><dd>{formatMoney(summary?.equity)}</dd></div>
          <div><dt>{t('trading.account.pnl')}</dt><dd data-tone={pnlTone(summary?.pnl ?? Number.NaN)}>{summary === undefined ? '—' : formatSignedMoney(summary.pnl)}</dd></div>
          <div><dt>{t('trading.account.dayPnl')}</dt><dd data-tone={pnlTone(summary?.dayPnl ?? Number.NaN)}>{summary === undefined ? '—' : formatSignedMoney(summary.dayPnl)}</dd></div>
        </dl>
      );
    }
    if (tab === 'positions') {
      if (positions.length === 0) return <Empty>{t('trading.positions.empty')}</Empty>;
      return (
        <table className="dsh-invest-chart-trading-table">
          <thead><tr><th>{t('trading.order.instrument')}</th><th>{t('trading.qty')}</th><th>{t('trading.avgPrice')}</th><th>{t('trading.markPrice')}</th><th>{t('trading.notional')}</th><th>{t('trading.funding')}</th><th>{t('trading.liqPrice')}</th></tr></thead>
          <tbody>{positions.map((position) => (
            <tr key={position.instrumentId}>
              <td>{position.instrumentId}</td><td>{quantity(position.qty)}</td><td>{formatMoney(position.avgPrice)}</td><td>{formatMoney(position.markPrice)}</td><td>{formatMoney(position.notional)}</td>
              <td>{funding[position.instrumentId] === undefined ? '—' : formatFunding(funding[position.instrumentId]!.rate)}</td>
              <td>{position.liquidationPrice === undefined ? '—' : formatMoney(position.liquidationPrice)}</td>
            </tr>
          ))}</tbody>
        </table>
      );
    }
    if (tab === 'orders') {
      if (run === undefined) return <Empty>{t('chart.trading.runRequired')}</Empty>;
      if (orders.length === 0) return <Empty>{t('chart.trading.noOrders')}</Empty>;
      return (
        <table className="dsh-invest-chart-trading-table">
          <thead><tr><th>{t('chart.trading.column.id')}</th><th>{t('trading.instrument')}</th><th>{t('trading.side')}</th><th>{t('trading.run.status')}</th></tr></thead>
          <tbody>{orders.map((order, index) => (
            <tr key={`${field(order, 'id') || field(order, 'clientOrderId') || index}`}><td>{field(order, 'id') || field(order, 'clientOrderId') || '—'}</td><td>{field(order, 'symbol') || field(order, 'instrumentId') || '—'}</td><td>{sideLabel(t, field(order, 'side'))}</td><td>{orderStatusLabel(t, field(order, 'status'))}</td></tr>
          ))}</tbody>
        </table>
      );
    }
    if (tab === 'algos') {
      if (run === undefined) return <Empty>{t('chart.trading.runRequired')}</Empty>;
      if (triggers.length === 0) return <Empty>{t('trading.trigger.empty')}</Empty>;
      return (
        <table className="dsh-invest-chart-trading-table">
          <thead><tr><th>{t('trading.trigger.kind')}</th><th>{t('trading.order.instrument')}</th><th>{t('trading.trigger.threshold')}</th><th>{t('trading.trigger.direction')}</th></tr></thead>
          <tbody>{triggers.map((trigger) => (
            <tr key={trigger.id}><td>{triggerKindLabel(t, trigger.kind)}</td><td>{trigger.instrumentId}</td><td>{trigger.threshold}</td><td>{directionLabel(t, trigger.direction)}</td></tr>
          ))}</tbody>
        </table>
      );
    }
    if (tab === 'strategies') {
      if (strategies.length === 0) return <Empty>{t('chart.trading.noStrategies')}</Empty>;
      return (
        <table className="dsh-invest-chart-trading-table">
          <thead><tr><th>{t('chart.trading.column.name')}</th><th>{t('chart.trading.column.slug')}</th><th>{t('chart.trading.column.accounts')}</th><th>{t('chart.trading.column.session')}</th></tr></thead>
          <tbody>{strategies.map((strategy) => (
            <tr key={strategy.id}>
              <td>{strategy.name}</td><td>{strategy.slug}</td><td>{accountIdsOfRuns(runs, strategy.id).length}</td><td>{strategy.attachedSessionId === undefined ? '—' : t('trading.session.attached')}</td>
            </tr>
          ))}</tbody>
        </table>
      );
    }
    const visible = tab === 'orderHistory' ? orderRecords : records;
    if (visible.length === 0) return <Empty>{t('chart.trading.noTrades')}</Empty>;
    return (
      <table className="dsh-invest-chart-trading-table">
        <thead><tr><th>{t('chart.trading.column.type')}</th><th>{t('chart.trading.column.order')}</th><th>{t('trading.instrument')}</th></tr></thead>
        <tbody>{visible.map((record, index) => {
          const intent = obj(record['intent']);
          const fill = obj(record['fill']);
          return (
            <tr key={`${String(record['type'])}-${index}`}>
              <td>{recordKindLabel(t, String(record['type']))}</td>
              <td>{String(fill['clientOrderId'] ?? intent['clientOrderId'] ?? record['clientOrderId'] ?? '—')}</td>
              <td>{String(intent['instrumentId'] ?? fill['instrumentId'] ?? '—')}</td>
            </tr>
          );
        })}</tbody>
      </table>
    );
  }

  return (
    <section
      ref={panelRef}
      className={`dsh-invest-chart-trading${open ? '' : ' is-collapsed'}${resizing ? ' is-resizing' : ''}`}
      style={open && height !== undefined ? { height: `${height}px` } : undefined}
      data-testid="chart-trading-panel"
    >
      {open ? (
        <div
          className="dsh-invest-chart-trading-resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('chart.trading.resize')}
          title={t('chart.trading.resize')}
          aria-valuenow={Math.round(height ?? DEFAULT_PANEL_HEIGHT)}
          aria-valuemin={MIN_PANEL_HEIGHT}
          aria-valuemax={MAX_PANEL_HEIGHT}
          tabIndex={0}
          data-testid="chart-trading-resize"
          onPointerDown={startResize}
          onKeyDown={onHandleKeyDown}
        />
      ) : null}
      <header className="dsh-invest-chart-trading-head">
        <div className="dsh-invest-chart-trading-tabs" role="tablist" aria-label={t('chart.trading.account')}>
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              data-testid={`chart-trading-tab-${entry.id}`}
              className={tab === entry.id ? 'is-active' : undefined}
              onClick={() => { setTab(entry.id); setOpen(true); }}
            >{t(entry.label)}</button>
          ))}
        </div>
        <div className="dsh-invest-chart-trading-actions">
          {accounts.length === 0 ? null : (
            <label className="dsh-invest-chart-trading-account">
              <span>{t('chart.trading.account')}</span>
              <select aria-label={t('chart.trading.account')} value={accountId ?? ''} onChange={(event) => { setAccountId(event.target.value); }}>
                {accounts.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
          )}
          <button type="button" aria-label={t('chart.trading.refresh')} title={t('chart.trading.refresh')} onClick={() => { void load(); }}><RefreshCw size={13} aria-hidden="true" /></button>
          <button type="button" aria-label={t('chart.trading.settings')} title={t('chart.trading.settings')} onClick={onSettings}><SettingsIcon size={14} aria-hidden="true" /></button>
          <button type="button" aria-label={t(open ? 'chart.trading.collapse' : 'chart.trading.expand')} title={t(open ? 'chart.trading.collapse' : 'chart.trading.expand')} data-testid="chart-trading-collapse" onClick={() => { setOpen((value) => !value); }}>
            {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
          </button>
        </div>
      </header>
      {open ? <div className="dsh-invest-chart-trading-body">{body()}</div> : null}
    </section>
  );
}
