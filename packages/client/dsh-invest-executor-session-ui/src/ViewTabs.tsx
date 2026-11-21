import {
  IconCheckOutlineRegular,
  IconEllipsisOutlineRegular,
  IconPluginPinwheelOutlineRegular,
  IconPlusOutlineRegular,
  Menu,
  MenuItemButton,
} from '@deepseek-ai/dsh-client-ui-primitives';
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
  /** More 菜单底部的插件导航；缺席时只保留菜单行，不假装能跳。 */
  onBrowsePlugins?(): void;
  /** More 菜单底部的创建入口；缺席时只保留菜单行，不假装能建。 */
  onCreatePlugin?(): void;
}

export function ViewTabs({ t = LOCAL_TRANSLATE, active, chatMode, tabs, onView, onChatMode, onBrowsePlugins, onCreatePlugin }: ViewTabsProps): ReactElement {
  /*
   * 内建页签的 label 是字典 key；插件页签的 label 由 provider 自己给，已经是文案。
   * 用「有没有正文组件」区分，而不是猜 key 前缀：撤销中的插件页签也不会被翻译。
   */
  const labelOf = (entry: SessionTabEntry): string => entry.component === undefined ? t(entry.label) : entry.label;
  const all = tabs ?? CORE_SESSION_TABS;
  // 内建五页留在 tablist 里；插件页收进末尾的 More，长尾不再把 tablist 挤爆。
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
        {/*
          More 紧跟在最后一个内建页签后面，而不是用 flex 推到 tablist 最右；
          窄栏里它随 tablist 一起横向滚动，和 agent session 的 View 标签行一致。
        */}
        <Menu
          open={moreOpen}
          portal
          autoFocus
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
              <IconEllipsisOutlineRegular size={13} />
            </button>
          )}
          onClose={() => setMoreOpen(false)}
        >
          <div className="dsh-invest-executor-session-menu-body dsh-invest-executor-session-more-body" data-more-menu role="menu" aria-label={t('executor.tab.moreViews')}>
            {pluginTabs.map((entry) => (
              <div key={entry.id} data-plugin-tab={entry.id}>
                <MenuItemButton onSelect={() => { onView(entry.id); setMoreOpen(false); }}>
                  <span className="dsh-invest-executor-session-more-row">
                    <span className="dsh-invest-executor-session-more-label">{entry.label}</span>
                    {active === entry.id
                      ? <IconCheckOutlineRegular size={16} className="dsh-invest-executor-session-more-check" />
                      : null}
                  </span>
                </MenuItemButton>
              </div>
            ))}
            <MenuItemButton
              icon={<IconPluginPinwheelOutlineRegular size={16} />}
              separatorBefore={pluginTabs.length > 0}
              onSelect={() => { setMoreOpen(false); onBrowsePlugins?.(); }}
            >
              {t('executor.tab.browsePlugins')}
            </MenuItemButton>
            <MenuItemButton
              icon={<IconPlusOutlineRegular size={16} />}
              onSelect={() => { setMoreOpen(false); onCreatePlugin?.(); }}
            >
              {t('executor.tab.createPlugin')}
            </MenuItemButton>
          </div>
        </Menu>
      </div>
    </div>
  );
}
