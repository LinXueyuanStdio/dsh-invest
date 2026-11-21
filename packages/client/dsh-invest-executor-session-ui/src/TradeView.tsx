import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';

export interface TradeViewProps {
  readonly view: ExecutorSessionView;
}

const EMPTY = '尚未读到';

export function TradeView({ view }: TradeViewProps): ReactElement {
  const portfolio = view.portfolio;
  const currencies = [...new Set(portfolio.byAccount.flatMap((slice) => slice.currency === null ? [] : [slice.currency]))].join(' · ');
  return (
    <section className="dsh-invest-executor-session-trade" data-trade>
      <div data-kpi="equity"><span>组合权益</span><strong>{portfolio.equity === '' ? EMPTY : portfolio.equity}</strong><small>{currencies}</small></div>
      <div data-kpi="pnl"><span>未实现盈亏</span><strong>{portfolio.unrealizedPnl === '' ? EMPTY : portfolio.unrealizedPnl}</strong></div>
      <div data-kpi="exposure"><span>敞口</span><strong>{portfolio.exposure === '' ? EMPTY : portfolio.exposure}</strong></div>
      <div data-kpi="open"><span>挂单 · 审批</span><strong>{portfolio.openOrders} · {portfolio.pendingApprovals}</strong></div>
      <div data-equity-placeholder>权益曲线（等待数据）</div>
    </section>
  );
}
