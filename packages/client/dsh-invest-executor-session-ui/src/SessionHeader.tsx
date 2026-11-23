import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { useState, type ReactElement, type ReactNode } from 'react';
import { buildChatRows } from './ChatView.tsx';
import { executorLabel, sessionStatusLabel } from './labels.ts';
import { dateLocale, LOCAL_TRANSLATE, type Translate } from './i18n.ts';

export interface SessionHeaderProps {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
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
  const link = view.link?.status;
  if (link === 'broken') return t('executor.header.status.linkBroken');
  const status = view.status;
  const base = status === 'running'
    ? t('executor.header.status.running')
    : status === 'failed' || status === 'interrupted'
      ? t('executor.header.status.failed')
      : status === 'paused'
        ? t('executor.header.status.paused')
        : t('executor.header.status.stopped');
  if (link === 'linked') return `${base} · ${t('executor.header.link.linked')}`;
  if (link === 'repaired') return `${base} · ${t('executor.header.link.repaired')}`;
  if (link === 'unlinked') return `${base} · ${t('executor.header.link.unlinked')}`;
  return base;
}

export function SessionHeader({ t = LOCAL_TRANSLATE, view, onBack, children, onOpenAgentSession }: SessionHeaderProps): ReactElement {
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
        {(() => {
          const link = view.link;
          const linked = link !== undefined && (link.status === 'linked' || link.status === 'repaired');
          const canOpen = linked && link?.sessionId !== undefined && onOpenAgentSession !== undefined;
          const label = statusBadge(t, view);
          const common = {
            'data-session-status': view.status,
            'data-link-status': link?.status,
          } as const;
          return canOpen ? (
            <button
              type="button"
              className="dsh-invest-executor-session-status dsh-invest-executor-session-status-link"
              {...common}
              data-session-agent-link={link.sessionId}
              title={t('executor.header.openAgent')}
              aria-label={`${label} · ${t('executor.header.openAgent')}`}
              onClick={onOpenAgentSession}
            >
              {label}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
              </svg>
            </button>
          ) : (
            <span className="dsh-invest-executor-session-status" {...common}>{label}</span>
          );
        })()}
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
