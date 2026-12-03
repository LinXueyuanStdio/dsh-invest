import type { ExecutorSessionView, PortfolioSlice } from 'dsh-invest-executor-api';
import type { ReactElement, ReactNode } from 'react';
import { LOCAL_TRANSLATE, dateLocale, money, type Translate } from './i18n.ts';
import { executorLabel, executorName } from './labels.ts';

/** 每个账户由宿主读到的账户汇总；缺失时回退到 view 里的投影。 */
export interface TradeAccountStat {
  readonly equity: number;
  readonly pnl: number;
  readonly dayPnl: number;
  readonly positionsValue: number;
  readonly startingEquity?: number;
}

export interface TradeViewProps {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
  readonly selectedAccountIds?: readonly string[];
  /** 宿主读到的账户汇总（权益/盈亏/持仓市值）；旧详情页的统计卡口径。 */
  readonly tradeStats?: Readonly<Record<string, TradeAccountStat>>;
  /** 账户市值曲线卡；由宿主提供（Vela 留在 core，本包只给它一个位置）。 */
  readonly equityCard?: ReactNode;
  onDownloadTransactions?(): void;
  onDownloadPositions?(): void;
  /** 插件挂进「交易详情」的扩展区块，跟内置账本共用同一个滚动容器。 */
  readonly sections?: ReactNode;
}

function signedAmount(t: Translate, value: number): string {
  return `${value > 0 ? '+' : ''}${money(t, value)}`;
}

function percentOf(value: number, signed = false): string {
  const magnitude = `${Math.abs(value).toFixed(2)}%`;
  return signed ? `${value > 0 ? '+' : value < 0 ? '-' : ''}${magnitude}` : magnitude;
}

function WalletGlyph(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6.5A2.5 2.5 0 0 1 4 16.5z" />
      <path d="M4 8h14" />
      <circle cx="16.5" cy="13.5" r="1" />
    </svg>
  );
}

function TrendGlyph(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="m4 16 5-5 4 3 7-7" />
      <path d="M15 7h5v5" />
    </svg>
  );
}

function CalendarGlyph(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="4" y="5.5" width="16" height="14" rx="2" />
      <path d="M4 10h16M8 3.5v4M16 3.5v4" />
    </svg>
  );
}

function GaugeGlyph(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="m12 17 4-4" />
      <circle cx="12" cy="17" r="1.2" />
    </svg>
  );
}

