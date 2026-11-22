import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { AccountView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useState, type ReactElement, type ReactNode } from 'react';
import { buildChatRows } from './ChatView.tsx';
import { executorLabel, modeLabel, sessionStatusLabel } from './labels.ts';
import { dateLocale, LOCAL_TRANSLATE, type Translate } from './i18n.ts';
import type { SessionUiAction, SessionUiState } from './state.ts';

const VENUE_TONE: Readonly<Record<string, string>> = {
  binance: '#f0b90b', longbridge: '#e08a3c', eastmoney: '#d95c5c', ccxt: '#5b9dff',
};

export interface AccountFilterProps {
  readonly t?: Translate;
  readonly accounts: readonly AccountView[];
  readonly selected: readonly string[];
  onToggle(id: string): void;
  onAll(): void;
}

export function AccountFilter({ t = LOCAL_TRANSLATE, accounts, selected, onToggle, onAll }: AccountFilterProps): ReactElement {
  const [open, setOpen] = useState(false);
  if (accounts.length === 0) return <span className="dsh-invest-executor-session-accounts" data-account-empty>{t('executor.account.empty')}</span>;
  // 账户的第三方标识用 venue 字母徽标(与账户菜单/执行器里的 venue 徽标同一套),
  // 不再用彩色小圆点 —— 圆点既读不出交易所,也和菜单里的账户行对不上。
  const icons = accounts.map((account) => (
    <span
      key={account.accountId}
      className="dsh-invest-executor-session-account-icon"
      data-account-icon
      data-selected={selected.includes(account.accountId)}
      style={{ color: VENUE_TONE[account.venue] ?? '#5b9dff' }}
      aria-hidden="true"
    >
      {(account.venue?.[0] ?? '?').toUpperCase()}
    </span>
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
            aria-label={t('executor.account.pick')}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="dsh-invest-executor-session-account-icons">{icons}</span>
            <span data-account-count>{t('executor.account.count', { count: selected.length })}</span>
            <svg className="dsh-invest-executor-session-account-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}
        onClose={() => setOpen(false)}
      >
        <div className="dsh-invest-executor-session-menu-body" data-account-menu role="group" aria-label={t('executor.account.menu')}>
          <div className="dsh-invest-executor-session-menu-title">
            <span>{t('executor.account.menu')}</span>
            <small>{t('executor.account.menuSub')}</small>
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
                {(account.venue?.[0] ?? '?').toUpperCase()}
              </span>
              <span className="dsh-invest-executor-session-account-main">
                <span className="dsh-invest-executor-session-account-name">
                  {account.label}
                  <span className="dsh-invest-executor-session-account-mode">{modeLabel(t, account.mode)}</span>
                </span>
                <span className="dsh-invest-executor-session-account-sub">{account.venue} · {account.accountId}</span>
              </span>
              <span className="dsh-invest-executor-session-account-balance">
                {account.equity === null ? t('executor.account.unreadEquity') : `${account.equity} ${account.currency ?? ''}`}
              </span>
            </label>
          ))}
          <button className="dsh-invest-executor-session-account-all" type="button" data-account-all onClick={onAll}>{t('executor.account.all')}</button>
        </div>
      </Menu>
    </span>
  );
}

export interface SessionHeaderProps {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
  readonly ui: SessionUiState;
  onUi(action: SessionUiAction): void;
  /** 页面栈里的返回键；局部视图（底页/面板）不传。 */
  onBack?(): void;
  /** Header 的第二段（当前是 tablist）；title 行与 tabs 共用一条底边线。 */
  readonly children?: ReactNode;
  /** 点击已 link 的 agent session：交给宿主切到那条会话。 */
  onOpenAgentSession?(): void;
}

