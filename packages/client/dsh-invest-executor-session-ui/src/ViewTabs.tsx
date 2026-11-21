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
    <div className="dsh-invest-executor-session-tabs" role="tablist" aria-label="执行会话视图">
      {VIEWS.map((entry) => entry.view === 'chat' ? (
        <span key={entry.view} className="dsh-invest-executor-session-chat-tab">
          <button type="button" role="tab" aria-selected={active === 'chat'} data-chat-trigger onClick={() => onView('chat')}>{entry.label}</button>
          <Menu
            open={modeOpen}
            portal
            listClassName="dsh-invest-executor-session-mode-menu"
            anchor={<button type="button" data-chat-mode-trigger aria-expanded={modeOpen} aria-haspopup="menu" aria-label="对话显示模式" onClick={() => setModeOpen((value) => !value)}>⌄</button>}
            onClose={() => setModeOpen(false)}
          >
            <div data-chat-mode-menu role="menu" aria-label="对话显示模式" style={{ display: 'grid', gap: 2 }}>
              {MODES.map((entry) => (
                <button key={entry.mode} type="button" data-chat-mode-option={entry.mode} aria-checked={chatMode === entry.mode} role="menuitemradio"
                  onClick={() => { onChatMode(entry.mode); setModeOpen(false); }}>
                  <b>{entry.label}</b><small>{entry.detail}</small>
                </button>
              ))}
            </div>
          </Menu>
        </span>
      ) : (
        <button key={entry.view} type="button" role="tab" aria-selected={active === entry.view} data-view-tab={entry.view} onClick={() => onView(entry.view)}>{entry.label}</button>
      ))}
    </div>
  );
}
