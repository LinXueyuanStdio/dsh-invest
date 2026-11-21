import type { AccountView, ExecutorView } from 'dsh-invest-executor-api';
import { useId, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { ExecutorPicker } from './ExecutorPicker.tsx';
import { LOCAL_TRANSLATE, type Translate } from './i18n.ts';
import type { DockTab, SessionUiAction, SessionUiState } from './state.ts';

export interface ComposerDockProps {
  readonly t?: Translate;
  readonly executors: readonly ExecutorView[];
  readonly accounts?: readonly AccountView[];
  readonly ui: SessionUiState;
  readonly pendingApproval: boolean;
  onUi(action: SessionUiAction): void;
  onToggleExecutor(id: string): void;
  onAllExecutors(): void;
  onClearExecutors(): void;
  readonly children?: ReactNode;
}

const TABS: readonly { readonly tab: DockTab; readonly label: string }[] = [
  { tab: 'order', label: 'executor.dock.order' },
  { tab: 'positions', label: 'executor.dock.positions' },
  { tab: 'orders', label: 'executor.dock.orders' },
];

export function ComposerDock(props: ComposerDockProps): ReactElement {
  const { t = LOCAL_TRANSLATE, executors, accounts = [], ui, pendingApproval, onUi, children } = props;
  const bodyId = useId();
  const tabId = (tab: DockTab): string => `${bodyId}-tab-${tab}`;
  function barClick(event: MouseEvent<HTMLDivElement>): void {
    const target = event.target as Element;
    if (target.closest('button, input, label, [data-dock-interactive]') !== null) return;
    onUi({ type: 'toggle-collapse' });
  }
  return (
    <section className="dsh-invest-executor-session-dock" data-dock data-collapsed={ui.collapsed} aria-label={t('executor.dock.panel')}>
      <div
        className="dsh-invest-executor-session-dock-body"
        id={bodyId}
        data-dock-body
        role="tabpanel"
        aria-labelledby={tabId(ui.dockTab)}
        {...(ui.collapsed ? { inert: '' } : {})}
      >
        <div className="dsh-invest-executor-session-dock-inner">{children}</div>
      </div>
      <div className="dsh-invest-executor-session-dock-bar" data-dock-bar onClick={barClick}>
        <button
          className="dsh-invest-executor-session-dock-fold"
          type="button"
          data-dock-fold
          aria-expanded={!ui.collapsed}
          aria-controls={bodyId}
          aria-label={ui.collapsed ? t('executor.dock.expand') : t('executor.dock.collapse')}
          title={ui.collapsed ? t('executor.dock.expand') : t('executor.dock.collapse')}
          onClick={() => onUi({ type: 'toggle-collapse' })}
        >
          <svg className="dsh-invest-executor-session-dock-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m6 15 6-6 6 6" />
          </svg>
        </button>
        <div className="dsh-invest-executor-session-dock-tabs" role="tablist" aria-label={t('executor.dock.tabs')}>
          {TABS.map((entry) => (
            <button
              key={entry.tab}
              type="button"
              role="tab"
              id={tabId(entry.tab)}
              aria-selected={ui.dockTab === entry.tab}
              aria-controls={bodyId}
              data-dock-tab={entry.tab}
              onClick={() => onUi({ type: 'select-tab', tab: entry.tab })}
            >
              <span>{t(entry.label)}</span>
              {entry.tab === 'order' && pendingApproval
                ? <span className="dsh-invest-executor-session-dock-dot" data-dock-alert aria-hidden="true" />
                : null}
            </button>
          ))}
        </div>
        <span className="dsh-invest-executor-session-dock-executor" data-dock-interactive>
          <ExecutorPicker
            t={t}
            executors={executors}
            accounts={accounts}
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