function numeric(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function sumOf(slices: readonly PortfolioSlice[], pick: (slice: PortfolioSlice) => string | null): string {
  const values = slices.map((slice) => numeric(pick(slice)));
  if (values.every((value) => value === undefined)) return '';
  return values.reduce<number>((sum, value) => sum + (value ?? 0), 0).toFixed(2);
}

export function TradeView({ t = LOCAL_TRANSLATE, view, selectedAccountIds = [], tradeStats, equityCard, onDownloadTransactions, onDownloadPositions, sections }: TradeViewProps): ReactElement {
  const portfolio = view.portfolio;
  const slices = selectedAccountIds.length === 0 ? portfolio.byAccount : portfolio.byAccount.filter((slice) => selectedAccountIds.includes(slice.accountId));
  const scopedEquity = selectedAccountIds.length === 0 ? portfolio.equity : sumOf(slices, (slice) => slice.equity);
  const scopedPnl = selectedAccountIds.length === 0 ? portfolio.unrealizedPnl : sumOf(slices, (slice) => slice.unrealizedPnl);
  const scopedExposure = selectedAccountIds.length === 0 ? portfolio.exposure : sumOf(slices, (slice) => slice.exposure);
  const currencies = [...new Set(slices.flatMap((slice) => slice.currency === null ? [] : [slice.currency]))].join(' · ');
  /* 账户汇总优先:view 的 unrealizedPnl/exposure 在没有持仓时是空串,卡片会显示「尚未读到」;
     汇总里同一时刻是 0。缺失汇总(旧 host/读取失败)时仍回退 view。 */
  const statEntries = Object.entries(tradeStats ?? {}).filter(([accountId]) => selectedAccountIds.length === 0 || selectedAccountIds.includes(accountId));
  const statTotals = statEntries.length === 0 ? undefined : statEntries.reduce((total, [, stat]) => ({
    equity: total.equity + stat.equity,
    pnl: total.pnl + stat.pnl,
    dayPnl: total.dayPnl + stat.dayPnl,
    positionsValue: total.positionsValue + stat.positionsValue,
  }), { equity: 0, pnl: 0, dayPnl: 0, positionsValue: 0 });
  const pnlNumber = statTotals === undefined ? numeric(scopedPnl) : statTotals.pnl;
  const startingValues = statEntries.map(([, stat]) => stat.startingEquity);
  const startingEquity = startingValues.length > 0 && startingValues.every((value) => value !== undefined)
    ? startingValues.reduce((sum, value) => sum + (value ?? 0), 0)
    : undefined;
  const returnPct = statTotals !== undefined && startingEquity !== undefined && startingEquity !== 0
    ? (statTotals.pnl / startingEquity) * 100
    : undefined;
  const dayPct = statTotals !== undefined && statTotals.equity - statTotals.dayPnl !== 0
    ? (statTotals.dayPnl / (statTotals.equity - statTotals.dayPnl)) * 100
    : undefined;
  const exposurePct = statTotals !== undefined && statTotals.equity !== 0
    ? (statTotals.positionsValue / statTotals.equity) * 100
    : undefined;
  const equityTone = 'flat';
  const pnlTone = pnlNumber === undefined || pnlNumber === 0 ? 'flat' : pnlNumber < 0 ? 'down' : 'up';
  const dayTone = statTotals === undefined || statTotals.dayPnl === 0 ? 'flat' : statTotals.dayPnl < 0 ? 'down' : 'up';
  const cards = [
    {
      key: 'equity',
      label: t('executor.trade.equity'),
      value: statTotals === undefined ? (scopedEquity === '' ? t('executor.unread') : scopedEquity) : money(t, statTotals.equity),
      sub: startingEquity === undefined
        ? (currencies === '' ? t('executor.trade.currency.native') : currencies)
        : t('executor.trade.equitySub', { value: money(t, startingEquity) }),
      tone: equityTone,
      icon: <WalletGlyph />,
    },
    {
      key: 'pnl',
      label: t('executor.trade.pnl'),
      value: statTotals === undefined ? (scopedPnl === '' ? t('executor.unread') : scopedPnl) : signedAmount(t, statTotals.pnl),
      sub: returnPct === undefined
        ? t('executor.trade.positionCount', { count: view.positions.length })
        : t('executor.trade.pnlSub', { value: percentOf(returnPct, true) }),
      tone: pnlTone,
      icon: <TrendGlyph />,
    },
    {
      key: 'dayPnl',
      label: t('executor.trade.dayPnl'),
      value: statTotals === undefined ? t('executor.unread') : signedAmount(t, statTotals.dayPnl),
      sub: dayPct === undefined ? t('executor.unread') : t('executor.trade.dayPnlSub', { value: percentOf(dayPct, true) }),
      tone: dayTone,
      icon: <CalendarGlyph />,
    },
    {
      key: 'exposure',
      label: t('executor.trade.exposure'),
      value: statTotals === undefined
        ? (scopedExposure === '' ? t('executor.unread') : scopedExposure)
        : exposurePct === undefined ? t('executor.unread') : percentOf(exposurePct),
      sub: statTotals === undefined
        ? t('executor.trade.exposureSub')
        : t('executor.trade.positionsValueSub', { value: money(t, statTotals.positionsValue) }),
      tone: 'flat',
      icon: <GaugeGlyph />,
    },
  ];
  return (
    <section className="dsh-invest-executor-session-pane dsh-invest-executor-session-trade" data-trade>
      {onDownloadTransactions === undefined && onDownloadPositions === undefined ? null : (
        <div className="dsh-invest-executor-session-trade-exports" data-trade-exports>
          {onDownloadTransactions === undefined ? null : (
            <button type="button" data-trade-download="transactions" onClick={onDownloadTransactions}>{t('executor.trade.downloadTransactions')}</button>
          )}
          {onDownloadPositions === undefined ? null : (
            <button type="button" data-trade-download="positions" onClick={onDownloadPositions}>{t('executor.trade.downloadPositions')}</button>
          )}
        </div>
      )}
      {/*
        * 旧详情页的四张统计卡:权益(起始权益)、盈亏(收益率)、今日盈亏(当日)、敞口(持仓市值)。
        * 数字走账户汇总;汇总缺席时回退 view。图标只做语义提示,颜色跟涨跌走。
        */}
      <div className="dsh-invest-executor-session-trade-kpis">
        {cards.map((card) => (
          <div key={card.key} className="dsh-invest-executor-session-trade-kpi" data-kpi={card.key} data-tone={card.tone}>
            <div className="dsh-invest-executor-session-trade-kpi-head">
              <span className="dsh-invest-executor-session-trade-kpi-icon" aria-hidden="true">{card.icon}</span>
              <span className="dsh-invest-executor-session-trade-kpi-label">{card.label}</span>
            </div>
            <strong className="dsh-invest-executor-session-trade-kpi-value">{card.value}</strong>
            <span className="dsh-invest-executor-session-trade-kpi-sub">{card.sub}</span>
          </div>
        ))}
      </div>
      {equityCard ?? (
        <div className="dsh-invest-executor-session-equity" data-equity-placeholder>
          <header>
            <h3>{t('executor.trade.equityCurve')}</h3>
            <span>{t('executor.trade.equityCurveSub')}</span>
          </header>
          <div className="dsh-invest-executor-session-equity-empty">
            <b>{t('executor.trade.equityEmptyTitle')}</b>
            <span>{t('executor.trade.equityEmptyBody')}</span>
          </div>
        </div>
      )}
      <div className="dsh-invest-executor-session-account-ledger">
        <div className="dsh-invest-executor-session-account-ledger-head">
          <b>{t('executor.trade.accountLedger')}</b>
          <span>{t('executor.trade.accountLedgerSub')}</span>
        </div>
        {slices.length === 0 ? (
          <p className="dsh-invest-executor-session-account-empty">{t('executor.trade.accountEmpty')}</p>
        ) : slices.map((slice) => {
          const executor = view.executors.find((entry) => entry.executorId === slice.executorId);
          const pnl = numeric(slice.unrealizedPnl);
          return (
            <div key={`${slice.executorId}-${slice.accountId}`} className="dsh-invest-executor-session-account-slice" data-account-slice>
              <span className="dsh-invest-executor-session-account-slice-main">
                <b>{executor === undefined ? executorName(slice.executorId) : executorLabel(t, executor)}</b>
                <span>{slice.mode === 'paper' ? t('executor.mode.paper') : slice.accountId} · {slice.currency ?? t('executor.currency.unknown')}</span>
              </span>
              <span className="dsh-invest-executor-session-account-slice-cell"><small>{t('executor.trade.accountEquity')}</small>{money(t, numeric(slice.equity))}</span>
              <span className={pnl === undefined || pnl === 0 ? 'dsh-invest-executor-session-account-slice-cell' : pnl < 0 ? 'dsh-invest-executor-session-account-slice-cell dsh-invest-executor-session-trade-down' : 'dsh-invest-executor-session-account-slice-cell dsh-invest-executor-session-trade-up'}>
                <small>{t('executor.trade.accountPnl')}</small>{slice.unrealizedPnl === '' ? t('executor.dash') : slice.unrealizedPnl}
              </span>
              <span className="dsh-invest-executor-session-account-slice-cell"><small>{t('executor.trade.accountExposure')}</small>{slice.exposure === '' ? t('executor.dash') : slice.exposure}</span>
            </div>
          );
        })}
      </div>
      <div className="dsh-invest-executor-session-account-ledger" data-subscriptions>
        <div className="dsh-invest-executor-session-account-ledger-head">
          <b>{t('executor.trade.subscriptions')}</b>
          <span>{t('executor.trade.subscriptionsSub')}</span>
        </div>
        {(view.subscriptions ?? []).length === 0 ? (
          <p className="dsh-invest-executor-session-account-empty">{t('executor.trade.subscriptionsEmpty')}</p>
        ) : view.subscriptions.map((subscription) => {
          const last = [...(view.injects ?? [])].reverse().find((entry) => entry.subscriptionId === subscription.subscriptionId);
          return (
            <div key={subscription.subscriptionId} className="dsh-invest-executor-session-account-slice" data-subscription data-status={subscription.status}>
              <span className="dsh-invest-executor-session-account-slice-main">
                <b>{subscription.kind}</b>
                <span>{typeof subscription.key === 'string' ? subscription.key : JSON.stringify(subscription.key)}</span>
              </span>
              <span className="dsh-invest-executor-session-account-slice-cell"><small>{t('executor.trade.subscriptionAgent')}</small>{subscription.agentSessionId}</span>
              <span className="dsh-invest-executor-session-account-slice-cell"><small>{t('executor.trade.subscriptionSince')}</small>{new Date(subscription.openedAt ?? subscription.requestedAt).toLocaleTimeString(dateLocale(t), { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
              <span className="dsh-invest-executor-session-account-slice-cell"><small>{t('executor.trade.subscriptionLast')}</small>{last === undefined ? t('executor.dash') : last.status}</span>
            </div>
          );
        })}
      </div>
      {sections}
    </section>
  );
}
