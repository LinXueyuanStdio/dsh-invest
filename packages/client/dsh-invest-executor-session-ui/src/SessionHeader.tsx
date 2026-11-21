import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { AccountView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useState, type ReactElement } from 'react';
import type { SessionUiAction, SessionUiState } from './state.ts';

export interface AccountFilterProps {
  readonly accounts: readonly AccountView[];
  readonly selected: readonly string[];
  onToggle(id: string): void;
  onAll(): void;
}

export function AccountFilter({ accounts, selected, onToggle, onAll }: AccountFilterProps): ReactElement {
  const [open, setOpen] = useState(false);
  if (accounts.length === 0) return <span className="dsh-invest-executor-session-accounts" data-account-empty>暂无账户</span>;
  const dots = accounts.map((account) => (
    <span key={account.accountId} data-account-dot data-selected={selected.includes(account.accountId)} aria-hidden="true" />
  ));
  return (
    <span className="dsh-invest-executor-session-accounts">
      <Menu
        open={open}
        portal
        listClassName="dsh-invest-executor-session-account-menu"
        anchor={(
          <button type="button" data-account-filter aria-expanded={open} aria-haspopup="menu" aria-label="选择要显示的账户" onClick={() => setOpen((value) => !value)}>
            {dots}<span data-account-count>{selected.length} 个账户</span><span aria-hidden="true">⌄</span>
          </button>
        )}
        onClose={() => setOpen(false)}
      >
        <div data-account-menu role="group" aria-label="显示账户" style={{ display: 'grid', gap: 2 }}>
          {accounts.map((account) => (
            <label key={account.accountId} data-account-row>
              <input type="checkbox" data-account-toggle={account.accountId} checked={selected.includes(account.accountId)} onChange={() => onToggle(account.accountId)} />
              <span>{account.label} · {account.mode}</span>
              <span>{account.currency ?? '—'} {account.equity ?? '—'}</span>
            </label>
          ))}
          <button type="button" data-account-all onClick={onAll}>全部账户</button>
        </div>
      </Menu>
    </span>
  );
}

export interface SessionHeaderProps {
  readonly view: ExecutorSessionView;
  readonly ui: SessionUiState;
  onUi(action: SessionUiAction): void;
}

function statusBadge(status: ExecutorSessionView['status']): string {
  if (status === 'running') return '已连接到当前会话';
  if (status === 'failed' || status === 'interrupted') return '连接失败';
  return '已停止';
}

export function SessionHeader({ view, ui, onUi }: SessionHeaderProps): ReactElement {
  return (
    <header className="dsh-invest-executor-session-header" data-session-header>
      <div className="dsh-invest-executor-session-title-line">
        <div className="dsh-invest-executor-session-title-copy">
          <h1>{view.title === '' ? '执行会话' : view.title}</h1>
          <div className="dsh-invest-executor-session-sub">
            <span className="strategy">{view.executors.map((entry) => `${entry.pluginId} ${entry.kind}`).join(' · ') || '未连接执行器'}</span>
            <span className="sep">·</span>
            <span>{view.accounts.length} 个账户</span>
            <span className="sep">·</span>
            <span className="mono">{view.clock.status === 'running' ? 'clock on' : 'clock idle'} · {view.clock.coalescedCount} coalesced · {view.clock.barCount} bars</span>
          </div>
        </div>
        <AccountFilter
          accounts={view.accounts}
          selected={ui.selectedAccountIds}
          onToggle={(id) => onUi({ type: 'toggle-account', id })}
          onAll={() => onUi({ type: 'select-all-accounts' })}
        />
        <span className="dsh-invest-executor-session-status" data-session-status={view.status}>{statusBadge(view.status)}</span>
      </div>
    </header>
  );
}
