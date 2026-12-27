import type { AccountView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import { numeric } from './account-ledger.ts';
import { LOCAL_TRANSLATE, money, type Translate } from './i18n.ts';
import { modeLabel } from './labels.ts';

export interface AccountStripProps {
  readonly t?: Translate;
  readonly accounts: readonly AccountView[];
  readonly label: string;
  readonly mode: 'single' | 'multiple';
  readonly selected: readonly string[];
  readonly onSelect?: (id: string) => void;
  readonly onToggle?: (id: string) => void;
  onAll?(): void;
}

/**
 * 账户权益在上，名称与交易模式在下。账户过多时横向滚动。
 */
export function AccountStrip({ t = LOCAL_TRANSLATE, accounts, label, mode, selected, onSelect, onToggle, onAll }: AccountStripProps): ReactElement {
  const single = mode === 'single';
  const allSelected = accounts.length > 0 && accounts.every((account) => selected.includes(account.accountId));
  return (
    <div className="dsh-invest-executor-session-dock-accounts" data-dock-accounts={mode}>
      {single ? null : (
        <button
          className="dsh-invest-executor-session-dock-accounts-all"
          type="button"
          data-dock-accounts-all
          aria-pressed={allSelected}
          onClick={onAll}
        >
          {t('executor.dock.selectAll')}
        </button>
      )}
      <div className="dsh-invest-executor-session-dock-account-strip" role={single ? 'radiogroup' : 'group'} aria-label={label}>
        {accounts.length === 0 ? (
          <span className="dsh-invest-executor-session-dock-account-empty">{t('executor.account.empty')}</span>
        ) : accounts.map((account) => {
          const active = selected.includes(account.accountId);
          return (
            <button
              key={account.accountId}
              className="dsh-invest-executor-session-dock-account"
              type="button"
              data-dock-account={account.accountId}
              role={single ? 'radio' : undefined}
              aria-checked={single ? active : undefined}
              aria-pressed={single ? undefined : active}
              onClick={() => {
                if (single) onSelect?.(account.accountId);
                else onToggle?.(account.accountId);
              }}
            >
              <span data-dock-account-equity>
                {account.equity === null ? t('executor.account.unreadEquity') : `${money(t, numeric(account.equity))} ${account.currency ?? ''}`.trim()}
              </span>
              <span className="dsh-invest-executor-session-dock-account-check" aria-hidden="true">{active ? '✓' : ''}</span>
              <span className="dsh-invest-executor-session-dock-account-meta">
                <span data-dock-account-name title={account.label}>{account.label}</span>
                <span data-dock-account-mode={account.mode}>{modeLabel(t, account.mode)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
