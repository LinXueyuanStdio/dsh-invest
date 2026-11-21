import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { AccountView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useState, type ReactElement } from 'react';
import { MODE_LABEL } from './labels.ts';
import type { SessionUiAction, SessionUiState } from './state.ts';

const VENUE_TONE: Readonly<Record<string, string>> = {
  binance: '#f0b90b', longbridge: '#e08a3c', eastmoney: '#d95c5c', ccxt: '#5b9dff',
};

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
    <span
      key={account.accountId}
      className="dsh-invest-executor-session-account-dot"
      data-account-dot
      data-selected={selected.includes(account.accountId)}
      style={selected.includes(account.accountId) ? { background: VENUE_TONE[account.venue] ?? '#5b9dff' } : undefined}
      aria-hidden="true"
    />
  ));
  return (
    <span className="dsh-invest-executor-session-accounts">
      <Menu
        open={open}
        portal
        align="start"
        listClassName="dsh-invest-executor-session-account-menu"
        anchor={(
          <button
            className="dsh-invest-executor-session-account-trigger"
            type="button"
            data-account-filter
            aria-expanded={open}
            aria-haspopup="menu"
            aria-label="选择要显示的账户"
            onClick={() => setOpen((value) => !value)}
          >
            <span className="dsh-invest-executor-session-account-dots">{dots}</span>
            <span data-account-count>{selected.length} 个账户</span>
            <svg className="dsh-invest-executor-session-account-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}
        onClose={() => setOpen(false)}
      >
        <div className="dsh-invest-executor-session-menu-body" data-account-menu role="group" aria-label="显示账户">
          <div className="dsh-invest-executor-session-menu-title">
            <span>显示账户</span>
            <small>对话与记录按账户过滤</small>
          </div>
          {accounts.map((account) => (
            <label key={account.accountId} className="dsh-invest-executor-session-account-row" data-account-row>
              <input
                type="checkbox"
                data-account-toggle={account.accountId}
                checked={selected.includes(account.accountId)}
                onChange={() => onToggle(account.accountId)}
              />
              <span
                className="dsh-invest-executor-session-venue"
                style={{ color: VENUE_TONE[account.venue] ?? '#5b9dff' }}
                aria-hidden="true"
              >
                {(account.venue[0] ?? '?').toUpperCase()}
              </span>
              <span className="dsh-invest-executor-session-account-main">
                <span className="dsh-invest-executor-session-account-name">
                  {account.label}
                  <span className="dsh-invest-executor-session-account-mode">{MODE_LABEL[account.mode] ?? account.mode}</span>
                </span>
                <span className="dsh-invest-executor-session-account-sub">{account.venue} · {account.accountId}</span>
              </span>
              <span className="dsh-invest-executor-session-account-balance">
                {account.equity === null ? '尚未读到权益' : `${account.equity} ${account.currency ?? ''}`}
              </span>
            </label>
          ))}
          <button className="dsh-invest-executor-session-account-all" type="button" data-account-all onClick={onAll}>全部账户</button>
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
  if (status === 'paused') return '已暂停';
  return '已停止';
}

export function SessionHeader({ view, ui, onUi }: SessionHeaderProps): ReactElement {
  return (
    <header className="dsh-invest-executor-session-header" data-session-header>
      <div className="dsh-invest-executor-session-title-line">
        <div className="dsh-invest-executor-session-title-copy">
          <h1>{view.title === '' ? '执行会话' : view.title}</h1>
        </div>
        <AccountFilter
          accounts={view.accounts}
          selected={ui.selectedAccountIds}
          onToggle={(id) => onUi({ type: 'toggle-account', id })}
          onAll={() => onUi({ type: 'select-all-accounts' })}
        />
        <span className="dsh-invest-executor-session-status" data-session-status={view.status}>
          {statusBadge(view.status)}
        </span>
      </div>
    </header>
  );
}