function sessionDigest(t: Translate, view: ExecutorSessionView): string {
  const executors = view.executors.map((executor) => executorLabel(t, executor)).join(' · ') || t('executor.digest.noExecutor');
  const rows = buildChatRows(view, t).slice(-80).map((row) => {
    const time = new Date(row.time).toLocaleTimeString(dateLocale(t), { hour12: false });
    return row.body === undefined
      ? t('executor.digest.rowBare', { time, title: row.title })
      : t('executor.digest.row', { time, title: row.title, body: row.body });
  });
  return [
    `# ${view.title === '' ? t('executor.digest.title') : view.title}`,
    '',
    `- ${t('executor.digest.status')}: ${sessionStatusLabel(t, view.status)}`,
    `- ${t('executor.digest.executors')}: ${executors}`,
    `- ${t('executor.digest.accounts', { count: view.accounts.length })}`,
    `- ${t('executor.digest.positions', { count: view.positions.length })}`,
    `- ${t('executor.digest.orders', { count: view.orders.length })}`,
    `- ${t('executor.digest.fills', { count: view.fills.length })}`,
    `- ${t('executor.digest.approvals', { count: view.approvals.filter((entry) => entry.outcome === undefined).length })}`,
    '',
    `## ${t('executor.digest.chat')}`,
    '',
    ...(rows.length === 0 ? [`_${t('executor.digest.noEvents')}_`] : rows),
  ].join('\n');
}

function downloadSession(view: ExecutorSessionView): void {
  const blob = new Blob([JSON.stringify(view, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `executor-session-${view.executorSessionId}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function statusBadge(t: Translate, view: ExecutorSessionView): string {
  if (view.link?.status === 'broken') return t('executor.header.status.linkBroken');
  const status = view.status;
  if (status === 'running') return t('executor.header.status.running');
  if (status === 'failed' || status === 'interrupted') return t('executor.header.status.failed');
  if (status === 'paused') return t('executor.header.status.paused');
  return t('executor.header.status.stopped');
}

export function SessionHeader({ t = LOCAL_TRANSLATE, view, ui, onUi, onBack, children, onOpenAgentSession }: SessionHeaderProps): ReactElement {
  const [copied, setCopied] = useState(false);
  const onCopy = (): void => {
    const clipboard = navigator.clipboard;
    if (clipboard === undefined) return;
    void clipboard.writeText(sessionDigest(t, view)).then(() => {
      setCopied(true);
      window.setTimeout(() => { setCopied(false); }, 1200);
    }).catch(() => undefined);
  };
  return (
    <header className="dsh-invest-executor-session-header" data-session-header>
      <div className="dsh-invest-executor-session-title-line" data-session-title>
        <div className="dsh-invest-executor-session-title-main">
          {onBack === undefined ? null : (
            <button
              className="dsh-invest-executor-session-back"
              type="button"
              data-session-back
              aria-label={t('back')}
              title={t('back')}
              onClick={onBack}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M19 12H5M11 18l-6-6 6-6" />
              </svg>
            </button>
          )}
          <div className="dsh-invest-executor-session-title-copy">
            <h1>{view.title === '' ? t('executor.header.defaultTitle') : view.title}</h1>
          </div>
        </div>
        <AccountFilter
          t={t}
          accounts={view.accounts}
          selected={ui.selectedAccountIds}
          onToggle={(id) => onUi({ type: 'toggle-account', id })}
          onAll={() => onUi({ type: 'select-all-accounts' })}
        />
        {onOpenAgentSession === undefined || view.link?.sessionId === undefined ? (
          <span className="dsh-invest-executor-session-status" data-session-status={view.status} data-link-status={view.link?.status}>
            {statusBadge(t, view)}
          </span>
        ) : (
          <button
            type="button"
            className="dsh-invest-executor-session-status dsh-invest-executor-session-status-link"
            data-session-status={view.status}
            data-link-status={view.link?.status}
            data-session-agent-link={view.link.sessionId}
            title={t('executor.header.openAgent')}
            aria-label={t('executor.header.openAgent')}
            onClick={onOpenAgentSession}
          >
            {statusBadge(t, view)}
          </button>
        )}
        <span className="dsh-invest-executor-session-header-actions">
          <button
            className="dsh-invest-executor-session-header-action"
            type="button"
            data-header-action="copy"
            aria-label={t('executor.header.copy')}
            title={copied ? t('executor.header.copied') : t('executor.header.copy')}
            data-copied={copied || undefined}
            onClick={onCopy}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <rect x="8" y="8" width="11" height="11" rx="2" />
              <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
            </svg>
          </button>
          <button
            className="dsh-invest-executor-session-header-action"
            type="button"
            data-header-action="download"
            aria-label={t('executor.header.download')}
            title={t('executor.header.download')}
            onClick={() => { downloadSession(view); }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M12 3v11M8 10l4 4 4-4" />
              <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
            </svg>
          </button>
        </span>
      </div>
      {children}
    </header>
  );
}
