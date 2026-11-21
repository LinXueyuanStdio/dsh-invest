import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { AccountView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useState, type ReactElement, type ReactNode } from 'react';
import { buildChatRows } from './ChatView.tsx';
import { executorLabel, MODE_LABEL } from './labels.ts';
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
      {(account.venue[0] ?? '?').toUpperCase()}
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
            aria-label="选择要显示的账户"
            onClick={() => setOpen((value) => !value)}
          >
            <span className="dsh-invest-executor-session-account-icons">{icons}</span>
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
  /** 页面栈里的返回键；局部视图（底页/面板）不传。 */
  onBack?(): void;
  /** Header 的第二段（当前是 tablist）；title 行与 tabs 共用一条底边线。 */
  readonly children?: ReactNode;
}

function sessionDigest(view: ExecutorSessionView): string {
  const executors = view.executors.map(executorLabel).join(' · ') || '未连接执行器';
  const rows = buildChatRows(view).slice(-80).map((row) => {
    const time = new Date(row.time).toLocaleTimeString('zh-CN', { hour12: false });
    return `- ${time} · ${row.title}${row.body === undefined ? '' : `：${row.body}`}`;
  });
  return [
    `# ${view.title === '' ? '执行会话' : view.title}`,
    '',
    `- 状态：${view.status}`,
    `- 执行器：${executors}`,
    `- 账户：${view.accounts.length} 个`,
    `- 持仓：${view.positions.length} 个`,
    `- 挂单：${view.orders.length} 笔`,
    `- 成交：${view.fills.length} 笔`,
    `- 待审批：${view.approvals.filter((entry) => entry.outcome === undefined).length} 个`,
    '',
    '## 对话',
    '',
    ...(rows.length === 0 ? ['_暂无事件_'] : rows),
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

function statusBadge(status: ExecutorSessionView['status']): string {
  if (status === 'running') return '已连接到当前会话';
  if (status === 'failed' || status === 'interrupted') return '连接失败';
  if (status === 'paused') return '已暂停';
  return '已停止';
}

export function SessionHeader({ view, ui, onUi, onBack, children }: SessionHeaderProps): ReactElement {
  const [copied, setCopied] = useState(false);
  const onCopy = (): void => {
    const clipboard = navigator.clipboard;
    if (clipboard === undefined) return;
    void clipboard.writeText(sessionDigest(view)).then(() => {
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
              aria-label="返回"
              title="返回"
              onClick={onBack}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M19 12H5M11 18l-6-6 6-6" />
              </svg>
            </button>
          )}
          <div className="dsh-invest-executor-session-title-copy">
            <h1>{view.title === '' ? '执行会话' : view.title}</h1>
          </div>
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
        <span className="dsh-invest-executor-session-header-actions">
          <button
            className="dsh-invest-executor-session-header-action"
            type="button"
            data-header-action="copy"
            aria-label="复制会话摘要"
            title={copied ? '已复制' : '复制会话摘要'}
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
            aria-label="导出会话快照"
            title="导出会话快照"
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
