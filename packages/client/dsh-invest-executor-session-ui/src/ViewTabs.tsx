import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import { useState, type ReactElement } from 'react';
import { LOCAL_TRANSLATE, type Translate } from './i18n.ts';
import { CORE_SESSION_TABS, type SessionTabEntry } from './session-tabs.ts';
import type { ChatMode, SessionView } from './state.ts';

const MODES: readonly { readonly mode: ChatMode; readonly label: string; readonly detail: string }[] = [
  { mode: 'detailed', label: 'executor.chatMode.detailed', detail: 'executor.chatMode.detailedDetail' },
  { mode: 'balanced', label: 'executor.chatMode.balanced', detail: 'executor.chatMode.balancedDetail' },
  { mode: 'compact', label: 'executor.chatMode.compact', detail: 'executor.chatMode.compactDetail' },
];

export interface ViewTabsProps {
  readonly t?: Translate;
  readonly active: SessionView;
  readonly chatMode: ChatMode;
  /**
   * 要画的页签；缺省只画内建五页。
   *
   * `SessionShell` 会传合并后的表（内建 + 下游插件注入的页）。单独渲染
   * `ViewTabs` 的调用方（测试、story）不需要接注册表。
   */
  readonly tabs?: readonly SessionTabEntry[];
  onView(view: SessionView): void;
  onChatMode(mode: ChatMode): void;
}

/** 三点省略号：会话视图的 More 入口，不额外引入宿主图标依赖。 */
function MoreDots(): ReactElement {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3.2" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.8" cy="8" r="1.25" />
    </svg>
  );
}

export function ViewTabs({ t = LOCAL_TRANSLATE, active, chatMode, tabs, onView, onChatMode }: ViewTabsProps): ReactElement {
  /*
   * 内建页签的 label 是字典 key；插件页签的 label 由 provider 自己给，已经是文案。
   * 用「有没有正文组件」区分，而不是猜 key 前缀：撤销中的插件页签也不会被翻译。
   */
  const labelOf = (entry: SessionTabEntry): string => entry.component === undefined ? t(entry.label) : entry.label;
  const all = tabs ?? CORE_SESSION_TABS;
  // 内建五页留在 tablist 里；插件页统一收进 More，避免长尾页签把 tablist 挤爆。
  const coreTabs = all.filter((entry) => entry.component === undefined);
  const pluginTabs = all.filter((entry) => entry.component !== undefined);
  const activePlugin = pluginTabs.some((entry) => entry.id === active);
  const [modeOpen, setModeOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <div className="dsh-invest-executor-session-tabs-cluster">
      <div className="dsh-invest-executor-session-tabs-scroll">
        <div className="dsh-invest-executor-session-tabs" role="tablist" aria-label={t('executor.tab.listLabel')}>
          {coreTabs.map((entry) => entry.id === 'chat' ? (
            <span key={entry.id} className="dsh-invest-executor-session-chat-tab">
              <button
                className="dsh-invest-executor-session-tab-button"
                type="button"
                role="tab"
                aria-selected={active === 'chat'}
                data-chat-trigger
                onClick={() => onView('chat')}
              >
                {labelOf(entry)}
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
                    aria-label={t('executor.tab.chatMode')}
                    onClick={() => setModeOpen((value) => !value)}
                  >
                    <svg className="dsh-invest-executor-session-tab-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                )}
                onClose={() => setModeOpen(false)}
              >
                <div className="dsh-invest-executor-session-menu-body" data-chat-mode-menu role="menu" aria-label={t('executor.tab.chatMode')}>
                  <div className="dsh-invest-executor-session-menu-title">
                    <span>{t('executor.tab.chatModeTitle')}</span>
                    <small>{t('executor.tab.chatModeDefault')}</small>
                  </div>
                  {MODES.map((mode) => (
                    <button
                      key={mode.mode}
                      className="dsh-invest-executor-session-mode-option"
                      type="button"
                      data-chat-mode-option={mode.mode}
                      aria-checked={chatMode === mode.mode}
                      role="menuitemradio"
                      onClick={() => { onChatMode(mode.mode); setModeOpen(false); }}
                    >
                      <span className="dsh-invest-executor-session-mode-copy">
                        <b>{t(mode.label)}</b>
                        <small>{t(mode.detail)}</small>
                      </span>
                      <span className="dsh-invest-executor-session-mode-check" aria-hidden="true">✓</span>
                    </button>
                  ))}
                </div>
              </Menu>
            </span>
          ) : (
            <button
              key={entry.id}
              className="dsh-invest-executor-session-tab-button"
              type="button"
              role="tab"
              aria-selected={active === entry.id}
              data-view-tab={entry.id}
              onClick={() => onView(entry.id)}
            >
              {labelOf(entry)}
            </button>
          ))}
        </div>
      </div>
      <Menu
          open={moreOpen}
          portal
          align="end"
          listClassName="dsh-invest-executor-session-more-menu"
          anchor={(
            <button
              className="dsh-invest-executor-session-tabs-more"
              type="button"
              data-more-trigger
              data-active={activePlugin || undefined}
              aria-label={t('executor.tab.moreViews')}
              title={t('executor.tab.more')}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((value) => !value)}
            >
              <MoreDots />
            </button>
          )}
          onClose={() => setMoreOpen(false)}
        >
          <div className="dsh-invest-executor-session-menu-body dsh-invest-executor-session-more-body" data-more-menu role="menu" aria-label={t('executor.tab.moreViews')}>
            <div className="dsh-invest-executor-session-menu-title">
              <span>{t('executor.tab.moreViews')}</span>
              <small>{t('executor.tab.moreHint')}</small>
            </div>
            {pluginTabs.length === 0 ? (
              <p className="dsh-invest-executor-session-more-empty" data-more-empty>{t('executor.tab.moreEmpty')}</p>
            ) : pluginTabs.map((entry) => (
              <button
                key={entry.id}
                className="dsh-invest-executor-session-more-option"
                type="button"
                data-plugin-tab={entry.id}
                role="menuitemradio"
                aria-checked={active === entry.id}
                onClick={() => { onView(entry.id); setMoreOpen(false); }}
              >
                <span>{entry.label}</span>
                <span className="dsh-invest-executor-session-more-check" aria-hidden="true">✓</span>
              </button>
            ))}
          </div>
        </Menu>
    </div>
  );
}
