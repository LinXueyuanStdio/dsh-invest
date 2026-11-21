import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { ChatMode, SessionView } from './state.ts';

const VIEWS: readonly { readonly view: SessionView; readonly label: string }[] = [
  { view: 'chat', label: '对话' },
  { view: 'trajectory', label: '轨迹' },
  { view: 'trade', label: '交易详情' },
  { view: 'history', label: '订单历史' },
  { view: 'fills', label: '成交历史' },
];

const MODES: readonly { readonly mode: ChatMode; readonly label: string }[] = [
  { mode: 'detailed', label: '详细' },
  { mode: 'balanced', label: '平衡' },
  { mode: 'compact', label: '精简' },
];

export interface ViewTabsProps {
  readonly active: SessionView;
  readonly chatMode: ChatMode;
  onView(view: SessionView): void;
  onChatMode(mode: ChatMode): void;
  onPause?(): void;
  onStop?(): void;
}

export function ViewTabs({ active, chatMode, onView, onChatMode, onPause, onStop }: ViewTabsProps): ReactElement {
  const [modeOpen, setModeOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!modeOpen) return;
    const close = (event: Event): void => {
      if (menu.current?.contains(event.target as Node) || trigger.current?.contains(event.target as Node)) return;
      setModeOpen(false);
    };
    const escape = (event: KeyboardEvent): void => { if (event.key === 'Escape') { setModeOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [modeOpen]);
  useEffect(() => { if (modeOpen) menu.current?.focus(); }, [modeOpen]);

  return (
    <div className="dsh-invest-executor-session-tabs" role="tablist" data-session-tabs>
      {VIEWS.map((entry) => entry.view === 'chat' ? (
        <span key={entry.view} className="dsh-invest-executor-session-chat-tab">
          <button type="button" role="tab" aria-selected={active === 'chat'} data-chat-trigger onClick={() => onView('chat')}>{entry.label}</button>
          <button ref={trigger} type="button" data-chat-mode-trigger aria-expanded={modeOpen} aria-label="对话密度" onClick={() => setModeOpen((value) => !value)}>▾</button>
        </span>
      ) : (
        <button key={entry.view} type="button" role="tab" aria-selected={active === entry.view} data-view-tab={entry.view} onClick={() => onView(entry.view)}>{entry.label}</button>
      ))}
      {onPause === undefined ? null : <button type="button" data-session-pause onClick={onPause}>暂停</button>}
      {onStop === undefined ? null : <button type="button" data-session-stop onClick={onStop}>停止</button>}
      {modeOpen ? createPortal(
        <div ref={menu} tabIndex={-1} data-chat-mode-menu className="dsh-invest-executor-session-mode-menu">
          {MODES.map((entry) => (
            <button key={entry.mode} type="button" data-chat-mode-option={entry.mode} aria-checked={chatMode === entry.mode} role="menuitemradio"
              onClick={() => { onChatMode(entry.mode); setModeOpen(false); }}>
              {entry.label}
            </button>
          ))}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
