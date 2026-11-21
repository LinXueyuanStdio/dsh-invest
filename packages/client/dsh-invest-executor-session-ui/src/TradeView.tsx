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
      <div className="dsh-invest-executor-session-kpis">
        <div className="dsh-invest-executor-session-kpi" data-kpi="equity"><span>组合权益</span><strong>{portfolio.equity === '' ? EMPTY : portfolio.equity}</strong><small>{currencies}</small></div>
        <div className="dsh-invest-executor-session-kpi" data-kpi="pnl"><span>未实现盈亏</span><strong>{portfolio.unrealizedPnl === '' ? EMPTY : portfolio.unrealizedPnl}</strong><small>{view.positions.length} 个持仓</small></div>
        <div className="dsh-invest-executor-session-kpi" data-kpi="exposure"><span>敞口</span><strong>{portfolio.exposure === '' ? EMPTY : portfolio.exposure}</strong><small>按账户原币种</small></div>
        <div className="dsh-invest-executor-session-kpi" data-kpi="open"><span>挂单 · 审批</span><strong>{portfolio.openOrders} open</strong><small>{portfolio.pendingApprovals} 审批</small></div>
      </div>
      <div className="dsh-invest-executor-session-equity" data-equity-placeholder>
        <header><h3>组合权益曲线</h3><span>与真实成交/权益快照同步</span></header>
        <p className="dsh-invest-executor-session-equity-empty">等待权益序列数据</p>
      </div>
    </section>
  );
}
