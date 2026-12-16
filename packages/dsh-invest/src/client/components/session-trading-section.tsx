/**
 * 会话面板的「交易」区。
 *
 * 只列当前 agent 会话绑定的执行会话（最近创建的在前）；最新一条给出权益、
 * 未实现盈亏、持仓数与待审批数，其余会话仍可点开。点击进入执行会话整页，
 * 底部入口进交易工作台。快照读不到时保留已读到的行，并给出重试。
 *
 * @module dsh-invest/client/components/session-trading-section
 */

import { useCallback, useMemo, type ReactElement } from 'react';
import { ChevronRight, TrendingUp } from 'lucide-react';
import type { ExecutorSessionSummaryView, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { Translate } from '../i18n.ts';
import type { LocaleSource } from '../locale-source.ts';
import type { InvestDataApi } from '../data-api.ts';
import { NAMESPACE } from '../constants.ts';
import { boundExecutorSessionsOf } from '../executor-session-binding.ts';
import {
  useExecutorSessionList,
  useExecutorSessionView,
  type ExecutorSessionListReader,
  type ExecutorSessionViewReader,
  type ExecutorSessionViewSubscriber,
} from '../executor-session-live.ts';
import { currentInvestService } from '../invest/current.ts';
import { getShell } from '../shell.ts';
import { formatMoney } from '../trading-format.ts';
import {
  sessionIdOfSlot,
  useSessionWorkspaceOfSlot,
  type SessionSlotProps,
} from '../slot-session.ts';
import { useInvestKit } from '../viewkit.ts';
import { openExecutorSession } from './session-binding-chip.tsx';

/** 一条绑定会话最多列出来的行数。 */
const SESSION_ROW_LIMIT = 5;

/** 会话面板席位传下来的额外 owner 值。 */
export interface SessionTradingPanelOwnerProps {
  readonly presentation?: 'docked' | 'overlay';
  readonly dismissOverlay?: () => void;
}

/** 交易区的入参。 */
export interface SessionTradingSectionProps extends SessionSlotProps, SessionTradingPanelOwnerProps {
  /** 数据面（列表推送）。 */
  readonly data?: InvestDataApi;
  readonly localeSource: LocaleSource;
  /** 测试/嵌入的替身；缺省走真实 HTTP、mux 与页面导航。 */
  readonly listSessions?: ExecutorSessionListReader;
  readonly readSessionView?: ExecutorSessionViewReader;
  readonly subscribeSessionView?: ExecutorSessionViewSubscriber;
  readonly openSession?: (executorSessionId: string, title?: string) => void;
  readonly openWorkbench?: () => void;
}

/** 打开交易工作台（投资 tab 的策略页）。 */
export function openTradingWorkbench(): void {
  const shell = getShell();
  if (shell === undefined) return;
  try {
    currentInvestService()?.pages?.setSeat('tab');
  } catch {
    // 没有页面栈时 shell 仍可能挂着一个不需要栈的路径。
  }
  try {
    shell.navigate('strategy');
  } catch {
    // 页面壳不在场时只能留在原处
  }
}

function sessionLabelOf(t: Translate, row: ExecutorSessionSummaryView): string {
  const title = row.title?.trim() ?? '';
  if (title !== '') return title;
  switch (row.mode) {
    case 'paper': return t('trading.mode.paper');
    case 'testnet': return t('trading.mode.testnet');
    case 'live': return t('trading.mode.live');
    case 'backtest': return t('trading.mode.backtest');
    default: return t('sessionBinding.fallback');
  }
}

function modeLabelOf(t: Translate, mode: ExecutorSessionSummaryView['mode']): string | undefined {
  switch (mode) {
    case 'paper': return t('trading.mode.paper');
    case 'testnet': return t('trading.mode.testnet');
    case 'live': return t('trading.mode.live');
    case 'backtest': return t('trading.mode.backtest');
    default: return undefined;
  }
}

function statusLabelOf(t: Translate, status: ExecutorSessionSummaryView['status']): string | undefined {
  switch (status) {
    case 'created': return t('trading.session.status.created');
    case 'running': return t('trading.session.status.running');
    case 'stopped': return t('trading.session.status.stopped');
    case 'failed': return t('trading.session.status.failed');
    default: return undefined;
  }
}

function detailOf(t: Translate, row: ExecutorSessionSummaryView, view: ExecutorSessionView | undefined): string {
  const parts: string[] = [];
  const mode = modeLabelOf(t, row.mode);
  if (mode !== undefined) parts.push(mode);
  const status = statusLabelOf(t, row.status);
  if (status !== undefined) parts.push(status);
  if (view !== undefined && view.portfolio.openOrders > 0) {
    parts.push(`${t('chart.trading.tab.orders')} ${view.portfolio.openOrders}`);
  }
  return parts.join(' · ');
}

function amountOf(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function moneyOf(value: number | undefined, currency: string | undefined): string {
  if (value === undefined) return '—';
  const unit = currency?.trim() ?? '';
  const amount = formatMoney(value, '');
  return unit === '' ? amount : `${amount} ${unit}`;
}

function signedMoneyOf(value: number | undefined, currency: string | undefined): string {
  if (value === undefined) return '—';
  const amount = moneyOf(value, currency);
  return value > 0 ? `+${amount}` : amount;
}

function toneOf(value: number | undefined): 'up' | 'down' | 'flat' {
  if (value === undefined || value === 0) return 'flat';
  return value > 0 ? 'up' : 'down';
}

/** 一行绑定的执行会话。 */
function SessionRow({ t, row, view, onOpen }: {
  readonly t: Translate;
  readonly row: ExecutorSessionSummaryView;
  readonly view: ExecutorSessionView | undefined;
  readonly onOpen: (executorSessionId: string, title?: string) => void;
}): ReactElement {
  const label = sessionLabelOf(t, row);
  const detail = detailOf(t, row, view);
  return (
    <div
      data-testid="session-trading-row"
      data-executor-session-id={row.executorSessionId}
      data-session-panel-row=""
    >
      <button
        type="button"
        data-row-part="body"
        aria-label={t('sessionBinding.open', { title: label })}
        onClick={() => { onOpen(row.executorSessionId, row.title); }}
      >
        <span data-row-part="icon" aria-hidden="true">
          <TrendingUp size={16} strokeWidth={1.8} />
        </span>
        <span data-row-part="lines">
          <span data-row-part="content">{label}</span>
          {detail === '' ? null : <span data-row-part="detail">{detail}</span>}
        </span>
      </button>
    </div>
  );
}

/** 交易区的指标。 */
function Metrics({ t, view }: { readonly t: Translate; readonly view: ExecutorSessionView }): ReactElement {
  const portfolio = view.portfolio;
  const equity = amountOf(portfolio.equity);
  const pnl = amountOf(portfolio.unrealizedPnl);
  return (
    <dl className="dsh-invest-session-trading-metrics">
      <div className="dsh-invest-session-trading-metric" data-testid="session-trading-metric" data-metric="equity">
        <dt>{t('trading.metric.equity')}</dt>
        <dd>{moneyOf(equity, portfolio.currency)}</dd>
      </div>
      <div className="dsh-invest-session-trading-metric" data-testid="session-trading-metric" data-metric="upnl">
        <dt>{t('trading.upnl')}</dt>
        <dd data-tone={toneOf(pnl)}>{signedMoneyOf(pnl, portfolio.currency)}</dd>
      </div>
      <div className="dsh-invest-session-trading-metric" data-testid="session-trading-metric" data-metric="positions">
        <dt>{t('trading.positions')}</dt>
        <dd>{view.positions.length}</dd>
      </div>
      <div className="dsh-invest-session-trading-metric" data-testid="session-trading-metric" data-metric="approvals">
        <dt>{t('activity.approvals')}</dt>
        <dd>{portfolio.pendingApprovals}</dd>
      </div>
    </dl>
  );
}

/** 骨架行；读屏通过伴随的状态文本知道正在读取。 */
function LoadingRows({ label }: { readonly label: string }): ReactElement {
  return (
    <>
      <span role="status" className="dsh-invest-session-trading-sr">{label}</span>
      <div aria-hidden="true">
        {[0, 1].map((index) => (
          <div key={index} className="dsh-invest-session-trading-skeleton-row">
            <span className="dsh-invest-session-trading-skeleton-icon" />
            <span className="dsh-invest-session-trading-skeleton-lines">
              <span className="dsh-invest-session-trading-skeleton-line" />
              <span className="dsh-invest-session-trading-skeleton-line is-short" />
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function RetryNotice({ message, retryLabel, onRetry }: {
  readonly message: string;
  readonly retryLabel: string;
  readonly onRetry: () => void;
}): ReactElement {
  return (
    <div className="dsh-invest-session-trading-notice" role="status">
      <span>{message}</span>
      <button type="button" className="dsh-invest-session-trading-retry" onClick={onRetry}>
        {retryLabel}
      </button>
    </div>
  );
}

function OpenWorkbenchRow({ t, onOpen }: { readonly t: Translate; readonly onOpen: () => void }): ReactElement {
  return (
    <div data-testid="session-trading-open" data-session-panel-row="">
      <button type="button" data-row-part="body" aria-label={t('sessionPanel.trading.openWorkbench')} onClick={onOpen}>
        <span data-row-part="icon" aria-hidden="true">
          <ChevronRight size={16} strokeWidth={1.8} />
        </span>
        <span data-row-part="content">{t('sessionPanel.trading.openWorkbench')}</span>
      </button>
    </div>
  );
}

/**
 * 交易区。没有绑定执行会话时也保留「打开交易工作台」入口。
 * @param props - 会话面、数据面与可替换的导航。
 * @returns 区内容；会话 id 未就绪时返回 null。
 */
export function SessionTradingSection(props: SessionTradingSectionProps): ReactElement | null {
  const kit = useInvestKit(props.localeSource, NAMESPACE);
  const t = kit.t;
  const sessionId = sessionIdOfSlot(props);
  const workspace = useSessionWorkspaceOfSlot(props.useSessions, sessionId);
  const list = useExecutorSessionList({
    ...(props.data === undefined ? {} : { data: props.data }),
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(workspace === undefined ? {} : { workspace }),
    ...(props.listSessions === undefined ? {} : { list: props.listSessions }),
  });
  const bound = useMemo(
    () => boundExecutorSessionsOf(list.rows, sessionId),
    [list.rows, sessionId],
  );
  const primary = bound[0];
  const view = useExecutorSessionView({
    ...(primary === undefined ? {} : { sessionId: primary.executorSessionId }),
    ...(props.readSessionView === undefined ? {} : { read: props.readSessionView }),
    ...(props.subscribeSessionView === undefined ? {} : { subscribe: props.subscribeSessionView }),
  });
  const open = props.openSession ?? openExecutorSession;
  const workbench = props.openWorkbench ?? openTradingWorkbench;
  const dismissOverlay = props.dismissOverlay;
  const openSession = useCallback((executorSessionId: string, title?: string): void => {
    open(executorSessionId, title);
    dismissOverlay?.();
  }, [dismissOverlay, open]);
  const openWorkbench = useCallback((): void => {
    workbench();
    dismissOverlay?.();
  }, [dismissOverlay, workbench]);
  if (sessionId === undefined) return null;
  const rows = bound.slice(0, SESSION_ROW_LIMIT);
  const viewReady = view.status === 'ready';
  const viewLoading = view.status === 'loading' || (view.status === 'idle' && primary !== undefined);
  return (
    <div className="dsh-invest-session-trading" data-testid="session-trading-panel">
      {list.status === 'loading' && rows.length === 0
        ? <LoadingRows label={t('sessionPanel.trading.loading')} />
        : null}
      {list.status === 'error' && rows.length === 0
        ? <RetryNotice message={t('sessionPanel.trading.error')} retryLabel={t('sessionPanel.trading.retry')} onRetry={list.retry} />
        : null}
      {list.status === 'ready' && rows.length === 0
        ? <div className="dsh-invest-session-trading-empty" role="status">{t('sessionPanel.trading.empty')}</div>
        : null}
      {rows.map((row, index) => (
        <div key={row.executorSessionId}>
          <SessionRow t={t} row={row} view={index === 0 && viewReady ? view.view : undefined} onOpen={openSession} />
          {index === 0 && view.stale
            ? <RetryNotice message={t('sessionPanel.trading.viewError')} retryLabel={t('sessionPanel.trading.retry')} onRetry={view.retry} />
            : null}
          {index === 0 && viewReady && view.view !== undefined
            ? <Metrics t={t} view={view.view} />
            : null}
          {index === 0 && viewLoading
            ? <LoadingRows label={t('sessionPanel.trading.viewLoading')} />
            : null}
          {index === 0 && view.status === 'error'
            ? <RetryNotice message={t('sessionPanel.trading.viewError')} retryLabel={t('sessionPanel.trading.retry')} onRetry={view.retry} />
            : null}
        </div>
      ))}
      <OpenWorkbenchRow t={t} onOpen={openWorkbench} />
    </div>
  );
}
