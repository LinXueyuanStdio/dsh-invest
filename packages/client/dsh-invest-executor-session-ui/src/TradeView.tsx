import type { ExecutorSessionView, PortfolioSlice } from 'dsh-invest-executor-api';
import type { ReactElement, ReactNode } from 'react';
import { LOCAL_TRANSLATE, dateLocale, money, type Translate } from './i18n.ts';
import { AccountLedger } from './AccountLedger.tsx';
import { numeric, type TradeAccountStat } from './account-ledger.ts';

export type { TradeAccountStat } from './account-ledger.ts';

export interface TradeViewProps {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
  readonly selectedAccountIds?: readonly string[];
  /** 宿主读到的账户汇总（权益/盈亏/持仓市值/现金）；旧详情页的统计卡口径。 */
  readonly tradeStats?: Readonly<Record<string, TradeAccountStat>>;
  /** 账户市值曲线卡；由宿主提供（曲线留在 core，本包只给它一个位置）。 */
  readonly equityCard?: ReactNode;
  readonly automationCard?: ReactNode;
  onDownloadTransactions?(): void;
  onDownloadPositions?(): void;
  /** 插件挂进「交易详情」的扩展区块，跟内置账本共用同一个滚动容器。 */
  readonly sections?: ReactNode;
}

function signedAmount(t: Translate, value: number): string {
  return `${value > 0 ? '+' : ''}${money(t, value)}`;
}

function signedPercent(value: number): string {
  const magnitude = `${Math.abs(value).toFixed(2)}%`;
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${magnitude}`;
}

function percentText(value: number): string {
  return `${Math.abs(value).toFixed(2)}%`;
}

/** 选中的账户只有币种相同才可以直接相加。 */
export function comparableSlices(slices: readonly Pick<PortfolioSlice, 'currency'>[]): boolean {
  return slices.length === 1 || (slices.length > 1 && slices.every((slice) =>
    !!slice.currency && slice.currency === slices[0]?.currency));
}

function sumOf(slices: readonly PortfolioSlice[], pick: (slice: PortfolioSlice) => string | null): number | undefined {
  let sum = 0;
  for (const slice of slices) {
    const value = numeric(pick(slice));
    if (value === undefined) return undefined;
    sum += value;
  }
  return sum;
}

export function TradeView({ t = LOCAL_TRANSLATE, view, selectedAccountIds = [], tradeStats, equityCard, automationCard, onDownloadTransactions, onDownloadPositions, sections }: TradeViewProps): ReactElement {
  const portfolio = view.portfolio;
  const slices = selectedAccountIds.length === 0 ? portfolio.byAccount : portfolio.byAccount.filter((slice) => selectedAccountIds.includes(slice.accountId));
  const comparable = comparableSlices(slices);
  const currencies = [...new Set(slices.flatMap((slice) => slice.currency === null ? [] : [slice.currency]))].join(' · ');
  const stats = slices.flatMap((slice) => tradeStats?.[slice.accountId] ?? []);
  const complete = comparable && stats.length === slices.length;
  const startingEquity = complete && stats.every((stat) => stat.startingEquity !== undefined)
    ? stats.reduce((sum, stat) => sum + (stat.startingEquity ?? 0), 0)
    : undefined;
  const valueOf = (pick: (stat: TradeAccountStat) => number, fallback: (slice: PortfolioSlice) => string | null) =>
    !comparable ? undefined : complete ? stats.reduce((sum, stat) => sum + pick(stat), 0) : sumOf(slices, fallback);
  const equityValue = valueOf((stat) => stat.equity, (slice) => slice.equity);
  const pnlValue = valueOf((stat) => stat.pnl, (slice) => slice.unrealizedPnl);
  const positionsValue = valueOf((stat) => stat.positionsValue, (slice) => slice.exposure);
  const returnPct = pnlValue === undefined
    ? undefined
    : startingEquity !== undefined && startingEquity !== 0
      ? (pnlValue / startingEquity) * 100
      : equityValue !== undefined && equityValue !== 0
        ? (pnlValue / equityValue) * 100
        : undefined;
  const exposurePct = positionsValue === undefined || equityValue === undefined || equityValue === 0
    ? undefined
    : (positionsValue / equityValue) * 100;
  const pnlTone = pnlValue === undefined || pnlValue === 0 ? 'flat' : pnlValue < 0 ? 'down' : 'up';
  const openCount = portfolio.openOrders + portfolio.pendingApprovals;
  const metrics = [
    {
      key: 'equity',
      label: t('executor.trade.equity'),
      value: equityValue === undefined ? t('executor.unread') : money(t, equityValue),
      sub: startingEquity === undefined
        ? (currencies === '' ? t('executor.trade.currency.native') : currencies)
        : t('executor.trade.equitySub', { value: [money(t, startingEquity), currencies].filter(Boolean).join(' ') }),
      tone: 'flat',
    },
    {
      key: 'pnl',
      label: t('executor.trade.pnl'),
      value: pnlValue === undefined ? t('executor.unread') : signedAmount(t, pnlValue),
      sub: returnPct === undefined
        ? t('executor.trade.positionCount', { count: view.positions.length })
        : t('executor.trade.pnlSub', { value: signedPercent(returnPct) }),
      tone: pnlTone,
    },
    {
      key: 'positions',
      label: t('executor.trade.positions'),
      value: positionsValue === undefined ? t('executor.unread') : money(t, positionsValue),
      sub: t('executor.trade.positionsSub', { value: exposurePct === undefined ? t('executor.dash') : percentText(exposurePct) }),
      tone: 'flat',
    },
    {
      key: 'open',
      label: t('executor.trade.open'),
      value: String(openCount),
      sub: t('executor.trade.openSub', { orders: portfolio.openOrders, approvals: portfolio.pendingApprovals }),
      tone: portfolio.pendingApprovals > 0 ? 'warn' : 'flat',
    },
  ];
  return (
    <section className="dsh-invest-executor-session-pane dsh-invest-executor-session-trade" data-trade>
      <div className="dsh-invest-executor-session-trade-overview">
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
        <dl className="dsh-invest-executor-session-trade-kpis">
          {metrics.map((metric) => (
            <div key={metric.key} className="dsh-invest-executor-session-trade-kpi" data-kpi={metric.key} data-tone={metric.tone}>
              <dt className="dsh-invest-executor-session-trade-kpi-label">{metric.label}</dt>
              <dd className="dsh-invest-executor-session-trade-kpi-value">{metric.value}</dd>
              <dd className="dsh-invest-executor-session-trade-kpi-sub">{metric.sub}</dd>
            </div>
          ))}
        </dl>
      </div>
      {automationCard}
      {sections}
      <AccountLedger
        t={t}
        view={view}
        slices={slices}
        {...(tradeStats === undefined ? {} : { tradeStats })}
        {...(onDownloadTransactions === undefined ? {} : { onDownloadTransactions })}
        {...(onDownloadPositions === undefined ? {} : { onDownloadPositions })}
      />
      {(view.subscriptions ?? []).length === 0 ? null : (
        <div className="dsh-invest-executor-session-account-ledger" data-subscriptions>
          <div className="dsh-invest-executor-session-account-ledger-head">
            <b>{t('executor.trade.subscriptions')}</b>
          </div>
          {view.subscriptions.map((subscription) => {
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
      )}
    </section>
  );
}
