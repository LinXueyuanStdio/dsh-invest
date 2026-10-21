/**
 * 图表底部的交易面板。
 *
 * 它是图表页的常驻区域：标签页跟随图表宽度滚动，右侧是账户选择与设置入口。
 * 没有账户时只显示空态和「连接 Binance」；有账户时读取该账户的余额/持仓，
 * 以及该账户第一条 Run 的当前订单、算法、交易历史。
 *
 * @module dsh-invest/client/components/chart-trading-panel
 */

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Bitcoin, ChevronDown, ChevronUp, RefreshCw, SettingsIcon } from 'lucide-react';
import { accountIdsOfRuns, accountIdOfRun, type AccountSummary, type FundingView, type Strategy, type HoldingView, type TradingAccount, type TradingRun, type TriggerSpec } from '../../shared/trading/index.ts';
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

/** 面板入参。 */
export interface ChartTradingPanelProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  /** 打开设置里的交易账户页。 */
  readonly onConnect: () => void;
  /** 打开设置(通用页)。 */
  readonly onSettings: () => void;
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
export function ChartTradingPanel({ t, api, onConnect, onSettings }: ChartTradingPanelProps): ReactElement {
  const [open, setOpen] = useState(true);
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
    <section className={`dsh-invest-chart-trading${open ? '' : ' is-collapsed'}`} data-testid="chart-trading-panel">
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
