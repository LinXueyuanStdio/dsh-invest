import type { ExecutorView } from 'dsh-invest-executor-api';
import { useId, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { ExecutorPicker } from './ExecutorPicker.tsx';
import type { DockTab, SessionUiAction, SessionUiState } from './state.ts';

export interface ComposerDockProps {
  readonly executors: readonly ExecutorView[];
  readonly ui: SessionUiState;
  readonly pendingApproval: boolean;
  onUi(action: SessionUiAction): void;
  onToggleExecutor(id: string): void;
  onAllExecutors(): void;
  onClearExecutors(): void;
  readonly children?: ReactNode;
}

const TABS: readonly { readonly tab: DockTab; readonly label: string }[] = [
  { tab: 'order', label: '下单' },
  { tab: 'positions', label: '持仓' },
  { tab: 'orders', label: '挂单' },
];

export function ComposerDock(props: ComposerDockProps): ReactElement {
  const { executors, ui, pendingApproval, onUi, children } = props;
  const bodyId = useId();
  function barClick(event: MouseEvent<HTMLDivElement>): void {
    const target = event.target as Element;
    if (target.closest('button, input, label, [data-dock-interactive]') !== null) return;
    onUi({ type: 'toggle-collapse' });
  }
  return (
    <section className="dsh-invest-executor-session-dock" data-dock data-collapsed={ui.collapsed}>
      <div className="dsh-invest-executor-session-dock-body" id={bodyId} data-dock-body><div className="dsh-invest-executor-session-dock-inner">{children}</div></div>
      <div className="dsh-invest-executor-session-dock-bar" data-dock-bar onClick={barClick}>
        <button type="button" data-dock-fold aria-expanded={!ui.collapsed} aria-controls={bodyId} onClick={() => onUi({ type: 'toggle-collapse' })}>
          {ui.collapsed ? '⌄' : '⌃'}
        </button>
        {TABS.map((entry) => (
          <button key={entry.tab} type="button" data-dock-tab={entry.tab} aria-selected={ui.dockTab === entry.tab} onClick={() => onUi({ type: 'select-tab', tab: entry.tab })}>
            {entry.label}
            {entry.tab === 'order' && pendingApproval ? <span data-dock-alert aria-label="有待审批" /> : null}
          </button>
        ))}
        <span data-dock-interactive>
          <ExecutorPicker
            executors={executors}
            selected={ui.selectedExecutorIds}
            onToggle={props.onToggleExecutor}
            onAll={props.onAllExecutors}
            onClear={props.onClearExecutors}
          />
        </span>
      </div>
    </section>
  );
}
