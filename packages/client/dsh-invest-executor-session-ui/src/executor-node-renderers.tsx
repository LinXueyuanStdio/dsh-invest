import type { ReactElement } from 'react';
import { ChatRowView } from './chat-row-view.tsx';
import { dateLocale } from './i18n.ts';
import { registerExecutorNodeRenderer, resolveExecutorNodeRenderer, type ExecutorNodeRenderer, type ExecutorNodeRendererProps } from './conversation-core/index.ts';
import type { ExecutorChatNodeKind } from './conversation-core/index.ts';

/** Tick boundary: the Turn header. */
function turnHeader({ node, view, t }: ExecutorNodeRendererProps): ReactElement | null {
  if (node.data.kind !== 'clock-tick') return null;
  const turn = view.turns?.find((entry) => entry.anchorSeq === node.anchorSeq);
  if (turn === undefined) return null;
  const status = turn.status === 'open' ? t('executor.chat.turnNav.open')
    : turn.status === 'error' ? t('executor.chat.turnNav.failed') : t('executor.chat.turnNav.closed');
  const time = new Date(turn.time).toLocaleTimeString(dateLocale(t), { hour: '2-digit', minute: '2-digit', hour12: false });
  const tick = turn.tickSeq === null ? '' : `#${String(turn.tickSeq)}`;
  return (
    <div className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`node:${node.key}`} data-kind="turn" data-align="center" data-chat-turn-header>
      <div className="dsh-invest-executor-session-chat-turn" data-chat-turn>
        <span>{t('executor.chat.turn.start', { turn: turn.turn })}</span>
        <span className="dsh-invest-executor-session-chat-turn-status" data-chat-turn-status={turn.status}>{status}</span>
        <small>{[time, tick].filter((value) => value !== '').join(' · ')}</small>
      </div>
    </div>
  );
}

/** Turn footer owns the fold affordance; ChatView only supplies open/onToggle. */
function turnProcess({ node, view, t, open = false, onToggle }: ExecutorNodeRendererProps): ReactElement | null {
  const data = node.data;
  if (data.kind !== 'turn-process') return null;
  const turn = view.turns?.find((entry) => entry.turn === data.turn);
  const status = turn?.status === 'open' ? t('executor.chat.turnNav.open')
    : turn?.status === 'error' ? t('executor.chat.turnNav.failed') : t('executor.chat.turnNav.closed');
  const time = new Date(turn?.time ?? node.time).toLocaleTimeString(dateLocale(t), { hour: '2-digit', minute: '2-digit', hour12: false });
  return (
    <div className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`node:${node.key}`} data-kind="turn" data-align="center" data-density="balanced" data-chat-turn-key={String(data.turn)}>
      <button
        type="button"
        className="dsh-invest-executor-session-chat-turn dsh-invest-executor-session-chat-turn-control"
        data-chat-turn-control
        data-chat-turn-key={String(data.turn)}
        aria-expanded={open}
        onClick={(event) => { event.currentTarget.focus(); onToggle?.(); }}
      >
        <span>{t(data.status === 'open' ? 'executor.chat.turn.start' : 'executor.chat.turn.end', { turn: data.turn })}</span>
        <span className="dsh-invest-executor-session-chat-turn-status" data-chat-turn-status={turn?.status ?? data.status}>{status}</span>
        <small>{time}</small>
        <span className="dsh-invest-executor-session-chat-turn-chevron" data-open={open} aria-hidden="true">›</span>
      </button>
    </div>
  );
}

/**
 * The remaining kinds differ in *what their row says* (`conversation-rows.ts`
 * owns that) and not in row anatomy, so they share one body. Each kind still gets
 * its own registration: that is the override point, and it is why the call sites
 * no longer carry per-kind fallbacks.
 */
function rowRenderer(kind: ExecutorChatNodeKind): ExecutorNodeRenderer {
  return (props: ExecutorNodeRendererProps) => props.node.kind === kind
    ? <ChatRowView row={props.row} view={props.view} t={props.t} mode={props.mode} />
    : null;
}

const ROW_KINDS: readonly ExecutorChatNodeKind[] = [
  'step', 'action', 'order', 'fill', 'approval', 'account', 'reconcile', 'system', 'error',
];

/** Register the built-in renderers; HMR may replace the same kind. */
export function registerDefaultExecutorNodeRenderers(): void {
  registerExecutorNodeRenderer('clock-tick', turnHeader);
  registerExecutorNodeRenderer('turn-process', turnProcess);
  for (const kind of ROW_KINDS) registerExecutorNodeRenderer(kind, rowRenderer(kind));
}

registerDefaultExecutorNodeRenderers();

/** @returns true only when every kind in the union has a registered renderer. */
export function allExecutorNodeKindsRendered(kinds: readonly ExecutorChatNodeKind[]): boolean {
  return kinds.every((kind) => resolveExecutorNodeRenderer(kind) !== undefined);
}
