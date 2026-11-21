import type { ExecutorSessionView, PortfolioSlice } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import { executorLabel, executorName } from './labels.ts';

export interface TradeViewProps {
  readonly view: ExecutorSessionView;
  readonly selectedAccountIds?: readonly string[];
}

const EMPTY = '尚未读到';

function numeric(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function money(value: number | undefined): string {
  return value === undefined ? EMPTY : value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function sumOf(slices: readonly PortfolioSlice[], pick: (slice: PortfolioSlice) => string | null): string {
  const values = slices.map((slice) => numeric(pick(slice)));
  if (values.every((value) => value === undefined)) return '';
  return values.reduce<number>((sum, value) => sum + (value ?? 0), 0).toFixed(2);
}

export function TradeView({ view, selectedAccountIds = [] }: TradeViewProps): ReactElement {
  const portfolio = view.portfolio;
  const slices = selectedAccountIds.length === 0 ? portfolio.byAccount : portfolio.byAccount.filter((slice) => selectedAccountIds.includes(slice.accountId));
  const scopedEquity = selectedAccountIds.length === 0 ? portfolio.equity : sumOf(slices, (slice) => slice.equity);
  const scopedPnl = selectedAccountIds.length === 0 ? portfolio.unrealizedPnl : sumOf(slices, (slice) => slice.unrealizedPnl);
  const scopedExposure = selectedAccountIds.length === 0 ? portfolio.exposure : sumOf(slices, (slice) => slice.exposure);
  const openOrders = selectedAccountIds.length === 0 ? portfolio.openOrders : view.orders.filter((order) => selectedAccountIds.includes(order.accountId) && ['new', 'intent', 'submitted', 'ack', 'partial'].includes(order.status)).length;
  const currencies = [...new Set(slices.flatMap((slice) => slice.currency === null ? [] : [slice.currency]))].join(' · ');
  const pnlNumber = numeric(scopedPnl);
  return (
    <section className="dsh-invest-executor-session-pane dsh-invest-executor-session-trade" data-trade>
      <div className="dsh-invest-executor-session-trade-kpis">
        <div className="dsh-invest-executor-session-trade-kpi" data-kpi="equity">
          <span>组合权益</span><strong>{scopedEquity === '' ? EMPTY : scopedEquity}</strong><small>{currencies === '' ? '账户原币种' : currencies}</small>
        </div>
        <div className="dsh-invest-executor-session-trade-kpi" data-kpi="pnl">
          <span>未实现盈亏</span>
          <strong className={pnlNumber !== undefined && pnlNumber < 0 ? 'dsh-invest-executor-session-trade-down' : 'dsh-invest-executor-session-trade-up'}>
            {scopedPnl === '' ? EMPTY : scopedPnl}
          </strong>
          <small>{view.positions.length} 个持仓</small>
        </div>
        <div className="dsh-invest-executor-session-trade-kpi" data-kpi="exposure">
          <span>敞口</span><strong>{scopedExposure === '' ? EMPTY : scopedExposure}</strong><small>按账户原币种合计</small>
        </div>
        <div className="dsh-invest-executor-session-trade-kpi" data-kpi="open">
          <span>挂单 · 审批</span>
          <strong>{openOrders} 笔挂单</strong>
          <small>{portfolio.pendingApprovals} 项待审批</small>
        </div>
      </div>
      <div className="dsh-invest-executor-session-equity" data-equity-placeholder>
        <header>
          <h3>组合权益曲线</h3>
          <span>与真实成交、权益快照同步</span>
        </header>
        <div className="dsh-invest-executor-session-equity-empty">
          <b>等待权益序列数据</b>
          <span>执行会话产生权益快照后，这里会画出曲线；现在不画占位线。</span>
        </div>
      </div>
      <div className="dsh-invest-executor-session-account-ledger">
        <div className="dsh-invest-executor-session-account-ledger-head">
          <b>账户权益</b>
          <span>筛选账户后同步变化</span>
        </div>
        {slices.length === 0 ? (
          <p className="dsh-invest-executor-session-account-empty">当前筛选下没有账户。</p>
        ) : slices.map((slice) => {
          const executor = view.executors.find((entry) => entry.executorId === slice.executorId);
          const pnl = numeric(slice.unrealizedPnl);
          return (
            <div key={`${slice.executorId}-${slice.accountId}`} className="dsh-invest-executor-session-account-slice" data-account-slice>
              <span className="dsh-invest-executor-session-account-slice-main">
                <b>{executor === undefined ? executorName(slice.executorId) : executorLabel(executor)}</b>
                <span>{slice.accountId} · {slice.currency ?? '币种未知'}</span>
              </span>
              <span className="dsh-invest-executor-session-account-slice-cell"><small>权益</small>{money(numeric(slice.equity))}</span>
              <span className={pnl !== undefined && pnl < 0 ? 'dsh-invest-executor-session-account-slice-cell dsh-invest-executor-session-trade-down' : 'dsh-invest-executor-session-account-slice-cell dsh-invest-executor-session-trade-up'}>
                <small>未实现盈亏</small>{slice.unrealizedPnl === '' ? EMPTY : slice.unrealizedPnl}
              </span>
              <span className="dsh-invest-executor-session-account-slice-cell"><small>敞口</small>{slice.exposure === '' ? EMPTY : slice.exposure}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
