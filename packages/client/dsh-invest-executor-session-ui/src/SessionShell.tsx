import type { ActionCall, ExecutorSessionView, PositionView } from 'dsh-invest-executor-api';
import { useState, type ReactElement } from 'react';
import { ComposerDock } from './ComposerDock.tsx';
import { ChatView } from './ChatView.tsx';
import { RecordsView, type RecordFilters } from './RecordsView.tsx';
import { SessionHeader } from './SessionHeader.tsx';
import { TradeView } from './TradeView.tsx';
import { TrajectoryView } from './TrajectoryView.tsx';
import { ViewTabs } from './ViewTabs.tsx';
import type { SessionUiAction, SessionUiState } from './state.ts';
import { buildDockViews, pendingApprovalOf, type TicketSeed } from './views.tsx';

export interface SessionShellProps {
  readonly view: ExecutorSessionView;
  readonly ui: SessionUiState;
  onUi(action: SessionUiAction): void;
  onDecideApproval?(actionId: string, outcome: 'approved' | 'rejected'): void;
  onSubmitTicket?(call: ActionCall): void;
  readonly busy?: boolean;
  readonly now?: () => number;
  onPause?(): void;
  onStop?(): void;
  /** 页面栈里的返回键；局部视图（底页/面板）不传。 */
  onBack?(): void;
  loadBook?: (venue: string, instrument: string) => Promise<readonly import('dsh-invest-executor-ticket').OrderBookLevel[]>;
  pickSymbol?(venue: string, current: string, kind: string): Promise<string | undefined>;
}

export function SessionShell(props: SessionShellProps): ReactElement {
  const { view, ui, onUi } = props;
  const [orderFilters, setOrderFilters] = useState<RecordFilters>({});
  const [fillFilters, setFillFilters] = useState<RecordFilters>({});
  const [ticketSeed, setTicketSeed] = useState<TicketSeed | undefined>(undefined);
  const onPositionAction = (position: PositionView, action: 'close' | 'protect'): void => {
    const qty = Math.abs(Number(position.qty));
    if (!Number.isFinite(qty) || qty <= 0) return;
    const executor = view.executors.find((entry) => entry.executorId === position.executorId);
    const orderAction = view.actions.find((entry) => entry.name === 'order.place'
      && entry.available
      && entry.target.kind === 'executor'
      && entry.target.executorId === position.executorId);
    const reduceOnly = orderAction?.capabilities?.supportsReduceOnly ?? executor?.kind === 'perp';
    onUi({ type: 'select-executor', id: position.executorId });
    onUi({ type: 'select-tab', tab: 'order' });
    setTicketSeed({
      executorId: position.executorId,
      instrument: position.instrument,
      side: Number(position.qty) > 0 ? 'sell' : 'buy',
      type: action === 'close' ? 'market' : 'limit',
      qty: String(qty),
      ...(action === 'protect' && position.mark !== undefined ? { price: position.mark } : {}),
      ...(reduceOnly ? { reduceOnly: true } : {}),
      ...(action === 'protect' ? { tpSlOpen: true } : {}),
      nonce: Date.now(),
    });
  };
  const dock = buildDockViews({
    view,
    ui,
    busy: props.busy,
    onDecide: (actionId, outcome) => {
      props.onDecideApproval?.(actionId, outcome);
      onUi({ type: 'approval-decided', actionId });
    },
    loadBook: props.loadBook,
    ...(props.pickSymbol === undefined ? {} : { pickSymbol: props.pickSymbol }),
    ticketSeed,
    onPositionAction,
    onSubmitTicket: (call) => {
      props.onSubmitTicket?.(call);
      onUi({ type: 'order-submitted' });
      setTicketSeed(undefined);
    },
  });
  const body = ui.activeView === 'chat' ? (
    <ChatView view={view} mode={ui.chatMode} onMode={(mode) => onUi({ type: 'set-chat-mode', mode })} selectedAccountIds={ui.selectedAccountIds} />
  ) : ui.activeView === 'trajectory' ? (
    <TrajectoryView view={view} />
  ) : ui.activeView === 'trade' ? (
    <TradeView view={view} selectedAccountIds={ui.selectedAccountIds} />
  ) : ui.activeView === 'history' ? (
    <RecordsView view={view} kind="orders" filters={orderFilters} onFilters={setOrderFilters} visibleAccountIds={ui.selectedAccountIds} />
  ) : (
    <RecordsView view={view} kind="fills" filters={fillFilters} onFilters={setFillFilters} visibleAccountIds={ui.selectedAccountIds} />
  );
  const dockBody = ui.dockTab === 'order' ? dock.order : ui.dockTab === 'positions' ? dock.positions : dock.orders;
  return (
    <section className="dsh-invest-executor-session" data-session-shell>
      <SessionHeader view={view} ui={ui} onUi={onUi} {...(props.onBack === undefined ? {} : { onBack: props.onBack })}>
        <div className="dsh-invest-executor-session-tabs-row">
          <ViewTabs active={ui.activeView} chatMode={ui.chatMode} onView={(activeView) => onUi({ type: 'select-view', view: activeView })} onChatMode={(mode) => onUi({ type: 'set-chat-mode', mode })} />
          <div className="dsh-invest-executor-session-tabs-actions">
            <button
              className="dsh-invest-executor-session-action-button"
              type="button"
              title={view.status === 'paused' ? '继续执行会话' : '暂停执行会话'}
              aria-label={view.status === 'paused' ? '继续执行会话' : '暂停执行会话'}
              onClick={props.onPause}
              disabled={props.onPause === undefined}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 5v14M15 5v14" /></svg>
              <span>{view.status === 'paused' ? '继续' : '暂停'}</span>
            </button>
            <button
              className="dsh-invest-executor-session-action-button dsh-invest-executor-session-action-danger"
              type="button"
              title="停止执行会话"
              aria-label="停止执行会话"
              onClick={props.onStop}
              disabled={props.onStop === undefined}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5" /></svg>
              <span>停止</span>
            </button>
          </div>
        </div>
      </SessionHeader>
      <main className="dsh-invest-executor-session-body" data-session-body key={ui.activeView}>{body}</main>
      <ComposerDock
        executors={view.executors}
        accounts={view.accounts}
        ui={ui}
        pendingApproval={pendingApprovalOf(view, ui).length > 0}
        onUi={onUi}
        onToggleExecutor={(id) => onUi({ type: 'toggle-executor', id })}
        onAllExecutors={() => onUi({ type: 'select-all-executors' })}
        onClearExecutors={() => onUi({ type: 'clear-all-executors' })}
      >
        {dockBody}
      </ComposerDock>
    </section>
  );
}
