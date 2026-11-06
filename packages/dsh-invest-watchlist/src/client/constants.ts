/** 本包的命名空间常量(打断循环 import)。 */
export const NAMESPACE = 'dsh-invest-watchlist';

/**
 * 右侧栏 tab 的 id(kind 与它相同)。
 *
 * 核心图表页右上角的「自选」按钮按这个 kind 打开本 tab(核心侧的同名常量在
 * `dsh-invest` 的 `client/constants.ts`)。两处必须同值。
 */
export const WATCHLIST_TAB_ID = 'dsh-invest-watchlist';

/** 工作台窗口类型 id(必须带命名空间)。 */
export const WATCHLIST_WINDOW_ID = 'watchlist:table';

/** 正文席位。 */
export const BODY_SLOT = 'sidebar.right.pane.tab';

/** 标题席位。 */
export const TITLE_SLOT = 'sidebar.right.pane.tab.title';

/** 宿主设置页里本插件的配置卡片席位。 */
export const SETTINGS_SLOT = 'plugins.bundle.config';
