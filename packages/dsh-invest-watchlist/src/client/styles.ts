/**
 * 本插件的样式表(作用域化 + 容器查询)。
 *
 * 三条规矩与核心一致:
 *  1. 每个顶层选择器都以 `.dsh-invest-watchlist-*` 开头 —— 这是宿主界面里的一个
 *     面板,裸元素选择器或与宿主撞名的类会污染整个 DSH;
 *  2. 主题令牌只用宿主声明过的名字,并且都带 fallback(读不到时仍有可读颜色);
 *  3. 响应式走容器查询,不用视口 media:侧栏宽度跟随折叠/拖拽,而视口不动。
 *
 * Grid Lite 自己的 `.hcg-*` 规则从 vendor 的样式表注入(它是库的命名空间),
 * 这里只覆盖颜色/边框,让表格跟随宿主主题。
 *
 * @module dsh-invest-watchlist/client/styles
 */

/*
 * Grid Lite 的样式表在构建时由 `scripts/build-config.mjs` 以字符串注入(define)。
 * 运行时零 CDN;测试环境没有 define,退回空串(只影响样式,不影响行为)。
 */
declare const __GRID_CSS__: string;

const gridCss = typeof __GRID_CSS__ === 'string' ? __GRID_CSS__ : '';

const CSS = `
/*
 * 设计令牌挂在面板根**与** portal 到 body 的行菜单上。
 * 菜单是 fixed 定位、必须脱离 container-type 包含块,所以它不在根里,拿不到根上的
 * 自定义属性 —— 不挂一份的话菜单背景/边框/文字全会失效。
 */
.dsh-invest-watchlist-root,
.dsh-invest-watchlist-menu {
  --wl-up: #f6465d;
  --wl-down: #0ecb81;
  --wl-flat: var(--dsw-alias-label-tertiary, #8a8f98);
  --wl-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --wl-bg: var(--dsw-alias-bg-base, transparent);
  /*
   * 两种底色,用途不同:
   *  · --wl-bg-soft 是宿主的一个**层**(浅色主题里几乎不透光)—— 浮层/输入框用它,
   *    浮层必须挡住下面的数字;
   *  · --wl-bg-hover 是**半透明染色** —— 行 hover、选中项用它,浅色与深色
   *    主题里都看得见那一点点灰。
   */
  --wl-bg-soft: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --wl-bg-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  --wl-text: var(--dsw-alias-label-primary, #e6e8eb);
  --wl-text-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --wl-text-mute: var(--dsw-alias-label-tertiary, #8a8f98);
  /*
   * 吸附列必须和面板同色且不透光,否则横向滚动时数字会从它底下透出来。
   * 取的就是面板底色 --wl-bg(宿主声明过),不引一个宿主没声明的令牌 —— 那样
   * 只会落到写死的深色 fallback,在浅色主题里画出一条黑边。
   */
  --wl-surface: var(--wl-bg);
  --wl-surface-soft: color-mix(in srgb, var(--wl-text) 7%, var(--wl-surface));
  --wl-accent: #4d8dff;
  --wl-accent-strong: #3b6fe0;
  --wl-live: var(--dsw-alias-state-success-primary, #0ecb81);
  --wl-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
}

.dsh-invest-watchlist-root {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  position: relative;
  color: var(--wl-text);
  background: var(--wl-bg);
  container-type: inline-size;
  font-size: 13px;
}

/* Vela header.slot 里的工具栏:去掉自己的边框/底色,与宿主 header 共用一行。 */
.dsh-invest-watchlist-root.is-chrome {
  width: 100%;
  height: auto;
  min-height: 0;
  flex: none;
  background: transparent;
  /*
   * 容器查询的宽就是**工具栏拿到的宽**(面板宽减去标题与最大化/关闭按钮),
   * 而不是面板宽。窄宽时的搜索折叠按这个宽度判断(见文件末尾)。
   */
  container-type: inline-size;
}

.dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-toolbar {
  height: 28px;
  padding: 0;
  gap: 3px;
  border-bottom: 0;
  background: transparent;
}

.dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-search {
  min-width: 72px;
  height: 24px;
}

.dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-icon-button {
  width: 26px;
  height: 26px;
}

.dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-icon {
  width: 15px;
  height: 15px;
}

.dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-group-button {
  max-width: 118px;
  height: 24px;
}

/*
 * 折叠(surface 按面板宽度判定,类挂在根上):工具栏只留分组/搜索/添加/更多。
 * 筛选/行模式/列是整组挪进「更多」的锚点,所以这里只隐去它们原来的按钮;
 * 设置与添加留在原位,直接隐去。入口在「更多」菜单里,不会丢功能。
 */
.dsh-invest-watchlist-root.is-toolbar-compact .is-settings-anchor,
.dsh-invest-watchlist-root.is-toolbar-tiny .is-add-anchor {
  display: none !important;
}

/* 被收进「更多」锚点的三个控件:触发按钮不画,弹层从「更多」下方朝左展开。 */
.dsh-invest-watchlist-root .is-popover-host > .is-filter-anchor > .dsh-invest-watchlist-icon-button,
.dsh-invest-watchlist-root .is-popover-host > .is-rowmode-anchor > .dsh-invest-watchlist-icon-button,
.dsh-invest-watchlist-root .is-popover-host > .is-columns-anchor > .dsh-invest-watchlist-icon-button {
  display: none !important;
}

.dsh-invest-watchlist-root .is-popover-host > .is-rowmode-anchor > .dsh-invest-watchlist-rowmode {
  left: auto !important;
  right: 0 !important;
}

/* 详情在 tab/窗口里贴在表格下方;Vela 面板把它交给图表,不再在 body 里挤一行。 */
.dsh-invest-watchlist-root.is-vela-panel .dsh-invest-watchlist-content {
  min-height: 0;
}

/*
 * Vela dockStrip 里的详情:全宽横条,放在图表和底部栏之间。概览行排成网格,
 * 避免把一条 200px 的 strip 撑成纵向长表。
 */
.dsh-invest-watchlist-root.is-detail-strip {
  height: auto;
  max-height: 220px;
  min-height: 0;
  overflow: auto;
  border-top: 1px solid var(--wl-border);
  background: var(--wl-bg);
  container-type: normal;
}

.dsh-invest-watchlist-root.is-detail-strip .dsh-invest-watchlist-detail {
  max-height: none;
  min-height: 0;
  border-top: 0;
  padding: 6px 12px 8px;
}

.dsh-invest-watchlist-root.is-detail-strip .dsh-invest-watchlist-detail-rows {
  display: grid;
  grid-template-columns: repeat(3, minmax(150px, 1fr));
  gap: 0 18px;
}

.dsh-invest-watchlist-root.is-detail-strip .dsh-invest-watchlist-detail-tabs {
  margin-bottom: 4px;
}

.dsh-invest-watchlist-root.is-intl {
  --wl-up: #0ecb81;
  --wl-down: #f6465d;
}

/*
 * 烛台配色:涨跌色改成与宿主 K 线同一对状态令牌(绿涨红跌),不再用这张表自己
 * 的默认色。它不是一个新的宿主偏好,而是 GridPresentation.candleColors 落在
 * **读涨跌色的每一块**上的类(见 grid.ts 的 presentationClass)。
 *
 * 为什么不是只挂表根:表下面的汇总行与上方的状态行各读自己的 var(--wl-up),
 * 都不在表根里。只给表挂类的话,开关打开后「表里绿涨、汇总行红涨」—— 同一屏两套
 * 涨跌色。内联详情与 Vela 的详情条是另外两处,同样要挂。
 *
 * 声明在元素上也压过从根继承来的 .is-intl(继承值不是声明),所以烛台与
 * 宿主方向同时开时以烛台为准。
 */
.dsh-invest-watchlist-grid.is-candle-colors,
.dsh-invest-watchlist-root.is-detail-strip.is-candle-colors,
.dsh-invest-watchlist-detail.is-candle-colors,
.dsh-invest-watchlist-meta.is-candle-colors,
.dsh-invest-watchlist-summary.is-candle-colors {
  --wl-up: var(--dsw-alias-state-success-primary, #0ecb81);
  --wl-down: var(--dsw-alias-state-error-primary, #f6465d);
}

.dsh-invest-watchlist-root.is-compact {
  font-size: 12px;
}

.dsh-invest-watchlist-toolbar {
  display: flex;
  /* 显式写 0:这行必须占满宽度、从左边开始 —— 旧的那条规则用 margin-left:auto
     把它挤成了右对齐的 fit-content。 */
  margin-left: 0;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px;
  flex: none;
  height: 32px;
  padding: 0 8px;
  border-bottom: 1px solid var(--wl-border);
}

/* 弹层的定位锚:菜单/弹层跟着自己的图标走,不用算面板坐标。 */
.dsh-invest-watchlist-toolbar-anchor {
  position: relative;
  display: flex;
  flex: none;
}

.dsh-invest-watchlist-icon-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  color: var(--wl-text-soft);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  font: inherit;
  cursor: pointer;
}

.dsh-invest-watchlist-icon-button:hover {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-icon-button:disabled {
  opacity: 0.55;
  cursor: default;
}

.dsh-invest-watchlist-icon-button.is-open {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
  border-color: var(--wl-border);
}

.dsh-invest-watchlist-icon {
  width: 16px;
  height: 16px;
  display: block;
  flex: none;
}

.dsh-invest-watchlist-icon.is-spinning {
  animation: dsh-invest-watchlist-spin 0.9s linear infinite;
}

.dsh-invest-watchlist-glyph {
  font-size: 14px;
  line-height: 1;
  letter-spacing: 0.06em;
}

@keyframes dsh-invest-watchlist-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.dsh-invest-watchlist-toolbar .dsh-invest-watchlist-search {
  flex: 1 1 auto;
  min-width: 84px;
  height: 24px;
  padding: 2px 8px;
}

/*
 * 窄到连 placeholder 都放不下时(< 400px),placeholder 让位给这枚放大镜:
 * 输入框仍在、仍可聚焦,只是不再用一句话解释它是什么。
 */
.dsh-invest-watchlist-search-icon {
  display: none;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  color: var(--wl-text-mute);
}

/*
 * 分组下拉只在分组栏隐藏时出现(见文件末尾的容器查询)。默认隐藏:宽面板里
 * 分组栏已经回答了同一个问题。
 */
.dsh-invest-watchlist-group-select {
  display: none;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 104px;
  height: 24px;
  padding: 0 4px;
  color: var(--wl-text-soft);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
}

.dsh-invest-watchlist-title {
  font-weight: 600;
  white-space: nowrap;
}

.dsh-invest-watchlist-toolbar-anchor.is-group-anchor {
  order: -1;
}

.dsh-invest-watchlist-group-button {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
  height: 26px;
  max-width: 168px;
  padding: 0 8px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid transparent;
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.dsh-invest-watchlist-group-button:hover,
.dsh-invest-watchlist-group-button.is-open {
  border-color: var(--wl-border);
}

.dsh-invest-watchlist-group-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-watchlist-group-count {
  flex: none;
  color: var(--wl-text-mute);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-watchlist-group-chevron {
  flex: none;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-group-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: auto;
  left: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  width: 248px;
  max-height: 420px;
  overflow: auto;
  padding: 4px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
}

.dsh-invest-watchlist-group-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 7px 8px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 5px;
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-watchlist-group-menu-item:hover {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-group-menu-item.is-active {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
  font-weight: 600;
}

.dsh-invest-watchlist-filter-menu {
  right: 0;
  left: auto;
  width: 260px;
}

.dsh-invest-watchlist-filter-section {
  padding: 8px 8px 4px;
  color: var(--wl-text-mute);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.dsh-invest-watchlist-icon-button.is-filtered {
  color: var(--wl-accent);
}

/* 行模式按钮:比单图标宽一点,给 2×2 网格 + 展开箭头留位置。 */
.dsh-invest-watchlist-icon-button.is-rowmode {
  width: 42px;
  gap: 2px;
}

/*
 * 行模式弹层:深色/次级面板 + 极小的分区标签 + 选中打勾。宽度与左偏移由
 * surface 在打开时算(窄面板里夹在面板内),这里只负责外观。
 */
.dsh-invest-watchlist-rowmode {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 10px;
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.42);
}

.dsh-invest-watchlist-rowmode-section {
  padding: 7px 8px 4px;
  color: var(--wl-text-mute);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.dsh-invest-watchlist-rowmode-segment {
  display: flex;
  gap: 2px;
  margin: 0 2px 4px;
  padding: 2px;
  background: var(--wl-bg-hover);
  border-radius: 7px;
}

.dsh-invest-watchlist-rowmode-segment-button {
  flex: 1 1 0;
  height: 26px;
  padding: 0 8px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 5px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-watchlist-rowmode-segment-button:hover {
  color: var(--wl-text);
}

.dsh-invest-watchlist-rowmode-segment-button.is-active {
  color: var(--wl-text);
  background: color-mix(in srgb, var(--wl-text) 18%, transparent);
  font-weight: 600;
}

.dsh-invest-watchlist-rowmode-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 6px;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-watchlist-rowmode-item:hover {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-rowmode-item.is-active {
  color: var(--wl-text);
  font-weight: 600;
}

.dsh-invest-watchlist-rowmode-item.is-clear {
  color: var(--wl-accent);
}

.dsh-invest-watchlist-rowmode-check {
  flex: none;
  min-width: 12px;
  color: var(--wl-text);
  font-size: 12px;
  text-align: right;
}

.dsh-invest-watchlist-root.is-compact .dsh-invest-watchlist-rowmode-item,
.dsh-invest-watchlist-root.is-compact .dsh-invest-watchlist-rowmode-segment-button {
  font-size: 12px;
}

.dsh-invest-watchlist-group-menu-item.is-action {
  color: var(--wl-accent);
}

.dsh-invest-watchlist-group-separator {
  height: 1px;
  margin: 4px 2px;
  background: var(--wl-border);
}

.dsh-invest-watchlist-group-new {
  height: 28px;
  margin: 2px 4px;
  padding: 0 8px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-accent);
  border-radius: 5px;
  font: inherit;
  font-size: 12px;
}

.dsh-invest-watchlist-search {
  min-width: 120px;
  flex: 1 1 140px;
  padding: 5px 8px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font: inherit;
}

.dsh-invest-watchlist-search::placeholder {
  color: var(--wl-text-mute);
}

.dsh-invest-watchlist-button {
  padding: 4px 9px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font: inherit;
  cursor: pointer;
}

.dsh-invest-watchlist-button:hover {
  color: var(--wl-text);
  border-color: var(--wl-accent);
}

.dsh-invest-watchlist-button:disabled {
  opacity: 0.5;
  cursor: default;
}

.dsh-invest-watchlist-button.is-primary {
  color: #fff;
  background: var(--wl-accent-strong);
  border-color: var(--wl-accent-strong);
  font-weight: 500;
}

.dsh-invest-watchlist-button.is-primary:hover {
  color: #fff;
  background: var(--wl-accent);
  border-color: var(--wl-accent);
}

/*
 * 破坏性动作:用宿主的 error 令牌,不用 --wl-up —— 后者在 .is-intl(绿涨红跌)下
 * 是绿色,一个「移除」按钮在那种配色里会长得像「确认上涨」。
 */
.dsh-invest-watchlist-button.is-danger {
  color: var(--dsw-alias-state-error-primary, #f6465d);
  border-color: var(--dsw-alias-state-error-primary, #f6465d);
}

.dsh-invest-watchlist-button.is-danger:hover {
  color: #fff;
  background: var(--dsw-alias-state-error-primary, #f6465d);
  border-color: var(--dsw-alias-state-error-primary, #f6465d);
}

.dsh-invest-watchlist-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  color: var(--wl-text-mute);
  border-bottom: 1px solid var(--wl-border);
  font-size: 11px;
}

/*
 * 一行状态。用 block + inline 子节点而不是 flex:flex 容器上 text-overflow
 * 不生效,窄面板里会硬裁掉半个字符。单行 + 省略号是这里的全部要求。
 */
.dsh-invest-watchlist-meta {
  display: block;
  flex: none;
  height: 22px;
  padding: 0 10px;
  overflow: hidden;
  color: var(--wl-text-mute);
  border-bottom: 1px solid var(--wl-border);
  font-size: 11px;
  line-height: 22px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.dsh-invest-watchlist-meta-dot {
  color: var(--wl-text-mute);
  font-size: 9px;
  vertical-align: 1px;
}

.dsh-invest-watchlist-meta-dot.is-live {
  color: var(--wl-live);
}

.dsh-invest-watchlist-meta-dot.is-warn {
  color: var(--wl-warn);
}

.dsh-invest-watchlist-meta-state {
  color: var(--wl-text-soft);
  font-weight: 500;
}

.dsh-invest-watchlist-meta-avg.is-up {
  color: var(--wl-up);
}

.dsh-invest-watchlist-meta-avg.is-down {
  color: var(--wl-down);
}

.dsh-invest-watchlist-meta-venue {
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.dsh-invest-watchlist-meta-time {
  font-variant-numeric: tabular-nums;
}

/* 「行情比设置慢」只说事实，不用告警色：它不是故障，是上游的真实节奏。 */
.dsh-invest-watchlist-meta-slow {
  color: var(--wl-text-soft, inherit);
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-banner {
  margin: 6px 10px 0;
  padding: 6px 8px;
  color: var(--wl-text-soft);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 6px;
}

.dsh-invest-watchlist-banner.is-warning {
  border-color: #d99a2b;
}

.dsh-invest-watchlist-error {
  padding: 16px 12px;
  color: var(--wl-text-soft);
}

.dsh-invest-watchlist-error-title {
  color: var(--wl-up);
  font-weight: 600;
  margin-bottom: 6px;
}

.dsh-invest-watchlist-content {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  min-height: 0;
}

.dsh-invest-watchlist-sidebar {
  width: 136px;
  flex: none;
  padding: 8px 6px;
  border-right: 1px solid var(--wl-border);
  overflow: auto;
}

.dsh-invest-watchlist-group {
  display: block;
  width: 100%;
  padding: 5px 7px;
  margin-bottom: 2px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 6px;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.dsh-invest-watchlist-group.is-active {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-group.is-child {
  padding-left: 18px;
}

.dsh-invest-watchlist-group-meta {
  display: block;
  color: var(--wl-text-mute);
  font-size: 10px;
}

.dsh-invest-watchlist-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.dsh-invest-watchlist-table {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  min-height: 120px;
  /* 列放不下时横向滚动,而不是裁掉数字。 */
  overflow: auto;
  /*
   * 横向滚动条是可达性的一部分:列多时它必须看得见、抓得住,但 15px 的默认高度
   * 会吃掉一行。9px 是「能抓住」与「不抢空间」的折中,颜色取自面板边框。
   */
  scrollbar-width: thin;
  scrollbar-color: var(--wl-border) transparent;
}

/*
 * Grid 的横/纵滚动都在它自己的 tbody 上(见 grid-table.tsx 的注释),实际出现滚动条
 * 的是这个元素,不是外面的 .table。两条都写同一套尺寸,别让其中一条退化回默认。
 */
.dsh-invest-watchlist-grid .hcg-table > tbody {
  scrollbar-width: thin;
  scrollbar-color: var(--wl-border) transparent;
}

.dsh-invest-watchlist-table::-webkit-scrollbar,
.dsh-invest-watchlist-grid .hcg-table > tbody::-webkit-scrollbar {
  width: 9px;
  height: 9px;
}

.dsh-invest-watchlist-table::-webkit-scrollbar-thumb,
.dsh-invest-watchlist-grid .hcg-table > tbody::-webkit-scrollbar-thumb {
  background: var(--wl-border);
  border-radius: 5px;
}

.dsh-invest-watchlist-table::-webkit-scrollbar-track,
.dsh-invest-watchlist-grid .hcg-table > tbody::-webkit-scrollbar-track {
  background: transparent;
}

.dsh-invest-watchlist-grid {
  width: 100%;
  height: 100%;
  min-height: 120px;
  --hcg-font-family: var(--dsw-alias-font-family-base, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  --hcg-cell-font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
  --hcg-cell-font-size: 12px;
  --hcg-cell-color: var(--wl-text);
  --hcg-cell-background: transparent;
  --hcg-row-background: transparent;
  --hcg-background: transparent;
  --hcg-border-color: var(--wl-border);
  /*
   * 表头不铺底色:在面板底色上再压一层更深的色块只是噪音,表头与表体之间已经有
   * 一条 border 分隔。允许透明 —— 表头是独立的 thead,不压在滚动行上面。
   */
  --hcg-header-background: transparent;
  --hcg-header-color: var(--wl-text-mute);
  --hcg-header-font-family: var(--dsw-alias-font-family-base, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  --hcg-header-font-size: 10px;
  --hcg-header-font-weight: 500;
  --hcg-header-row-border-color: var(--wl-border);
  --hcg-row-border-color: var(--wl-border);
  --hcg-cell-hover-background: var(--wl-bg-hover);
  --hcg-cell-hover-color: var(--wl-text);
  --hcg-cell-hovered-row-background: var(--wl-bg-hover);
  --hcg-cell-hovered-row-color: var(--wl-text);
  /* 键盘焦点环用本插件强调色,而不是 Grid 的默认蓝。 */
  --hcg-focus-ring-color: var(--wl-accent);
  /* 自选表不是卡片:Grid 默认的 5px 圆角会让表头两角凭空变圆。 */
  --hcg-border-radius: 0;
}

.dsh-invest-watchlist-grid .hcg-container,
.dsh-invest-watchlist-grid .hcg-theme-default {
  --hcg-color: var(--wl-text);
  --hcg-background: transparent;
  --hcg-cell-color: var(--wl-text);
  --hcg-cell-background: transparent;
  --hcg-row-background: transparent;
  --hcg-row-even-background: transparent;
  --hcg-row-hover-background: var(--wl-bg-hover);
  --hcg-cell-hover-background: var(--wl-bg-hover);
  --hcg-cell-hovered-row-background: var(--wl-bg-hover);
  --hcg-table-background: transparent;
  --hcg-border-color: var(--wl-border);
  --hcg-row-border-color: var(--wl-border);
  --hcg-header-background: transparent;
  --hcg-header-color: var(--wl-text-mute);
  --hcg-header-row-border-color: var(--wl-border);
  color: var(--wl-text);
  background: transparent;
}

.dsh-invest-watchlist-grid .hcg-container {
  height: 100%;
}

.dsh-invest-watchlist-grid .hcg-container,
.dsh-invest-watchlist-grid .hcg-table,
.dsh-invest-watchlist-grid .hcg-table thead,
.dsh-invest-watchlist-grid .hcg-table thead tr,
.dsh-invest-watchlist-grid .hcg-table thead th {
  border-radius: 0 !important;
}

.dsh-invest-watchlist-grid .hcg-table,
.dsh-invest-watchlist-grid .hcg-table thead,
.dsh-invest-watchlist-grid .hcg-table tbody,
.dsh-invest-watchlist-grid .hcg-table tr,
.dsh-invest-watchlist-grid .hcg-table td {
  background-color: transparent !important;
  border-color: var(--wl-border) !important;
}

.dsh-invest-watchlist-grid .hcg-table thead th {
  background-color: transparent !important;
  color: var(--wl-text-mute) !important;
}

.dsh-invest-watchlist-grid .hcg-table td {
  color: var(--wl-text);
}

.dsh-invest-watchlist-grid .hcg-credits-text {
  color: var(--wl-text-mute) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody td {
  height: 40px !important;
  padding: 0 8px;
  border-color: var(--wl-border) !important;
  border-right: 0 !important;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
  /* 列的真实最小宽度在列定义里(grid.ts 的 COLUMN_MIN_WIDTHS,唯一一处)。 */
  min-width: 0;
  white-space: nowrap;
  /* 数字被裁时给省略号等于告诉用户「后面还有」;列宽已经保证放得下,这里只兜底。 */
  text-overflow: clip !important;
}

.dsh-invest-watchlist-grid.is-compact .hcg-table tbody td {
  height: 26px !important;
}

/*
 * 分组标题行。
 *
 * Grid Lite 的 table-layout 是 fixed,没有 colspan 的公开面;标题值写在第一个
 * 可见列里,其余单元格隐藏,第一列改成 block + 100% 宽撑满整行。行高
 * 不在这里改 —— 虚拟化按第一行实测高度排版,任何行高差异都会让滚动错位。
 */
.dsh-invest-watchlist-grid tr.is-section > td {
  display: none !important;
}

.dsh-invest-watchlist-grid tr.is-section > td:first-child {
  display: block !important;
  width: 100% !important;
  background-color: var(--wl-bg-hover) !important;
  overflow: visible;
}

.dsh-invest-watchlist-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 100%;
  color: var(--wl-text-mute);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}

.dsh-invest-watchlist-section-count {
  color: var(--wl-text-mute);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0;
}

.dsh-invest-watchlist-grid .hcg-table thead th {
  height: 30px !important;
  padding: 0 8px;
  background: transparent !important;
  border-color: var(--wl-border) !important;
  border-right: 0 !important;
  color: var(--wl-text-mute) !important;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  min-width: 0;
  white-space: nowrap;
  position: sticky;
  top: 0;
  z-index: 2;
}

.dsh-invest-watchlist-grid .hcg-table thead th .hcg-header-cell-content {
  white-space: nowrap;
  text-overflow: clip;
}

/*
 * 表头排序:可点的列显示指针,当前排序列在标题后面带一枚 ▲/▼。
 * 箭头是 GridTable 插进 .hcg-header-cell-content 的真实元素(不是 ::after)——
 * 读屏/测试与可见性走同一条路径,也省得跟 Grid 的表头重绘抢伪元素。
 */
.dsh-invest-watchlist-grid .hcg-table thead th.is-sortable {
  cursor: pointer;
}

.dsh-invest-watchlist-grid .hcg-table thead th.is-sortable:hover {
  color: var(--wl-text) !important;
}

/* 键盘焦点:表头是 Tab 可到的按钮语义,焦点环必须看得见。 */
.dsh-invest-watchlist-grid .hcg-table thead th.is-sortable:focus-visible {
  outline: 2px solid var(--wl-accent);
  outline-offset: -2px;
  color: var(--wl-text) !important;
}

.dsh-invest-watchlist-sort-caret {
  margin-left: 3px;
  color: var(--wl-accent);
  font-size: 8px;
  line-height: 1;
  vertical-align: middle;
}

/*
 * 点一下数字就留下的那一圈蓝框是 Grid 的单元格焦点环(box-shadow: inset ...):
 * 它表达的是「焦点在这个格子上」,而用户读到的是「这个格子被选中了」。选中由行
 * 样式(is-selected + 左侧竖条)表达;键盘焦点由网格容器上的 :focus-visible 环
 * 表达,所以这里把单元格的框整个去掉。
 */
.dsh-invest-watchlist-grid .hcg-table tbody .hcg-cell:focus,
.dsh-invest-watchlist-grid .hcg-table tbody .hcg-cell:focus-visible {
  box-shadow: none !important;
  outline: none !important;
}

/* 数值列的数字与表头同向(右对齐):表头左对齐、数字右对齐时列会读歪。 */
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:price"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:pct"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:chg"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:amount"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:turnover"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:vr"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:funding"] .hcg-header-cell-content {
  text-align: right;
}

/* 第一列吸附:横向滚动时名称一直在。背景必须不透明。 */
.dsh-invest-watchlist-grid .hcg-table > tbody > tr {
  /*
   * 库把行设成 overflow:hidden —— 那会让最近的滚动祖先变成行自己,td 的
   * position:sticky 就永远不生效。横向滚动由 tbody/视口承担,行不需要裁剪。
   */
  overflow: visible;
}

.dsh-invest-watchlist-grid .hcg-table tbody td:first-child,
.dsh-invest-watchlist-grid .hcg-table thead th:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--wl-surface) !important;
}

.dsh-invest-watchlist-grid .hcg-table thead th:first-child {
  z-index: 3;
  /*
   * 表头其余格子是透明的,但吸附的这一格不能:横向滚动时右侧表头会从它底下滑过。
   * 用面板自己的底色(= 看起来和透明一样,面板换了主题也跟着换)。
   */
  background: var(--wl-surface) !important;
  /*
   * 表头整体被 Grid 用 translateX(-scrollLeft) 平移,平移之后这里的 sticky 就不再生效
   * (thead 不是滚动口)。反向抵消同一个偏移,名称列的表头才和名称列的数据格一起粘住。
   * 变量由 GridTable 在 tbody 的 scroll 上写。
   */
  transform: translateX(var(--wl-sticky-x, 0px));
}

.dsh-invest-watchlist-grid .hcg-table tbody tr:hover td {
  /* 只能改 background-color:background 简写会把 spark 的内联 background-image 清掉。 */
  background-color: var(--wl-bg-hover) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr.is-selected td {
  background-color: rgba(77, 107, 254, 0.12) !important;
  background-color: color-mix(in srgb, var(--wl-accent) 14%, transparent) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr.is-selected td:first-child {
  box-shadow: inset 2px 0 0 var(--wl-accent);
}

/*
 * 吸附列上的 hover/选中底色不能是半透明的 color-mix(…, transparent):横滚时
 * 下面的数字会透出来。这里把同一份色叠到不透明的 --wl-surface 上。
 */
.dsh-invest-watchlist-grid .hcg-table tbody tr:hover td:first-child,
.dsh-invest-watchlist-grid .hcg-table tbody tr:focus-within td:first-child {
  background-color: color-mix(in srgb, var(--wl-text) 7%, var(--wl-surface)) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr.is-selected td:first-child {
  background-color: color-mix(in srgb, var(--wl-accent) 14%, var(--wl-surface)) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr:focus-within td {
  background-color: rgba(77, 107, 254, 0.08) !important;
}

/*
 * 只有**键盘**焦点才在行里画左侧竖条。鼠标点过的行由 is-selected 画同一条竖条;
 * 不加 :has(:focus-visible) 的话点一下就同时出现「选中」与「焦点」两条一模一样的
 * 标记,分不清哪个是选中的票。单元格自己的焦点框已在上面的覆盖里去掉。
 */
.dsh-invest-watchlist-grid:has(.hcg-cell:focus-visible) .hcg-table tbody tr:focus-within td:first-child {
  box-shadow: inset 2px 0 0 var(--wl-accent);
}

.dsh-invest-watchlist-grid .hcg-table tbody tr {
  cursor: default;
}

.dsh-invest-watchlist-name {
  display: flex;
  align-items: center;
  gap: 5px;
  font-family: var(--dsw-alias-font-family-base, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.15;
  color: var(--wl-text);
}

/*
 * 每行的状态点:状态列被宽度裁掉时,过期/延迟行仍要与实时行区分开。颜色只表达
 * 状态,不表达涨跌;title/aria-label 由 Grid 的 name formatter 写成状态词。
 */
.dsh-invest-watchlist-row-status {
  flex: none;
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--wl-text-mute, #8a8f98);
}

.dsh-invest-watchlist-row-status.is-live {
  background: #0ecb81;
}

.dsh-invest-watchlist-row-status.is-delayed {
  background: #d99a2b;
}

.dsh-invest-watchlist-row-status.is-stale {
  background: #f6465d;
}

.dsh-invest-watchlist-row-status.is-simulated {
  background: #a78bfa;
}

.dsh-invest-watchlist-code {
  margin-top: 1px;
  color: var(--wl-text-mute);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  letter-spacing: 0.2px;
  line-height: 1.15;
}

.dsh-invest-watchlist-symbol {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-watchlist-symbol-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-watchlist-symbol .dsh-invest-watchlist-name {
  display: block;
  font-family: var(--dsw-alias-font-family-base, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.15;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-watchlist-asset-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex: none;
  border-radius: 999px;
  background: #2b2f3a;
  color: #fff;
  font-family: var(--dsw-alias-font-family-base, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
}

.dsh-invest-watchlist-asset-icon.is-logo {
  display: inline-block;
  padding: 0;
  background-color: var(--wl-bg-soft);
  background-position: center;
  background-repeat: no-repeat;
  background-size: cover;
}

.dsh-invest-watchlist-asset-icon.asset-btc { background: #f7931a; }
.dsh-invest-watchlist-asset-icon.asset-eth { background: #627eea; }
.dsh-invest-watchlist-asset-icon.asset-sol { background: linear-gradient(135deg, #9945ff, #14f195); color: #0b0b0f; }
.dsh-invest-watchlist-asset-icon.asset-bnb { background: #f3ba2f; color: #1a1a1a; }
.dsh-invest-watchlist-asset-icon.asset-xrp { background: #23292f; }

.dsh-invest-watchlist-empty {
  padding: 24px 12px;
  color: var(--wl-text-mute);
  text-align: center;
}

.dsh-invest-watchlist-empty-action {
  display: inline-block;
  margin-top: 10px;
  padding: 6px 12px;
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  background: transparent;
  color: var(--wl-text);
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-watchlist-empty-action:hover {
  background: var(--wl-hover);
}


.dsh-invest-watchlist-detail {
  flex: none;
  max-height: 46%;
  min-height: 96px;
  overflow: auto;
  border-top: 1px solid var(--wl-border);
  padding: 6px 10px 10px;
}

.dsh-invest-watchlist-detail-empty {
  color: var(--wl-text-mute);
  padding: 10px 0;
}

.dsh-invest-watchlist-detail-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 6px;
}

.dsh-invest-watchlist-detail-tab {
  padding: 3px 8px;
  color: var(--wl-text-mute);
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  font: inherit;
  cursor: pointer;
}

.dsh-invest-watchlist-detail-tab.is-active {
  color: var(--wl-text);
  border-bottom-color: var(--wl-accent);
}

.dsh-invest-watchlist-detail-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 4px;
}

.dsh-invest-watchlist-detail-name {
  font-weight: 600;
}

/*
 * 详情 · 概览。旧的五档盘口是**编出来的**数据,已经连同它的 book-* 规则一起删掉:
 * 一段没有标价的深度图比空白更危险 —— 它看起来像交易所的盘口。
 */
.dsh-invest-watchlist-detail-identity {
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-detail-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsh-invest-watchlist-detail-venue {
  display: inline-block;
  padding: 1px 6px;
  color: var(--wl-text-mute);
  border: 1px solid var(--wl-border);
  border-radius: 4px;
  font-size: 10px;
  letter-spacing: 0.04em;
}

.dsh-invest-watchlist-detail-quote {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.dsh-invest-watchlist-detail-price {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-detail-change {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-detail-price.is-up,
.dsh-invest-watchlist-detail-change.is-up {
  color: var(--wl-up);
}

.dsh-invest-watchlist-detail-price.is-down,
.dsh-invest-watchlist-detail-change.is-down {
  color: var(--wl-down);
}

.dsh-invest-watchlist-detail-rows {
  margin-top: 4px;
}

.dsh-invest-watchlist-detail-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  line-height: 1.7;
}

/* 行标签与 .hint 同字号/同色,但不带那 4px 上边距(行距已经给过了)。 */
.dsh-invest-watchlist-detail-label {
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-detail-value {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-spark {
  width: 100%;
  height: 72px;
  display: block;
}

.dsh-invest-watchlist-hint {
  color: var(--wl-text-mute);
  font-size: 11px;
  margin-top: 4px;
}

.dsh-invest-watchlist-menu {
  position: fixed;
  z-index: 60;
  min-width: 160px;
  padding: 4px;
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
  /*
   * 行菜单 portal 到 body:它继承的是宿主 body 的字号,不再是面板的 13px。
   * 不写这一行的话,同一个面板里的右键菜单比「更多」菜单大一号。
   */
  font-size: 13px;
}

/* 紧凑密度:portal 的菜单靠 is-compact,面板内的「更多」靠根的 is-compact。 */
.dsh-invest-watchlist-menu.is-compact,
.dsh-invest-watchlist-root.is-compact .dsh-invest-watchlist-menu {
  font-size: 12px;
}

/*
 * 挂在触发器下面的菜单(「更多」)。位置由触发器决定,不用算坐标,也不用 portal:
 * 它是这个面板的一部分,z-index 只要压过表格。
 */
.dsh-invest-watchlist-menu.is-anchored {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  left: auto;
  min-width: 196px;
  background: var(--wl-bg-soft);
}

.dsh-invest-watchlist-menu-item {
  display: block;
  width: 100%;
  padding: 5px 8px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 5px;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.dsh-invest-watchlist-menu-item:hover {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-columns {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 55;
  /*
   * 一行一列:勾选框 + 名称 + 宽度 + 上/下。220px 是这五件东西加得下的宽度 ——
   * 再宽会在 360px 的面板里溢出,再窄名称就被裁成省略号,而名称是这一行的主键。
   */
  width: 220px;
  max-height: 340px;
  overflow: auto;
  padding: 6px;
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
}

/* 一行一列:勾选框 · 名称 · 宽度 · 上移 · 下移(排序已移到表头,不再占一行)。 */
.dsh-invest-watchlist-check {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 48px 24px 24px;
  align-items: center;
  gap: 6px;
  padding: 3px 4px;
  color: var(--wl-text-soft);
  font-size: 12px;
}

.dsh-invest-watchlist-check-label {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.dsh-invest-watchlist-columns .dsh-invest-watchlist-icon-button {
  width: 20px;
  height: 20px;
  font-size: 10px;
}

.dsh-invest-watchlist-columns .dsh-invest-watchlist-icon {
  width: 14px;
  height: 14px;
}

.dsh-invest-watchlist-width {
  width: 100%;
  min-width: 0;
  height: 22px;
  padding: 0 3px;
  color: var(--wl-text-soft);
  background: var(--wl-bg-hover);
  border: 1px solid var(--wl-border);
  border-radius: 4px;
  font: inherit;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/*
 * 移除确认:覆盖在面板内的一块半透明幕布 + 一个小弹层。根是 position: relative,
 * 所以 absolute 就够 —— 不用 fixed(容器查询的根会变成 fixed 的包含块)。
 */
.dsh-invest-watchlist-confirm {
  position: absolute;
  inset: 0;
  z-index: 70;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: rgba(0, 0, 0, 0.32);
}

.dsh-invest-watchlist-confirm-box {
  width: min(280px, 100%);
  padding: 12px;
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.36);
}

.dsh-invest-watchlist-confirm-title {
  margin-bottom: 10px;
  color: var(--wl-text);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.dsh-invest-watchlist-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.dsh-invest-watchlist-toast {
  position: absolute;
  right: 12px;
  bottom: 52px;
  z-index: 55;
  max-width: 70%;
  padding: 6px 10px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
  font-size: 12px;
}

.dsh-invest-watchlist-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  color: var(--wl-text-mute);
  border-top: 1px solid var(--wl-border);
  font-size: 11px;
}

.dsh-invest-watchlist-footer a {
  color: inherit;
}

/*
 * 分组栏与分组下拉是**同一个**判断的两面:一个容器查询同时决定谁出现。分成两处
 * (或用表格视口宽度去推)会让两者同时出现或同时消失。
 */
@container (max-width: 559px) {
  .dsh-invest-watchlist-sidebar {
    display: none;
  }

  .dsh-invest-watchlist-group-select {
    display: block;
  }

  .dsh-invest-watchlist-detail {
    max-height: 58%;
  }
}

/*
 * 更窄(< 400px):工具栏已经放不下「搜索代码 / 名称」这句话。占位文字让位给
 * 放大镜,下拉收窄 —— 搜索仍然是第一个可聚焦的控件,只是不再用一行字占地方。
 *
 * 这条只管 tab / 工作台窗口的工具栏(容器就是面板根)。Vela 侧栏的工具栏另有
 * 自己的宽度(面板宽减去标题与右侧按钮),见文件末尾的 is-chrome 容器查询 ——
 * 否则 520px 的面板会按 363px 的工具栏宽误判成「比 400 还窄」。
 */
@container (max-width: 399px) {
  .dsh-invest-watchlist-root:not(.is-chrome) .dsh-invest-watchlist-search-icon {
    display: inline-flex;
  }

  .dsh-invest-watchlist-root:not(.is-chrome) .dsh-invest-watchlist-toolbar .dsh-invest-watchlist-search {
    flex: 1 1 40px;
  }

  .dsh-invest-watchlist-root:not(.is-chrome) .dsh-invest-watchlist-toolbar .dsh-invest-watchlist-search::placeholder {
    color: transparent;
  }

  .dsh-invest-watchlist-group-select {
    max-width: 72px;
  }
}

/*
 * Vela 侧栏的工具栏宽度是「面板宽 - 面板标题 - 最大化/关闭按钮」,比面板本身窄
 * 150px 左右。320px 的面板只剩约 160px:搜索退成「放大镜 + 36px 输入框」,
 * 否则分组/搜索/更多三件都放不下,会盖住 Vela 自己的关闭按钮。
 * 180px 而不是 240px:400px 的面板工具栏还有 239px,那里放得下 placeholder。
 */
@container (max-width: 180px) {
  .dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-search {
    flex: 1 1 36px;
    min-width: 36px;
    padding: 2px 4px;
    box-sizing: border-box;
  }

  .dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-search-icon {
    display: inline-flex;
  }

  .dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-search::placeholder {
    color: transparent;
  }

  .dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-group-button {
    max-width: 88px;
  }

  .dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-toolbar {
    gap: 2px;
  }
}

/* 只给读屏看的文本(刷新状态):不占位、不可见,但仍然是 live region 的内容。 */
.dsh-invest-watchlist-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/*
 * 键盘可见的焦点环:宿主没有全局焦点样式,不给的话 Tab 走一遍看不出在哪。
 * 网格本身(而不是单元格)是这里的焦点面:单元格的焦点框见上面的覆盖 —— 鼠标点过
 * 的数字不该一直挂着蓝框。
 */
.dsh-invest-watchlist-button:focus-visible,
.dsh-invest-watchlist-icon-button:focus-visible,
.dsh-invest-watchlist-menu-item:focus-visible,
.dsh-invest-watchlist-group:focus-visible,
.dsh-invest-watchlist-detail-tab:focus-visible,
.dsh-invest-watchlist-search:focus-visible,
.dsh-invest-watchlist-group-select:focus-visible,
.dsh-invest-watchlist-width:focus-visible,
.dsh-invest-watchlist-check input:focus-visible,
.dsh-invest-watchlist-grid:focus-visible {
  outline: 2px solid var(--wl-accent);
  outline-offset: -1px;
}

/* 表格设置弹层:portal 到 body,所以根上挂一份菜单令牌。 */
.dsh-invest-watchlist-settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.55);
}

.dsh-invest-watchlist-settings {
  display: flex;
  width: min(900px, calc(100vw - 48px));
  height: min(620px, calc(100vh - 48px));
  overflow: hidden;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 12px;
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.5);
}

.dsh-invest-watchlist-settings-nav {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 4px;
  width: 210px;
  padding: 20px 12px;
  background: color-mix(in srgb, var(--wl-text) 4%, var(--wl-bg-soft));
  border-right: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-settings-brand {
  margin: 0 8px 16px;
  font-size: 17px;
  font-weight: 700;
}

.dsh-invest-watchlist-settings-tab {
  padding: 9px 12px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 7px;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-watchlist-settings-tab:hover {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-settings-tab.is-active {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
  font-weight: 600;
}

.dsh-invest-watchlist-settings-body {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  padding: 22px 26px 26px;
  overflow: auto;
}

.dsh-invest-watchlist-settings-close {
  position: absolute;
  top: 14px;
  right: 16px;
  width: 26px;
  height: 26px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 6px;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.dsh-invest-watchlist-settings-close:hover {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-settings-heading.has-action {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.dsh-invest-watchlist-settings-heading.has-action .dsh-invest-watchlist-settings-reset {
  flex: none;
  margin-top: 0;
}

/* 标题右侧的动作组:两个导入入口并排,间距由这里给。 */
.dsh-invest-watchlist-settings-actions {
  display: flex;
  flex: none;
  gap: 6px;
}

.dsh-invest-watchlist-settings-heading h3 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
}

.dsh-invest-watchlist-settings-heading span {
  display: block;
  margin-top: 3px;
  color: var(--wl-text-mute);
  font-size: 12px;
}

.dsh-invest-watchlist-settings-preview {
  margin: 16px 0 22px;
  overflow: hidden;
  background: var(--wl-bg);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
}

.dsh-invest-watchlist-settings-preview-row {
  display: flex;
  gap: 10px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--wl-border);
  font-size: 11px;
}

.dsh-invest-watchlist-settings-preview-row:last-child {
  border-bottom: 0;
}

.dsh-invest-watchlist-settings-preview-row.is-head {
  color: var(--wl-text-mute);
  background: var(--wl-bg-soft);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.dsh-invest-watchlist-settings-preview-row span {
  flex: 1 1 0;
  min-width: 0;
  text-align: right;
}

.dsh-invest-watchlist-settings-preview-row span.is-left,
.dsh-invest-watchlist-settings-preview-row span:first-child {
  text-align: left;
}

.dsh-invest-watchlist-settings-columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 26px;
}

.dsh-invest-watchlist-settings-columns h4,
.dsh-invest-watchlist-settings-section h4 {
  margin: 0 0 8px;
  color: var(--wl-text-mute);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.dsh-invest-watchlist-settings-column {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 3px 8px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-settings-grip {
  color: var(--wl-text-mute);
  cursor: grab;
}

.dsh-invest-watchlist-settings-lock {
  width: 13px;
  font-size: 10px;
  text-align: center;
  opacity: 0.65;
}

.dsh-invest-watchlist-settings-column-name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-watchlist-settings-column-tag {
  flex: none;
  padding: 2px 6px;
  color: var(--wl-text-mute);
  background: var(--wl-bg-soft);
  border-radius: 4px;
  font-size: 10px;
  line-height: 1.4;
  white-space: nowrap;
}

.dsh-invest-watchlist-settings-column-group h5 {
  margin: 12px 0 4px;
  color: var(--wl-text-mute);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
}

.dsh-invest-watchlist-settings-column.is-add {
  cursor: pointer;
}

.dsh-invest-watchlist-settings-column-check {
  flex: none;
  color: var(--wl-accent);
  font-size: 13px;
}

.dsh-invest-watchlist-settings-hint {
  margin: 8px 0 0;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-settings-toggle small {
  display: block;
  margin-top: 2px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-settings-toggle.is-locked {
  color: var(--wl-text-mute);
}

.dsh-invest-watchlist-settings-toggle.is-locked > svg {
  flex: none;
}

/*
 * 不可用的开关(今天的数据源给不出这一列):整行变次要色,勾选框保留在原位 ——
 * 移除会让「暂时不可用」和「没有这个设置」看起来一样。
 */
.dsh-invest-watchlist-settings-toggle.is-disabled {
  color: var(--wl-text-mute);
}

.dsh-invest-watchlist-settings-toggle input:disabled {
  cursor: not-allowed;
}

/* 开关后面的一行注解(为什么不可用 / 需要先开哪一项)。 */
.dsh-invest-watchlist-settings-note {
  margin: 4px 0 0;
  padding-bottom: 8px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

/*
 * 导入结果:在设置弹层里、遮罩之上。成功与失败共用这一条 —— 结果由文字说明,
 * 不靠颜色(单色 / 色弱环境里颜色不携带信息)。
 */
.dsh-invest-watchlist-settings-import-result {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 8px;
}

.dsh-invest-watchlist-settings-import-result > .dsh-invest-watchlist-settings-import-notice {
  flex: 1 1 auto;
  margin: 0;
}

.dsh-invest-watchlist-settings-import-result > .dsh-invest-watchlist-settings-reset {
  flex: 0 0 auto;
  margin-top: 0;
}

.dsh-invest-watchlist-settings-import-notice {
  margin: 8px 0 0;
  padding: 6px 8px;
  color: var(--wl-text);
  background: var(--wl-surface-soft);
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font-size: 11px;
}

.dsh-invest-watchlist-settings-reset {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 10px;
  padding: 6px 10px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-watchlist-settings-search {
  width: 100%;
  height: 30px;
  margin-bottom: 8px;
  padding: 0 9px;
  color: var(--wl-text);
  background: var(--wl-bg);
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
}

.dsh-invest-watchlist-settings-empty {
  color: var(--wl-text-mute);
  font-size: 12px;
}

.dsh-invest-watchlist-settings-section {
  margin-top: 8px;
  padding: 12px 14px;
  border: 1px solid var(--wl-border);
  border-radius: 8px;
}

.dsh-invest-watchlist-settings-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 0;
  border-bottom: 1px solid var(--wl-border);
  font-size: 13px;
}

.dsh-invest-watchlist-settings-field:last-child {
  border-bottom: 0;
}

.dsh-invest-watchlist-settings-segment {
  display: inline-flex;
  padding: 2px;
  background: var(--wl-bg);
  border: 1px solid var(--wl-border);
  border-radius: 7px;
}

.dsh-invest-watchlist-settings-segment button {
  padding: 5px 12px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 5px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-watchlist-settings-segment button.is-active {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
  font-weight: 600;
}

.dsh-invest-watchlist-settings-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid var(--wl-border);
  font-size: 13px;
}

.dsh-invest-watchlist-settings-toggle:last-child {
  border-bottom: 0;
}

/*
 * 工具栏预览:一行控件缩略。用与真实工具栏同一份键序画,只换字号与省略号 ——
 * 它回答「这行现在长什么样」,不改任何东西。
 */
.dsh-invest-watchlist-settings-hotbar-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px;
  background: var(--wl-bg);
  border: 1px solid var(--wl-border);
  border-radius: 7px;
}

.dsh-invest-watchlist-settings-hotbar-chip {
  max-width: 140px;
  padding: 4px 8px;
  overflow: hidden;
  color: var(--wl-text-soft);
  background: var(--wl-bg-hover);
  border-radius: 5px;
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* 隐藏的控件仍在顺序里:预览只是把它压暗,不假装它不存在。 */
.dsh-invest-watchlist-settings-hotbar-chip.is-off {
  color: var(--wl-text-mute);
  background: transparent;
  border: 1px dashed var(--wl-border);
  text-decoration: line-through;
}

.dsh-invest-watchlist-settings-hotbar-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 3px 8px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-settings-hotbar-row.is-dragging {
  opacity: 0.55;
}

.dsh-invest-watchlist-settings-hotbar-label {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  cursor: pointer;
}

.dsh-invest-watchlist-settings-hotbar-row:focus-visible {
  outline: 1px solid var(--wl-accent);
  outline-offset: -1px;
}

.dsh-invest-watchlist-settings-watchlists {
  border: 1px solid var(--wl-border);
  border-radius: 8px;
}

.dsh-invest-watchlist-settings-watchlist {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--wl-border);
  font-size: 13px;
}

.dsh-invest-watchlist-settings-watchlist:last-child {
  border-bottom: 0;
}

.dsh-invest-watchlist-settings-watchlist.is-draggable {
  cursor: grab;
}

.dsh-invest-watchlist-settings-watchlist.is-dragging {
  opacity: 0.55;
}

.dsh-invest-watchlist-settings-watchlist:focus-visible {
  outline: 1px solid var(--wl-accent);
  outline-offset: -1px;
}

.dsh-invest-watchlist-settings-count {
  flex: none;
  color: var(--wl-text-mute);
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-settings-select {
  height: 30px;
  padding: 0 8px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
}

.dsh-invest-watchlist-settings-new-group {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.dsh-invest-watchlist-settings-new-group .dsh-invest-watchlist-settings-search {
  margin: 0;
}

/* 本地呈现开关 */
.dsh-invest-watchlist-root.is-monochrome-icons .dsh-invest-watchlist-asset-icon {
  filter: grayscale(1);
  opacity: 0.8;
}

.dsh-invest-watchlist-root.is-hide-icons .dsh-invest-watchlist-asset-icon {
  display: none;
}

.dsh-invest-watchlist-root.hotbar-no-group .is-group-anchor,
.dsh-invest-watchlist-root.hotbar-no-group .dsh-invest-watchlist-group-tabs,
.dsh-invest-watchlist-root.hotbar-no-search .is-search,
.dsh-invest-watchlist-root.hotbar-no-filter .is-filter-anchor,
.dsh-invest-watchlist-root.hotbar-no-rowmode .is-rowmode-anchor,
.dsh-invest-watchlist-root.hotbar-no-columns .is-columns-anchor,
.dsh-invest-watchlist-root.hotbar-no-more .is-more-anchor {
  display: none !important;
}

/*
 * 汇总行:表格下方、详情上方的一行合计。固定高度而不是弹性:它不该和表格抢
 * 滚动空间,也不该在行数变化时让下方的详情抖动。
 */
.dsh-invest-watchlist-summary-inline.is-candle-colors {
  --wl-up: var(--dsw-alias-state-success-primary, #0ecb81);
  --wl-down: var(--dsw-alias-state-error-primary, #f6465d);
}

.dsh-invest-watchlist-summary-inline {
  display: inline-flex;
  align-items: baseline;
  gap: 12px;
  vertical-align: baseline;
}

.dsh-invest-watchlist-summary-inline .dsh-invest-watchlist-summary-count {
  margin-right: 0;
}

.dsh-invest-watchlist-summary {
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  height: 28px;
  padding: 0 10px;
  color: var(--wl-text-soft);
  border-bottom: 1px solid var(--wl-border);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/* 只数靠左,数值靠右:同一个数字在折行时不会被拆成两段。 */
.dsh-invest-watchlist-summary-count {
  margin-right: auto;
  color: var(--wl-text-mute);
  white-space: nowrap;
}

.dsh-invest-watchlist-summary-pct.is-up {
  color: var(--wl-up);
}

.dsh-invest-watchlist-summary-pct.is-down {
  color: var(--wl-down);
}

.dsh-invest-watchlist-summary-amount {
  color: var(--wl-text);
}


/* 批量加入自选 */
.dsh-invest-watchlist-batch {
  display: flex;
  flex-direction: column;
  width: min(560px, calc(100vw - 48px));
  height: auto;
  max-height: min(560px, calc(100vh - 48px));
  padding: 20px 22px;
}

.dsh-invest-watchlist-batch-head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 28px;
}

.dsh-invest-watchlist-batch-head h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 650;
}

.dsh-invest-watchlist-batch-hint {
  margin: 6px 0 12px;
  color: var(--wl-text-mute);
  font-size: 12px;
}

.dsh-invest-watchlist-batch-input {
  width: 100%;
  min-height: 116px;
  padding: 10px 12px;
  color: var(--wl-text);
  background: var(--wl-bg);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  font: inherit;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
  resize: vertical;
}

.dsh-invest-watchlist-batch-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 10px;
  color: var(--wl-text-soft);
  font-size: 12px;
}

.dsh-invest-watchlist-batch-meta label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.dsh-invest-watchlist-batch-meta select {
  height: 26px;
  padding: 0 6px;
  color: var(--wl-text);
  background: var(--wl-bg);
  border: 1px solid var(--wl-border);
  border-radius: 5px;
  font: inherit;
  font-size: 12px;
}

.dsh-invest-watchlist-batch-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 110px;
  margin-top: 10px;
  overflow: auto;
}

.dsh-invest-watchlist-batch-chip {
  padding: 3px 7px;
  color: var(--wl-text-soft);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 999px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
}

.dsh-invest-watchlist-batch-chip.is-duplicate {
  opacity: 0.45;
  text-decoration: line-through;
}

.dsh-invest-watchlist-batch-empty {
  color: var(--wl-text-mute);
  font-size: 12px;
}

.dsh-invest-watchlist-batch-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}


/* 添加标的:参考 screenshots/add.png */
.dsh-invest-watchlist-add-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1300;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.62);
}

.dsh-invest-watchlist-adddialog {
  display: flex;
  flex-direction: column;
  width: min(1180px, calc(100vw - 48px));
  height: min(760px, calc(100vh - 48px));
  overflow: hidden;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 14px;
  box-shadow: 0 30px 90px rgba(0, 0, 0, 0.6);
}

.dsh-invest-watchlist-add-search {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: none;
  height: 68px;
  padding: 0 20px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-add-search-icon {
  color: var(--wl-text-mute);
  font-size: 24px;
  line-height: 1;
}

.dsh-invest-watchlist-add-chip {
  padding: 5px 10px;
  color: var(--wl-text);
  background: var(--wl-bg-hover);
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  font-weight: 600;
}

.dsh-invest-watchlist-add-search input {
  flex: 1 1 auto;
  min-width: 0;
  height: 36px;
  color: var(--wl-text);
  background: transparent;
  border: 0;
  outline: none;
  font: inherit;
  font-size: 22px;
  font-weight: 500;
}

.dsh-invest-watchlist-add-search input::placeholder {
  color: var(--wl-text-mute);
}

.dsh-invest-watchlist-add-results {
  flex: none;
  color: var(--wl-text-mute);
  font-size: 13px;
}

.dsh-invest-watchlist-add-indexing {
  display: inline-block;
  margin-left: 6px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-add-manual {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 0 16px 10px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-add-manual input {
  flex: 1 1 auto;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  color: var(--wl-text);
  background: var(--wl-bg-hover);
  border: 1px solid var(--wl-border);
  border-radius: 7px;
  outline: none;
  font: inherit;
  font-size: 13px;
}

.dsh-invest-watchlist-add-manual input::placeholder {
  color: var(--wl-text-mute);
}

.dsh-invest-watchlist-add-manual-action {
  flex: none;
  height: 32px;
  padding: 0 12px;
  color: var(--wl-text);
  background: var(--wl-bg-hover);
  border: 1px solid var(--wl-border);
  border-radius: 7px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.dsh-invest-watchlist-add-manual-action:hover {
  background: var(--wl-bg);
}

.dsh-invest-watchlist-add-manual-error {
  flex: none;
  margin: 0;
  padding: 0 16px 10px;
  color: var(--dsw-alias-state-error-primary, #f6465d);
  font-size: 12px;
}

.dsh-invest-watchlist-add-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
  height: 48px;
  padding: 0 16px;
  overflow-x: auto;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-add-star,
.dsh-invest-watchlist-add-tab {
  flex: none;
  padding: 6px 13px;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  border-radius: 7px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.dsh-invest-watchlist-add-star.is-active,
.dsh-invest-watchlist-add-tab.is-active {
  color: var(--wl-text);
  background: var(--wl-bg-hover);
  font-weight: 600;
}

.dsh-invest-watchlist-add-market {
  height: 30px;
  margin-left: auto;
  padding: 0 10px;
  color: var(--wl-text-soft);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 7px;
  font: inherit;
  font-size: 12px;
}

.dsh-invest-watchlist-add-body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.dsh-invest-watchlist-add-list {
  flex: 1 1 56%;
  min-width: 0;
  padding: 14px 18px 18px;
  overflow: auto;
  border-right: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-add-section {
  padding: 8px 2px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-add-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 58px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: default;
}

.dsh-invest-watchlist-add-row:hover,
.dsh-invest-watchlist-add-row.is-focused {
  background: var(--wl-bg-hover);
}

/*
 * 多选按钮统一成 15px 的自绘方框。原生 checkbox 在 macOS/Windows 上尺寸和
 * 基线差异很大,放在列设置这种三列网格里会把标签和宽度输入挤歪。
 */
.dsh-invest-watchlist-check input[type='checkbox'],
.dsh-invest-watchlist-settings-column input[type='checkbox'],
.dsh-invest-watchlist-add-row input[type='checkbox'],
.dsh-invest-watchlist-add-venue input[type='checkbox'] {
  appearance: none;
  -webkit-appearance: none;
  display: inline-grid;
  place-content: center;
  flex: none;
  width: 15px;
  height: 15px;
  margin: 0;
  padding: 0;
  background: var(--wl-bg);
  border: 1.5px solid var(--wl-text-mute);
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}

.dsh-invest-watchlist-check input[type='checkbox']:checked,
.dsh-invest-watchlist-settings-column input[type='checkbox']:checked,
.dsh-invest-watchlist-add-row input[type='checkbox']:checked,
.dsh-invest-watchlist-add-venue input[type='checkbox']:checked {
  background: var(--wl-accent);
  border-color: var(--wl-accent);
}

.dsh-invest-watchlist-check input[type='checkbox']:checked::after,
.dsh-invest-watchlist-settings-column input[type='checkbox']:checked::after,
.dsh-invest-watchlist-add-row input[type='checkbox']:checked::after,
.dsh-invest-watchlist-add-venue input[type='checkbox']:checked::after {
  content: '';
  width: 7px;
  height: 4px;
  border-left: 2px solid #fff;
  border-bottom: 2px solid #fff;
  transform: rotate(-45deg) translateY(-1px);
}

.dsh-invest-watchlist-check input[type='checkbox']:focus-visible,
.dsh-invest-watchlist-settings-column input[type='checkbox']:focus-visible,
.dsh-invest-watchlist-add-row input[type='checkbox']:focus-visible,
.dsh-invest-watchlist-add-venue input[type='checkbox']:focus-visible {
  outline: 2px solid var(--wl-accent);
  outline-offset: 1px;
}

.dsh-invest-watchlist-add-icon {
  flex: none;
}

.dsh-invest-watchlist-add-name {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-watchlist-add-name strong {
  font-size: 14px;
  font-weight: 600;
}

.dsh-invest-watchlist-add-name small {
  margin-top: 2px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-add-spark {
  flex: none;
  width: 96px;
  height: 26px;
  background-repeat: no-repeat;
  background-size: contain;
  background-position: center;
}

.dsh-invest-watchlist-add-price {
  display: flex;
  flex: none;
  width: 104px;
  flex-direction: column;
  align-items: flex-end;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-add-price strong {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-watchlist-add-price small {
  margin-top: 2px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}

.dsh-invest-watchlist-add-price .is-up { color: var(--wl-up); }
.dsh-invest-watchlist-add-price .is-down { color: var(--wl-down); }
.dsh-invest-watchlist-add-price .is-flat { color: var(--wl-text-mute); }

.dsh-invest-watchlist-add-chevron {
  flex: none;
  color: var(--wl-text-mute);
  font-size: 20px;
}

.dsh-invest-watchlist-add-end {
  margin: 10px 8px;
  color: var(--wl-text-mute);
  font-size: 12px;
  text-align: center;
}

.dsh-invest-watchlist-add-more {
  margin: 10px 8px;
  padding: 5px 0;
  color: var(--wl-text-soft);
  background: transparent;
  border: 0;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-watchlist-add-empty {
  padding: 24px 8px;
  color: var(--wl-text-mute);
  font-size: 13px;
}

.dsh-invest-watchlist-add-detail {
  flex: 1 1 44%;
  min-width: 0;
  padding: 20px 22px;
  overflow: auto;
  background: color-mix(in srgb, var(--wl-text) 3%, var(--wl-bg-soft));
}

.dsh-invest-watchlist-add-detail-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dsh-invest-watchlist-add-detail-head > span:last-child {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.dsh-invest-watchlist-add-detail-head strong {
  font-size: 22px;
  font-weight: 650;
}

.dsh-invest-watchlist-add-detail-head small {
  color: var(--wl-text-mute);
  font-size: 12px;
}

.dsh-invest-watchlist-add-detail-meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 2px 10px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-add-venue {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 58px;
  padding: 6px 4px;
  border-top: 1px solid var(--wl-border);
  cursor: pointer;
}

.dsh-invest-watchlist-add-venue-mark {
  flex: none;
  color: var(--wl-text-mute);
  font-size: 18px;
}

.dsh-invest-watchlist-add-venue-name {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-watchlist-add-venue-name strong {
  font-size: 13px;
  font-weight: 550;
}

.dsh-invest-watchlist-add-venue-name small {
  margin-top: 2px;
  color: var(--wl-text-mute);
  font-size: 10px;
}

.dsh-invest-watchlist-add-venue-name em {
  padding: 1px 4px;
  color: var(--wl-text-soft);
  background: var(--wl-bg-hover);
  border-radius: 3px;
  font-style: normal;
}

.dsh-invest-watchlist-add-footer {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: none;
  min-height: 58px;
  padding: 0 18px;
  border-top: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-add-hints {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-add-hints kbd {
  padding: 2px 5px;
  color: var(--wl-text-soft);
  background: var(--wl-bg-hover);
  border: 1px solid var(--wl-border);
  border-radius: 4px;
  font: inherit;
  font-size: 10px;
}

.dsh-invest-watchlist-add-summary {
  margin-left: auto;
  color: var(--wl-text-mute);
  font-size: 12px;
}

.dsh-invest-watchlist-add-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-add-group select {
  height: 28px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 5px;
  font: inherit;
  font-size: 11px;
}

.dsh-invest-watchlist-add-reset,
.dsh-invest-watchlist-add-cancel,
.dsh-invest-watchlist-add-submit {
  height: 32px;
  padding: 0 14px;
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-watchlist-add-reset,
.dsh-invest-watchlist-add-cancel {
  color: var(--wl-text-soft);
  background: transparent;
  border: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-add-submit {
  color: #fff;
  background: var(--wl-accent);
  border: 1px solid var(--wl-accent);
}

.dsh-invest-watchlist-add-submit:disabled {
  color: var(--wl-text-mute);
  background: var(--wl-bg-hover);
  border-color: var(--wl-border);
  cursor: not-allowed;
}


/* 动态分组：新建弹窗与列表上方的更新时间条。 */
.dsh-invest-watchlist-dynamic-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1300;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.62);
}

.dsh-invest-watchlist-dynamic {
  display: flex;
  flex-direction: column;
  width: min(640px, calc(100vw - 48px));
  max-height: min(760px, calc(100vh - 48px));
  overflow: auto;
  padding: 20px 22px;
  color: var(--wl-text);
  background: var(--wl-bg-soft);
  border: 1px solid var(--wl-border);
  border-radius: 12px;
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.55);
}

.dsh-invest-watchlist-dynamic-head {
  position: relative;
  display: flex;
  align-items: center;
  padding-right: 28px;
}

.dsh-invest-watchlist-dynamic-head h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 650;
}

.dsh-invest-watchlist-dynamic-hint {
  margin: 6px 0 14px;
  color: var(--wl-text-mute);
  font-size: 12px;
  line-height: 1.5;
}

.dsh-invest-watchlist-dynamic-field {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 12px;
  color: var(--wl-text-soft);
  font-size: 11px;
}

.dsh-invest-watchlist-dynamic-field input[type='text'],
.dsh-invest-watchlist-dynamic-field input:not([type]),
.dsh-invest-watchlist-dynamic-field textarea,
.dsh-invest-watchlist-dynamic-field select {
  width: 100%;
  padding: 7px 9px;
  color: var(--wl-text);
  background: var(--wl-bg);
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
}

.dsh-invest-watchlist-dynamic-steps {
  display: flex;
  gap: 14px;
  margin: 4px 0 12px;
  padding: 8px 10px;
  color: var(--wl-text-mute);
  background: var(--wl-bg);
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  font-size: 10px;
  list-style: none;
}

.dsh-invest-watchlist-dynamic-steps li {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.dsh-invest-watchlist-dynamic-steps li span {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border: 1px solid var(--wl-border);
  border-radius: 50%;
  font-size: 9px;
}

.dsh-invest-watchlist-dynamic-steps li.is-done span {
  color: var(--wl-bg);
  background: var(--wl-accent);
  border-color: var(--wl-accent);
}

.dsh-invest-watchlist-dynamic-steps li.is-active {
  color: var(--wl-text);
}

.dsh-invest-watchlist-dynamic-steps li.is-active span {
  border-color: var(--wl-accent);
  color: var(--wl-accent);
}

.dsh-invest-watchlist-dynamic-sources {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  padding: 2px 0;
}

.dsh-invest-watchlist-dynamic-source {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--wl-text);
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-watchlist-dynamic-source-counts {
  margin: -6px 0 10px;
  color: var(--wl-text-mute);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-dynamic-source-kind {
  padding: 0 4px;
  color: var(--wl-text-mute);
  border: 1px solid var(--wl-border);
  border-radius: 3px;
  font-size: 8px;
  font-style: normal;
  letter-spacing: 0.4px;
}

.dsh-invest-watchlist-dynamic-source input {
  accent-color: var(--wl-accent);
}

.dsh-invest-watchlist-dynamic-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: -4px 0 12px;
}

.dsh-invest-watchlist-dynamic-chips button {
  padding: 4px 8px;
  color: var(--wl-text-soft);
  background: var(--wl-bg-hover);
  border: 1px solid transparent;
  border-radius: 999px;
  font: inherit;
  font-size: 10px;
  cursor: pointer;
}

.dsh-invest-watchlist-dynamic-chips button:hover {
  border-color: var(--wl-border);
  color: var(--wl-text);
}

.dsh-invest-watchlist-dynamic-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.dsh-invest-watchlist-dynamic-row .dsh-invest-watchlist-dynamic-field {
  min-width: 0;
}

.dsh-invest-watchlist-dynamic-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  color: var(--wl-text);
  font-size: 12px;
}

.dsh-invest-watchlist-dynamic-auto-hint {
  margin: -6px 0 8px;
  color: var(--wl-text-mute);
  font-size: 10px;
}

.dsh-invest-watchlist-dynamic-pool {
  margin: 2px 0 10px;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-dynamic-error {
  margin: 0 0 10px;
  color: var(--wl-down);
  font-size: 12px;
}

.dsh-invest-watchlist-dynamic-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.dsh-invest-watchlist-dynamic-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  flex: none;
  min-height: 32px;
  padding: 4px 8px;
  color: var(--wl-text-soft);
  background: color-mix(in srgb, var(--wl-accent) 9%, transparent);
  border-top: 1px solid var(--wl-border);
  border-bottom: 1px solid var(--wl-border);
  font-size: 11px;
}

.dsh-invest-watchlist-dynamic-bar-title {
  color: var(--wl-text);
  font-weight: 650;
}

.dsh-invest-watchlist-dynamic-bar-time {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-dynamic-bar-auto {
  color: var(--wl-text-mute);
}

.dsh-invest-watchlist-dynamic-bar-error {
  color: var(--wl-down);
}

.dsh-invest-watchlist-dynamic-bar .dsh-invest-watchlist-button {
  margin-left: auto;
  height: 24px;
  padding: 0 9px;
  font-size: 11px;
}

/*
 * 宽屏主从布局:左边自选、右边标的详情,中间一条可拖的分隔条。
 *
 * 分隔条自己 10px 宽、里面画 2px 的线 —— 抓得住但看起来仍是一条线。它不在
 * 面板根上做 container-type:拖拽要读内容区的 rect,而根已经是查询容器。
 */
.dsh-invest-watchlist-content.is-split {
  gap: 0;
}

.dsh-invest-watchlist-main.is-split {
  flex: 0 0 auto;
  min-width: 0;
}

.dsh-invest-watchlist-splitter {
  all: unset;
  box-sizing: border-box;
  position: relative;
  flex: none;
  width: 10px;
  align-self: stretch;
  cursor: col-resize;
  touch-action: none;
}

.dsh-invest-watchlist-splitter::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 4px;
  width: 2px;
  border-radius: 1px;
  background: var(--wl-border);
  transition: background 120ms ease;
}

.dsh-invest-watchlist-splitter:hover::after,
.dsh-invest-watchlist-splitter:focus-visible::after,
.dsh-invest-watchlist-splitter.is-dragging::after {
  background: var(--wl-accent);
}

.dsh-invest-watchlist-splitter:focus-visible {
  outline: 2px solid var(--wl-accent);
  outline-offset: -2px;
}

.dsh-invest-watchlist-detail-pane {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.dsh-invest-watchlist-detail-pane > * {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

/* 窄屏详情占满自选面：同一棵主树，只把表格/工具栏藏起来，详情 pane 吃满。 */
.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-head,
.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-meta,
.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-banner,
.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-dynamic-bar,
.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-sr,
.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-main,
.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-splitter {
  display: none;
}

.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-detail-pane {
  width: 100%;
  flex: 1 1 auto;
}

/* 宽屏分栏没有「返回」的语义；只有窄屏详情才画它。 */
.dsh-invest-watchlist-detail-pane [data-testid="instrument-detail-back"] {
  display: none;
}

.dsh-invest-watchlist-root.is-detail-full .dsh-invest-watchlist-detail-pane [data-testid="instrument-detail-back"] {
  display: inline-flex;
}

.dsh-invest-watchlist-detail-empty {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  padding: 24px;
  color: var(--wl-text-mute);
  font-size: 12px;
  text-align: center;
}

/*
 * 窄屏:点一行后详情占满整个自选面。外层仍是一个 flex 列,详情页自己吃满高度,
 * 底部导航由核心的页面壳留在外面 —— 这里不画第二条导航。
 */
.dsh-invest-watchlist-detail-full {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

.dsh-invest-watchlist-detail-full > * {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

/* 分组管理浮层:portal 到 body,所以令牌要挂在自己身上。 */
.dsh-invest-watchlist-manager-backdrop {
  --wl-up: #f6465d;
  --wl-down: #0ecb81;
  --wl-flat: var(--dsw-alias-label-tertiary, #8a8f98);
  --wl-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --wl-bg: var(--dsw-alias-bg-base, #fff);
  --wl-bg-soft: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --wl-bg-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  --wl-text: var(--dsw-alias-label-primary, #202020);
  --wl-text-soft: var(--dsw-alias-label-secondary, #606060);
  --wl-text-mute: var(--dsw-alias-label-tertiary, #8a8f98);
  --wl-accent: #4d8dff;
  position: fixed;
  inset: 0;
  z-index: 9000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.42);
  color: var(--wl-text);
  font-size: 13px;
}

.dsh-invest-watchlist-manager {
  display: flex;
  flex-direction: column;
  width: min(760px, 100%);
  max-height: min(82vh, 760px);
  overflow: hidden;
  border: 1px solid var(--wl-border);
  border-radius: 12px;
  background: var(--wl-bg);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.28);
}

.dsh-invest-watchlist-manager-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-manager-head h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
}

.dsh-invest-watchlist-manager-head p {
  margin: 3px 0 0;
  color: var(--wl-text-mute);
  font-size: 11px;
}

.dsh-invest-watchlist-manager-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.dsh-invest-watchlist-manager-tools {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-manager-sort {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 6px;
  color: var(--wl-text-soft);
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-watchlist-manager-sort:hover,
.dsh-invest-watchlist-manager-sort.is-active {
  background: var(--wl-bg-hover);
  color: var(--wl-text);
}

.dsh-invest-watchlist-manager-sort.is-active {
  font-weight: 600;
}

.dsh-invest-watchlist-manager-list {
  min-height: 80px;
  overflow: auto;
  padding: 6px 0;
}

.dsh-invest-watchlist-manager-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-manager-row:last-child {
  border-bottom: 0;
}

.dsh-invest-watchlist-manager-main {
  min-width: 0;
  flex: 1 1 auto;
}

.dsh-invest-watchlist-manager-title {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.dsh-invest-watchlist-manager-title strong {
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-watchlist-manager-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.dsh-invest-watchlist-manager-tag {
  flex: none;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--wl-accent) 18%, transparent);
  color: var(--wl-accent);
  font-size: 10px;
  line-height: 15px;
}

.dsh-invest-watchlist-manager-change {
  flex: none;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-manager-change.is-up {
  color: var(--wl-up);
}

.dsh-invest-watchlist-manager-change.is-down {
  color: var(--wl-down);
}

.dsh-invest-watchlist-manager-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 3px;
  color: var(--wl-text-mute);
  font-size: 10.5px;
}

.dsh-invest-watchlist-manager-meta .is-mute {
  opacity: 0.8;
}

.dsh-invest-watchlist-manager-desc {
  max-width: 100%;
  overflow: hidden;
  color: var(--wl-text-soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-watchlist-manager-colors {
  display: flex;
  gap: 4px;
  margin-top: 6px;
}

.dsh-invest-watchlist-manager-color {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  color: #fff;
  cursor: pointer;
}

.dsh-invest-watchlist-manager-color.is-active {
  box-shadow: 0 0 0 2px var(--wl-bg), 0 0 0 3px var(--wl-text-mute);
}

.dsh-invest-watchlist-manager-edit {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}

.dsh-invest-watchlist-manager-edit input {
  min-width: 0;
  flex: 1 1 auto;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--wl-border);
  border-radius: 6px;
  background: var(--wl-bg-soft);
  color: var(--wl-text);
  font-size: 11px;
}

.dsh-invest-watchlist-manager-edit > span {
  flex: none;
  color: var(--wl-text-mute);
  font-size: 10px;
}

.dsh-invest-watchlist-manager-primary {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 10px;
  border-radius: 6px;
  background: var(--wl-accent);
  color: #fff;
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-watchlist-manager-actions {
  position: relative;
  display: flex;
  flex: none;
  align-items: flex-start;
  gap: 2px;
}

.dsh-invest-watchlist-manager-actions .dsh-invest-watchlist-icon-button {
  width: 26px;
  height: 26px;
}

.dsh-invest-watchlist-manager-actions .dsh-invest-watchlist-icon-button:disabled {
  opacity: 0.3;
  cursor: default;
}

.dsh-invest-watchlist-manager-actions .is-danger:hover {
  color: var(--wl-up);
}

.dsh-invest-watchlist-manager-confirm {
  position: absolute;
  right: 0;
  top: 30px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 240px;
  padding: 8px;
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  background: var(--wl-bg);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  font-size: 10.5px;
}

.dsh-invest-watchlist-manager-confirm span {
  flex: 1 1 auto;
}

.dsh-invest-watchlist-manager-confirm button {
  all: unset;
  cursor: pointer;
  color: var(--wl-up);
  font-weight: 600;
}

.dsh-invest-watchlist-manager-confirm button:last-child {
  color: var(--wl-text-mute);
  font-weight: 400;
}

.dsh-invest-watchlist-manager-share {
  position: relative;
}

.dsh-invest-watchlist-share-menu {
  position: absolute;
  right: 0;
  top: 30px;
  z-index: 3;
  min-width: 150px;
  padding: 4px;
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  background: var(--wl-bg);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
}

.dsh-invest-watchlist-share-menu button {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 7px 8px;
  border-radius: 5px;
  color: var(--wl-text);
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-watchlist-share-menu button:hover {
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-manager-backdrop.is-image {
  z-index: 9100;
  background: rgba(0, 0, 0, 0.62);
}

.dsh-invest-watchlist-share-image {
  display: flex;
  flex-direction: column;
  width: min(780px, 100%);
  max-height: 88vh;
  overflow: hidden;
  border: 1px solid var(--wl-border);
  border-radius: 12px;
  background: var(--wl-bg);
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.4);
}

.dsh-invest-watchlist-share-image-body {
  flex: 1 1 auto;
  overflow: auto;
  padding: 18px;
  background: var(--wl-bg-soft);
}

.dsh-invest-watchlist-share-image-body canvas {
  display: block;
  width: 100%;
  height: auto;
  margin: 0 auto;
  border-radius: 8px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.2);
}

.dsh-invest-watchlist-share-image-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 16px;
  border-top: 1px solid var(--wl-border);
  color: var(--wl-text-mute);
  font-size: 10.5px;
}


/* 顶部两行:分组 tablist + 原来的搜索/筛选/加号工具栏。 */
.dsh-invest-watchlist-head {
  display: flex;
  flex-direction: column;
  flex: none;
  min-width: 0;
}

.dsh-invest-watchlist-group-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-group-tabs-scroll {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.dsh-invest-watchlist-group-tabs-scroll::-webkit-scrollbar {
  display: none;
}

.dsh-invest-watchlist-group-tab {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  height: 100%;
  padding: 0 5px;
  border-bottom: 2px solid transparent;
  color: var(--wl-text-mute);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}

.dsh-invest-watchlist-group-tab:hover {
  color: var(--wl-text);
}

.dsh-invest-watchlist-group-tab.is-active {
  border-bottom-color: var(--wl-accent);
  color: var(--wl-text);
  font-weight: 600;
}

.dsh-invest-watchlist-group-tab.is-dynamic {
  color: var(--wl-accent);
}

.dsh-invest-watchlist-group-tab-count {
  padding: 0 4px;
  border-radius: 4px;
  background: var(--wl-bg-soft);
  color: var(--wl-text-mute);
  font-size: 9px;
  font-weight: 500;
  line-height: 14px;
}

.dsh-invest-watchlist-group-tabs-end {
  display: flex;
  align-items: center;
  gap: 1px;
  flex: none;
  margin-left: auto;
  padding-left: 4px;
  background: var(--wl-bg);
}

.dsh-invest-watchlist-group-tabs-end .dsh-invest-watchlist-icon-button {
  width: 24px;
  height: 24px;
}

.dsh-invest-watchlist-group-add {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 1px;
  height: 24px;
  padding: 0 4px;
  border-radius: 6px;
  color: var(--wl-text-soft);
  cursor: pointer;
}

.dsh-invest-watchlist-group-add:hover {
  background: var(--wl-bg-hover);
  color: var(--wl-text);
}

.dsh-invest-watchlist-group-tabs-end {
  position: relative;
}

.dsh-invest-watchlist-group-create-menu {
  position: absolute;
  right: 0;
  top: 27px;
  z-index: 8;
  min-width: 170px;
  padding: 4px;
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  background: var(--wl-bg);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
}

.dsh-invest-watchlist-group-create-label {
  padding: 4px 8px;
  color: var(--wl-text-mute);
  font-size: 10px;
}

.dsh-invest-watchlist-group-create-menu button {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 7px 8px;
  border-radius: 5px;
  color: var(--wl-text);
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-watchlist-group-create-menu button:hover {
  background: var(--wl-bg-hover);
}

.dsh-invest-watchlist-group-draft {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 8px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-group-draft input {
  min-width: 0;
  flex: 1 1 auto;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--wl-border);
  border-radius: 5px;
  background: var(--wl-bg-soft);
  color: var(--wl-text);
  font-size: 11px;
}

.dsh-invest-watchlist-group-draft .dsh-invest-watchlist-manager-primary {
  height: 24px;
  font-size: 10px;
}

/* Vela header 里两行要紧凑;工具栏已有 is-chrome 的 28px 规则。 */
.dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-group-tabs {
  height: 26px;
  padding: 0;
}

.dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-group-tab {
  font-size: 10.5px;
}

.dsh-invest-watchlist-root.is-chrome .dsh-invest-watchlist-group-draft {
  padding: 3px 0;
}

`;

/** 注入过的标记(id 保证只注入一次)。 */
const STYLE_ID = 'dsh-invest-watchlist-styles';
const GRID_STYLE_ID = 'dsh-invest-watchlist-grid-styles';

/**
 * 注入样式(幂等)。
 * @returns 是否新注入。
 */
export function ensureStyles(): boolean {
  if (typeof document === 'undefined') return false;
  let injected = false;
  if (document.getElementById(GRID_STYLE_ID) === null) {
    const style = document.createElement('style');
    style.id = GRID_STYLE_ID;
    style.textContent = gridCss;
    document.head.appendChild(style);
    injected = true;
  }
  if (document.getElementById(STYLE_ID) === null) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
    injected = true;
  }
  return injected;
}

export { CSS as WATCHLIST_CSS };
