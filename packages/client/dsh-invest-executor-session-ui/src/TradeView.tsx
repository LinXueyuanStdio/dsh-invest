import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';

export interface TradeViewProps {
  readonly view: ExecutorSessionView;
  readonly selectedAccountIds?: readonly string[];
}

const EMPTY = '尚未读到';

export function TradeView({ view, selectedAccountIds = [] }: TradeViewProps): ReactElement {
  const portfolio = view.portfolio;
  const slices = selectedAccountIds.length === 0 ? portfolio.byAccount : portfolio.byAccount.filter((slice) => selectedAccountIds.includes(slice.accountId));
  const sum = (values: readonly string[]): string => values.reduce((total, value) => total + (Number(value) || 0), 0).toFixed(2);
  const scopedEquity = selectedAccountIds.length === 0 ? portfolio.equity : sum(slices.map((slice) => slice.equity ?? ''));
  const scopedPnl = selectedAccountIds.length === 0 ? portfolio.unrealizedPnl : sum(slices.map((slice) => slice.unrealizedPnl));
  const scopedExposure = selectedAccountIds.length === 0 ? portfolio.exposure : sum(slices.map((slice) => slice.exposure));
  const openOrders = selectedAccountIds.length === 0 ? portfolio.openOrders : view.orders.filter((order) => selectedAccountIds.includes(order.accountId) && ['new','intent','submitted','ack','partial'].includes(order.status)).length;
  const currencies = [...new Set(slices.flatMap((slice) => slice.currency === null ? [] : [slice.currency]))].join(' · ');
  return (
    <section className="dsh-invest-executor-session-trade" data-trade>
      <div className="dsh-invest-executor-session-kpis">
        <div className="dsh-invest-executor-session-kpi" data-kpi="equity"><span>组合权益</span><strong>{scopedEquity === '' ? EMPTY : scopedEquity}</strong><small>{currencies}</small></div>
        <div className="dsh-invest-executor-session-kpi" data-kpi="pnl"><span>未实现盈亏</span><strong>{scopedPnl === '' ? EMPTY : scopedPnl}</strong><small>{view.positions.length} 个持仓</small></div>
        <div className="dsh-invest-executor-session-kpi" data-kpi="exposure"><span>敞口</span><strong>{scopedExposure === '' ? EMPTY : scopedExposure}</strong><small>按账户原币种</small></div>
        <div className="dsh-invest-executor-session-kpi" data-kpi="open"><span>挂单 · 审批</span><strong>{openOrders} open</strong><small>{portfolio.pendingApprovals} 审批</small></div>
      </div>
      <div className="dsh-invest-executor-session-equity" data-equity-placeholder>
        <header><h3>组合权益曲线</h3><span>与真实成交/权益快照同步</span></header>
        <p className="dsh-invest-executor-session-equity-empty">等待权益序列数据</p>
      </div>
    </section>
  );
}
