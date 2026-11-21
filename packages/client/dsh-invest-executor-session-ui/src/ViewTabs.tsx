import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import { useState, type ReactElement } from 'react';
import type { ChatMode, SessionView } from './state.ts';

const VIEWS: readonly { readonly view: SessionView; readonly label: string }[] = [
  { view: 'chat', label: '对话' },
  { view: 'trajectory', label: '轨迹' },
  { view: 'trade', label: '交易详情' },
  { view: 'history', label: '订单历史' },
  { view: 'fills', label: '成交历史' },
];
const MODES: readonly { readonly mode: ChatMode; readonly label: string; readonly detail: string }[] = [
  { mode: 'detailed', label: '详细', detail: '全部事件和字段' },
  { mode: 'balanced', label: '平衡', detail: '折叠过程，保留关键信息' },
  { mode: 'compact', label: '精简', detail: '只看必要事件' },
];

export interface ViewTabsProps {
  readonly active: SessionView;
  readonly chatMode: ChatMode;
  onView(view: SessionView): void;
  onChatMode(mode: ChatMode): void;
  onPause?(): void;
  onStop?(): void;
}

export function ViewTabs({ active, chatMode, onView, onChatMode }: ViewTabsProps): ReactElement {
  const [modeOpen, setModeOpen] = useState(false);
  return (
    <div className="dsh-invest-executor-session-tabs-scroll">
      <div className="dsh-invest-executor-session-tabs" role="tablist" aria-label="执行会话视图">
      {VIEWS.map((entry) => entry.view === 'chat' ? (
        <span key={entry.view} className="dsh-invest-executor-session-chat-tab">
          <button
            className="dsh-invest-executor-session-tab-button"
            type="button"
            role="tab"
            aria-selected={active === 'chat'}
            data-chat-trigger
            onClick={() => onView('chat')}
          >
            {entry.label}
          </button>
          <Menu
            open={modeOpen}
            portal
            align="start"
            listClassName="dsh-invest-executor-session-mode-menu"
            anchor={(
              <button
                className="dsh-invest-executor-session-tab-chevron-btn"
                type="button"
                data-chat-mode-trigger
                aria-expanded={modeOpen}
                aria-haspopup="menu"
                aria-label="对话显示模式"
                onClick={() => setModeOpen((value) => !value)}
              >
                <svg className="dsh-invest-executor-session-tab-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
            )}
            onClose={() => setModeOpen(false)}
          >
            <div className="dsh-invest-executor-session-menu-body" data-chat-mode-menu role="menu" aria-label="对话显示模式">
              <div className="dsh-invest-executor-session-menu-title">
                <span>对话显示</span>
                <small>默认平衡</small>
              </div>
              {MODES.map((entry) => (
                <button
                  key={entry.mode}
                  className="dsh-invest-executor-session-mode-option"
                  type="button"
                  data-chat-mode-option={entry.mode}
                  aria-checked={chatMode === entry.mode}
                  role="menuitemradio"
                  onClick={() => { onChatMode(entry.mode); setModeOpen(false); }}
                >
                  <span className="dsh-invest-executor-session-mode-copy">
                    <b>{entry.label}</b>
                    <small>{entry.detail}</small>
                  </span>
                  <span className="dsh-invest-executor-session-mode-check" aria-hidden="true">✓</span>
                </button>
              ))}
            </div>
          </Menu>
        </span>
      ) : (
        <button
          key={entry.view}
          className="dsh-invest-executor-session-tab-button"
          type="button"
          role="tab"
          aria-selected={active === entry.view}
          data-view-tab={entry.view}
          onClick={() => onView(entry.view)}
        >
          {entry.label}
        </button>
      ))}
      </div>
    </div>
  );
}
