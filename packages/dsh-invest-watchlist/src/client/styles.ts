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
.dsh-invest-watchlist-root {
  --wl-up: #f6465d;
  --wl-down: #0ecb81;
  --wl-flat: var(--dsw-alias-label-tertiary, #8a8f98);
  --wl-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --wl-bg: var(--dsw-alias-bg-base, transparent);
  --wl-bg-soft: var(--dsw-alias-bg-elevated, rgba(128, 128, 128, 0.06));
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

.dsh-invest-watchlist-root.is-intl {
  --wl-up: #0ecb81;
  --wl-down: #f6465d;
}

.dsh-invest-watchlist-root.is-compact {
  font-size: 12px;
}

.dsh-invest-watchlist-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-title {
  font-weight: 600;
  white-space: nowrap;
}

.dsh-invest-watchlist-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-left: auto;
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
  background: var(--wl-bg-soft);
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
  min-height: 120px;
  /* 列放不下时横向滚动,而不是裁掉数字。 */
  overflow: auto;
}

.dsh-invest-watchlist-grid {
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
  --hcg-header-background: var(--wl-bg-soft);
  --hcg-header-color: var(--wl-text-mute);
  --hcg-header-font-family: var(--dsw-alias-font-family-base, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  --hcg-header-font-size: 10px;
  --hcg-header-font-weight: 500;
  --hcg-header-row-border-color: var(--wl-border);
  --hcg-row-border-color: var(--wl-border);
  --hcg-cell-hover-background: var(--wl-bg-soft);
  --hcg-cell-hover-color: var(--wl-text);
  --hcg-cell-hovered-row-background: var(--wl-bg-soft);
  --hcg-cell-hovered-row-color: var(--wl-text);
}

.dsh-invest-watchlist-grid .hcg-container,
.dsh-invest-watchlist-grid .hcg-theme-default {
  --hcg-color: var(--wl-text);
  --hcg-background: transparent;
  --hcg-cell-color: var(--wl-text);
  --hcg-cell-background: transparent;
  --hcg-row-background: transparent;
  --hcg-row-even-background: transparent;
  --hcg-row-hover-background: var(--wl-bg-soft);
  --hcg-cell-hover-background: var(--wl-bg-soft);
  --hcg-cell-hovered-row-background: var(--wl-bg-soft);
  --hcg-table-background: transparent;
  --hcg-border-color: var(--wl-border);
  --hcg-row-border-color: var(--wl-border);
  --hcg-header-background: var(--wl-bg-soft);
  --hcg-header-color: var(--wl-text-mute);
  --hcg-header-row-border-color: var(--wl-border);
  color: var(--wl-text);
  background: transparent;
}

.dsh-invest-watchlist-grid .hcg-container {
  height: 100%;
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
  background-color: var(--wl-bg-soft) !important;
  color: var(--wl-text-mute) !important;
}

.dsh-invest-watchlist-grid .hcg-table td {
  color: var(--wl-text);
}

.dsh-invest-watchlist-grid .hcg-credits-text {
  color: var(--wl-text-mute) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody td {
  height: 32px !important;
  padding: 0 8px;
  border-color: var(--wl-border) !important;
  font-size: 12px;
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

.dsh-invest-watchlist-grid .hcg-table thead th {
  height: 28px !important;
  padding: 0 8px;
  background: var(--wl-bg-soft) !important;
  border-color: var(--wl-border) !important;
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

/* 数值列的数字与表头同向(右对齐):表头左对齐、数字右对齐时列会读歪。 */
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:price"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:pct"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:chg"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:amount"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:turnover"] .hcg-header-cell-content,
.dsh-invest-watchlist-grid .hcg-table th[data-column-id="dsh-invest-watchlist:vr"] .hcg-header-cell-content {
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
  background: var(--wl-surface-soft) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr:hover td {
  background: var(--wl-bg-soft) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr.is-selected td {
  background: rgba(77, 107, 254, 0.12) !important;
  background: color-mix(in srgb, var(--wl-accent) 14%, transparent) !important;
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
  background: color-mix(in srgb, var(--wl-text) 7%, var(--wl-surface)) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr.is-selected td:first-child {
  background: color-mix(in srgb, var(--wl-accent) 14%, var(--wl-surface)) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr:focus-within td {
  background: rgba(77, 107, 254, 0.08) !important;
}

.dsh-invest-watchlist-grid .hcg-table tbody tr {
  cursor: default;
}

.dsh-invest-watchlist-name {
  font-family: var(--dsw-alias-font-family-base, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.15;
  color: var(--wl-text);
}

.dsh-invest-watchlist-code {
  margin-top: 1px;
  color: var(--wl-text-mute);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9.5px;
  line-height: 1.15;
}

.dsh-invest-watchlist-empty {
  padding: 24px 12px;
  color: var(--wl-text-mute);
  text-align: center;
}

.dsh-invest-watchlist-add {
  display: flex;
  gap: 6px;
  padding: 6px 10px;
  border-top: 1px solid var(--wl-border);
}

.dsh-invest-watchlist-add .dsh-invest-watchlist-search {
  flex: 1 1 auto;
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

.dsh-invest-watchlist-detail-price {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-book {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.dsh-invest-watchlist-book-side {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dsh-invest-watchlist-book-row {
  display: grid;
  grid-template-columns: 28px 1fr 1fr;
  gap: 6px;
  color: var(--wl-text-soft);
  font-variant-numeric: tabular-nums;
}

.dsh-invest-watchlist-book-price.is-up {
  color: var(--wl-up);
}

.dsh-invest-watchlist-book-price.is-down {
  color: var(--wl-down);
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
  background: var(--dsw-alias-bg-elevated, #1e1f22);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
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
  background: var(--wl-bg-soft);
}

.dsh-invest-watchlist-columns {
  position: absolute;
  right: 10px;
  top: 44px;
  z-index: 50;
  min-width: 150px;
  padding: 6px;
  background: var(--dsw-alias-bg-elevated, #1e1f22);
  border: 1px solid var(--wl-border);
  border-radius: 8px;
}

.dsh-invest-watchlist-check {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 5px;
  color: var(--wl-text-soft);
  font-size: 12px;
}

.dsh-invest-watchlist-toast {
  position: absolute;
  right: 12px;
  bottom: 52px;
  z-index: 55;
  max-width: 70%;
  padding: 6px 10px;
  color: var(--wl-text);
  background: var(--dsw-alias-bg-elevated, #1e1f22);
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

@container (max-width: 520px) {
  .dsh-invest-watchlist-sidebar {
    width: 104px;
  }

  .dsh-invest-watchlist-detail {
    max-height: 52%;
  }
}

@container (max-width: 360px) {
  .dsh-invest-watchlist-sidebar {
    display: none;
  }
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
