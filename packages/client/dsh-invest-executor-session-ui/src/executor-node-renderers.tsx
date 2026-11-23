import type { ReactElement } from 'react';
import { dateLocale } from './i18n.ts';
import { registerExecutorNodeRenderer, type ExecutorNodeRendererProps } from './conversation-core/index.ts';

/** Tick boundary is the one Node kind already renderer-driven. */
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

/** Register the built-in renderers; HMR may replace the same kind. */
export function registerDefaultExecutorNodeRenderers(): void {
  registerExecutorNodeRenderer('clock-tick', turnHeader);
  registerExecutorNodeRenderer('turn-process', turnProcess);
}

registerDefaultExecutorNodeRenderers();
