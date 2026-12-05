import { ApprovalThread } from 'dsh-invest-executor-action-ui';
import type { ApprovalView, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import type { ChatField, ChatFill, ChatRow } from './chat-row-model.ts';
import { executorOrderCard } from './executor-order-card.tsx';
import { formatChatClock } from './chat-clock.ts';
import { ChatRowActions } from './chat-row-actions.tsx';
import { ChatAvatar } from './chat-avatar.tsx';
import { useChatDockActions, type ChatDockActions } from './chat-dock-actions.tsx';
import { ChatTurnHeader } from './chat-turn-header.tsx';
import { ChatUnknownPayload } from './chat-unknown-payload.tsx';
import { type Translate } from './i18n.ts';
import type { ChatMode } from './state.ts';

/**
 * The generic stream row: bubble / notice / approval thread / turn divider.
 *
 * Every NodeKind renderer ends here (or in its own specialised body), so this
 * component owns the row anatomy and the per-mode density; the kind renderers own
 * which facts the row carries.
 */
export interface ChatRowViewProps {
  readonly row: ChatRow;
  readonly view: ExecutorSessionView;
  readonly t: Translate;
  readonly mode: ChatMode;
}

function whoLabel(t: Translate, kind: ChatRow['kind']): string {
  if (kind === 'user') return t('executor.chat.who.user');
  if (kind === 'agent') return t('executor.chat.who.agent');
  if (kind === 'executor') return t('executor.chat.who.executor');
  if (kind === 'venue') return t('executor.chat.who.venue');
  if (kind === 'session') return t('executor.chat.who.session');
  if (kind === 'approval') return t('executor.chat.who.approval');
  if (kind === 'reconcile') return t('executor.chat.who.reconcile');
  return '';
}

function ChatFields({ fields }: { readonly fields: readonly ChatField[] }): ReactElement {
  return (
    <dl className="dsh-invest-executor-session-chat-fields" data-chat-fields>
      {fields.map((entry) => (
        <div key={`${entry.label}:${entry.value}`} className="dsh-invest-executor-session-chat-field" data-chat-field>
          <dt>{entry.label}</dt>
          <dd {...(entry.tone === undefined ? {} : { 'data-tone': entry.tone })}>{entry.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ChatFillLine({ fill }: { readonly fill: ChatFill }): ReactElement {
  return (
    <div className="dsh-invest-executor-session-chat-fill" data-chat-fill>
      <span className="dsh-invest-executor-session-chat-fill-bar" aria-hidden="true">
        <i style={{ width: `${Math.max(0, Math.min(100, fill.pct))}%` }} />
      </span>
      <span>{fill.text}</span>
      {fill.value === undefined ? null : <span className="dsh-invest-executor-session-chat-fill-value">{fill.value}</span>}
    </div>
  );
}

/** 系统通知：详细显示正文；平衡只给关键/错误；精简只留一行状态。 */
function ChatNotice({ row, mode, t }: ChatRowViewProps): ReactElement {
  const showDetail = mode === 'detailed' || (mode === 'balanced' && (row.tone === 'bad' || row.priority === 'high'));
  const meta = mode === 'detailed' && row.meta !== undefined && row.meta.length > 0 ? row.meta.join(' · ') : undefined;
  return (
    <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="system" data-align="start" data-density={mode} data-tone={row.tone ?? 'muted'}>
      <div className="dsh-invest-executor-session-chat-notice" data-chat-notice data-tone={row.tone ?? 'muted'}>
        <span className="dsh-invest-executor-session-chat-notice-dot" aria-hidden="true" />
        <span className="dsh-invest-executor-session-chat-notice-text" data-chat-title>{row.title}</span>
        {showDetail && row.body !== undefined ? <span className="dsh-invest-executor-session-chat-notice-detail">{row.body}</span> : null}
        {meta === undefined ? null : <span className="dsh-invest-executor-session-chat-notice-detail">{meta}</span>}
        <time className="dsh-invest-executor-session-chat-notice-time">{formatChatClock(row.time, t)}</time>
        <ChatRowActions row={row} t={t} />
        {row.unknown === undefined ? null : <ChatUnknownPayload unknown={row.unknown} t={t} />}
      </div>
    </div>
  );
}

/**
 * 审批只画一条线程：head/状态/订单/超时/决定都在 ApprovalThread 里，
 * 外层不再复制 title/status/notional（旧实现会同时出现两套）。
 */
function ChatApproval({ row, view, t, mode }: ChatRowViewProps, approval: ApprovalView, dock: ChatDockActions): ReactElement {
  const orderCard = approval.orderView === undefined ? undefined : executorOrderCard({ t, view, order: approval.orderView });
  return (
    <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="approval" data-align="start" data-density={mode}>
      <ChatAvatar role="approval" />
      <div className="dsh-invest-executor-session-chat-stack">
        <div className="dsh-invest-executor-session-chat-aside">
          <span className="dsh-invest-executor-session-chat-who">{t('executor.chat.who.approval')}</span>
          <span className="dsh-invest-executor-session-chat-time" data-chat-time>{formatChatClock(row.time, t)}</span>
          <ChatRowActions row={row} t={t} />
        </div>
        <div className="dsh-invest-executor-session-chat-bubble" data-tone={row.tone ?? 'warn'}>
          <ApprovalThread t={t} view={approval} density={mode === 'compact' ? 'compact' : 'detailed'} {...(orderCard === undefined ? {} : { orderCard })} />
          {approval.outcome === undefined && dock.onFocusApproval !== undefined ? (
            <button type="button" className="dsh-invest-executor-session-chat-dock-link" data-chat-dock-link="approval" onClick={dock.onFocusApproval}>{t('executor.chat.approval.openDock')}</button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ChatRowView(props: ChatRowViewProps): ReactElement {
  const { row, view, t, mode } = props;
  const dock = useChatDockActions();
  if (row.kind === 'turn') {
    const turn = view.turns?.find((entry) => String(entry.turn) === row.turnKey);
    const pending = {
      approvals: view.approvals.filter((entry) => entry.outcome === undefined).length,
      reconciles: view.reconcile.filter((entry) => entry.status === 'drift').length,
    };
    return (
      <ChatTurnHeader
        t={t}
        row={row}
        status={turn?.status ?? (row.turnClosed === true ? 'closed' : 'open')}
        open
        collapsible={false}
        mode={mode}
        pending={pending}
        anchorKey={`row:${row.id}`}
        tick={row.turnHeader === true}
      />
    );
  }
  if (row.kind === 'system') return <ChatNotice {...props} />;
  const approval = row.actionId === undefined ? undefined : view.approvals.find((entry) => entry.actionId === row.actionId);
  if (row.kind === 'approval' && approval !== undefined) return ChatApproval(props, approval, dock);

  const user = row.kind === 'user';
  /*
   * 信息量按模式分层：详细给全量元信息与字段；平衡只留前两个关键 kv，
   * 且不给 dashboard 式的 meta；精简只留标题/正文与一个状态点。
   */
  const fields = row.fields === undefined || mode === 'compact'
    ? []
    : mode === 'detailed'
      ? row.fields
      : user ? [] : row.fields.slice(0, 2);
  const meta = mode === 'detailed' && row.meta !== undefined && row.meta.length > 0 ? row.meta.join(' · ') : undefined;
  /*
   * 用户行的标题/状态在左侧 aside；没有正文、字段、成交进度或详细 meta 时
   * 不再画一个空气泡（截图里会只剩一个圆角空壳）。
   */
  const hasBubble = !user || row.body !== undefined || fields.length > 0 || row.fill !== undefined || meta !== undefined;
  return (
    <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind={row.kind} data-align={user ? 'end' : 'start'} data-density={mode}>
      <ChatAvatar role={row.kind} />
      <div className="dsh-invest-executor-session-chat-stack">
        <div className="dsh-invest-executor-session-chat-aside">
          {user ? (
            <span className="dsh-invest-executor-session-chat-user-title" data-chat-title>{row.title}</span>
          ) : <span className="dsh-invest-executor-session-chat-who">{whoLabel(t, row.kind)}</span>}
          <span className="dsh-invest-executor-session-chat-time" data-chat-time>{formatChatClock(row.time, t)}</span>
          {!user || row.status === undefined ? null : mode === 'compact' ? (
            <span className="dsh-invest-executor-session-chat-status-dot" data-chat-status data-tone={row.status.tone} title={row.status.label} aria-label={row.status.label} />
          ) : (
            <span className="dsh-invest-executor-session-chat-status" data-chat-status data-tone={row.status.tone}>{row.status.label}</span>
          )}
          {user || row.event === undefined ? null : <span className="dsh-invest-executor-session-chat-event">{row.event}</span>}
          {mode === 'detailed' ? <span className="dsh-invest-executor-session-chat-id">{row.id}</span> : null}
          <ChatRowActions row={row} t={t} />
        </div>
        {hasBubble ? (
        <div className="dsh-invest-executor-session-chat-bubble" data-tone={row.tone ?? 'muted'}>
          {meta === undefined ? null : <div className="dsh-invest-executor-session-chat-meta" data-chat-meta>{meta}</div>}
          {user ? null : (
            <div className="dsh-invest-executor-session-chat-head">
              <span className="dsh-invest-executor-session-chat-title" data-chat-title>{row.title}</span>
              {row.status === undefined ? null : mode === 'compact' ? (
                <span className="dsh-invest-executor-session-chat-status-dot" data-chat-status data-tone={row.status.tone} title={row.status.label} aria-label={row.status.label} />
              ) : (
                <span className="dsh-invest-executor-session-chat-status" data-chat-status data-tone={row.status.tone}>{row.status.label}</span>
              )}
            </div>
          )}
          {row.body === undefined ? null : (
            <div className="dsh-invest-executor-session-chat-body" data-chat-body>{row.body}</div>
          )}
          {fields.length === 0 ? null : <ChatFields fields={fields} />}
          {row.fill === undefined || mode === 'compact' ? null : <ChatFillLine fill={row.fill} />}
          {mode !== 'detailed' || row.stages === undefined || row.stages.length < 2 ? null : (
            <div className="dsh-invest-executor-session-chat-stages" data-chat-stages>{row.stages.join(' → ')}</div>
          )}
        </div>
        ) : null}
      </div>
    </div>
  );
}
