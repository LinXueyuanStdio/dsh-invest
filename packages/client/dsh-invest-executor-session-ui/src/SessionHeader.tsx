import type { AccountView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { SessionUiAction, SessionUiState } from './state.ts';

export interface AccountFilterProps {
  readonly accounts: readonly AccountView[];
  readonly selected: readonly string[];
  onToggle(id: string): void;
  onAll(): void;
}

export function AccountFilter({ accounts, selected, onToggle, onAll }: AccountFilterProps): ReactElement {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event): void => {
      if (menu.current?.contains(event.target as Node) || trigger.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const escape = (event: KeyboardEvent): void => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [open]);

  useEffect(() => { if (open) menu.current?.focus(); }, [open]);

  if (accounts.length === 0) {
    return <span className="dsh-invest-executor-session-accounts" data-account-empty>暂无账户</span>;
  }
  const dots = accounts.map((account) => (
    <span key={account.accountId} data-account-dot data-selected={selected.includes(account.accountId)} aria-hidden="true" />
  ));
  return (
    <span className="dsh-invest-executor-session-accounts">
      <button ref={trigger} type="button" data-account-filter aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {dots} {selected.length} 个账户
      </button>
      {open ? createPortal(
        <div ref={menu} tabIndex={-1} data-account-menu className="dsh-invest-executor-session-account-menu">
          {accounts.map((account) => (
            <label key={account.accountId} data-account-row>
              <input type="checkbox" data-account-toggle={account.accountId} checked={selected.includes(account.accountId)} onChange={() => onToggle(account.accountId)} />
              <span>{account.label} · {account.mode}</span>
              <span>{account.currency ?? '—'} {account.equity ?? '—'}</span>
            </label>
          ))}
          <button type="button" data-account-all onClick={onAll}>全部账户</button>
        </div>,
        document.body,
      ) : null}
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
      <h1>{view.title}</h1>
      <AccountFilter
        accounts={view.accounts}
        selected={ui.selectedAccountIds}
        onToggle={(id) => onUi({ type: 'toggle-account', id })}
        onAll={() => onUi({ type: 'select-all-accounts' })}
      />
      <span className="dsh-invest-executor-session-status" data-session-status={view.status}>{statusBadge(view.status)}</span>
      <div data-session-utilities />
    </header>
  );
}
