import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useState, type ReactElement } from 'react';
import { ComposerDock } from './ComposerDock.tsx';
import { ChatView } from './ChatView.tsx';
import { RecordsView, type RecordFilters } from './RecordsView.tsx';
import { SessionHeader } from './SessionHeader.tsx';
import { TradeView } from './TradeView.tsx';
import { TrajectoryView } from './TrajectoryView.tsx';
import { ViewTabs } from './ViewTabs.tsx';
import type { SessionUiAction, SessionUiState } from './state.ts';
import { buildDockViews, pendingApprovalOf } from './views.tsx';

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
  loadBook?: (venue: string, instrument: string) => Promise<readonly import('dsh-invest-executor-ticket').OrderBookLevel[]>;
}

export function SessionShell(props: SessionShellProps): ReactElement {
  const { view, ui, onUi } = props;
  const [orderFilters, setOrderFilters] = useState<RecordFilters>({});
  const [fillFilters, setFillFilters] = useState<RecordFilters>({});
  const dock = buildDockViews({
    view,
    ui,
    busy: props.busy,
    onDecide: (actionId, outcome) => {
      props.onDecideApproval?.(actionId, outcome);
      onUi({ type: 'approval-decided', actionId });
    },
    loadBook: props.loadBook,
    onSubmitTicket: (call) => {
      props.onSubmitTicket?.(call);
      onUi({ type: 'order-submitted' });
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
      <SessionHeader view={view} ui={ui} onUi={onUi} />
      <div className="dsh-invest-executor-session-tabs-row">
        <ViewTabs active={ui.activeView} chatMode={ui.chatMode} onView={(activeView) => onUi({ type: 'select-view', view: activeView })} onChatMode={(mode) => onUi({ type: 'set-chat-mode', mode })} />
        <div className="dsh-invest-executor-session-tabs-actions">
          <button className="dsh-invest-executor-session-mini" type="button" onClick={props.onPause} disabled={props.onPause === undefined}>暂停</button>
          <button className="dsh-invest-executor-session-mini danger" type="button" onClick={props.onStop} disabled={props.onStop === undefined}>停止</button>
        </div>
      </div>
      <main className="dsh-invest-executor-session-pane" data-session-body>{body}</main>
      <ComposerDock
        executors={view.executors}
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
