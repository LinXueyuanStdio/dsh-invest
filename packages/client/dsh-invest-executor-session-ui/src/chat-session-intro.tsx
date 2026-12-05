import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import { ChatAvatar } from './chat-avatar.tsx';
import { formatChatClock } from './chat-clock.ts';
import type { Translate } from './i18n.ts';

export interface ChatSessionIntroProps {
  readonly t: Translate;
  readonly view: ExecutorSessionView;
}

/** Session milestone: the log starts here, not with three centered session rows. */
export function ChatSessionIntro({ t, view }: ChatSessionIntroProps): ReactElement {
  const startedAt = view.turns?.[0]?.time ?? view.clock.lastTickAt ?? undefined;
  const schedule = view.clock.schedule;
  const every = schedule?.kind === 'every' ? Math.max(1, Math.round(schedule.everyMs / 1_000)) : undefined;
  const meta = every === undefined
    ? t('executor.chat.intro.schedule', { kind: view.clock.scheduleKind ?? '—' })
    : t('executor.chat.intro.tick', { seconds: every });
  const badge = view.status === 'running' ? t('executor.chat.intro.running')
    : view.status === 'failed' ? t('executor.chat.intro.failed')
      : t('executor.chat.intro.stopped');
  return (
    <div className="dsh-invest-executor-session-chat-intro" data-chat-session-intro>
      <ChatAvatar role="session" />
      <div className="dsh-invest-executor-session-chat-intro-main">
        <div className="dsh-invest-executor-session-chat-intro-head">
          <span className="dsh-invest-executor-session-chat-intro-title">{t('executor.chat.intro.title')}</span>
          <span className="dsh-invest-executor-session-chat-intro-badge" data-tone={view.status}>{badge}</span>
        </div>
        <div className="dsh-invest-executor-session-chat-intro-meta">
          <span>{startedAt === undefined ? t('executor.dash') : formatChatClock(startedAt, t)}</span>
          <span>·</span>
          <span>{t('executor.chat.intro.counts', { executors: view.executors.length, accounts: view.accounts.length })}</span>
          <span>·</span>
          <span>{meta}</span>
        </div>
      </div>
    </div>
  );
}
