/**
 * 共享高阶组件的样式表。
 *
 * 以字符串随源码发布、由组件首次渲染时注入一个 `<style>`：这些包没有自己的
 * 打包器 CSS 入口，消费者是核心或子插件的 esbuild 产物。类名统一以
 * `.dsh-invest-ui-` 开头，主题只读宿主声明的令牌并带 fallback。
 *
 * 响应式用的是**具名容器**：tabs 与 pager 各自是 `container-type: inline-size`，
 * 查询作用于它们的后代。这样组件嵌在右侧栏、整页或 390px 的宿主 Modal 里都按
 * 自己的可用宽度分档，而不是看视口。唯一的 `@media` 是 `(pointer: coarse)`：
 * 它问的是输入能力，不是宽度。日期弹层 portal 到 body，容器查询覆盖不到它，
 * 所以它的触屏档也走输入能力查询。
 *
 * @module dsh-invest-ui-primitives/styles
 */

/** FNV-1a 32 位；只用来给样式内容取一个稳定的短版本号。 */
function versionOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** 共享组件样式。 */
export const UI_PRIMITIVES_CSS = `
.dsh-invest-ui-tablist {
  display: flex;
  align-items: stretch;
  gap: 2px;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.dsh-invest-ui-tablist::-webkit-scrollbar {
  display: none;
}

@media (pointer: coarse) {
  .dsh-invest-ui-tablist-trigger {
    min-height: 40px;
  }
}

.dsh-invest-ui-tabs {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
  container: dsh-invest-ui-tabs / inline-size;
}

.dsh-invest-ui-tabs-list {
  position: relative;
  overscroll-behavior-x: contain;
  display: flex;
  align-items: stretch;
  gap: 2px;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  scrollbar-width: none;
}

.dsh-invest-ui-tabs-list::-webkit-scrollbar {
  display: none;
}

.dsh-invest-ui-tabs-trigger {
  flex: 0 0 auto;
  min-height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 7px 7px 0 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-invest-ui-tabs-trigger[data-selected] {
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 500;
}

.dsh-invest-ui-tabs-trigger[data-disabled] {
  opacity: 0.45;
  cursor: not-allowed;
}

.dsh-invest-ui-tabs-trigger:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, currentColor);
  outline-offset: -2px;
}

.dsh-invest-ui-tabs-indicator {
  position: absolute;
  bottom: -1px;
  left: 0;
  height: 2px;
  width: var(--width);
  border-radius: 2px;
  background: var(--dsw-alias-brand-primary, currentColor);
  transition: left 160ms ease, width 160ms ease;
}

.dsh-invest-ui-tabs-content {
  min-width: 0;
  padding-top: 8px;
}

.dsh-invest-ui-tabs-content:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, currentColor);
  outline-offset: 2px;
}

.dsh-invest-ui-tabs[data-variant='segmented'] .dsh-invest-ui-tabs-list {
  padding: 2px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.06));
}

.dsh-invest-ui-tabs[data-variant='segmented'] .dsh-invest-ui-tabs-trigger {
  flex: 1 1 0;
  border-radius: 7px;
  justify-content: center;
  text-align: center;
}

.dsh-invest-ui-tabs[data-variant='segmented'] .dsh-invest-ui-tabs-trigger[data-selected] {
  background: var(--dsw-alias-bg-layer-1, transparent);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
}

.dsh-invest-ui-tabs[data-variant='segmented'] .dsh-invest-ui-tabs-indicator {
  display: none;
}

.dsh-invest-ui-tabs[data-orientation='vertical'] {
  display: grid;
  grid-template-columns: minmax(120px, auto) minmax(0, 1fr);
  gap: 10px;
}

.dsh-invest-ui-tabs[data-orientation='vertical'] .dsh-invest-ui-tabs-list {
  flex-direction: column;
  overflow: visible;
  border-right: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-bottom: 0;
}

.dsh-invest-ui-tabs[data-orientation='vertical'] .dsh-invest-ui-tabs-trigger {
  text-align: left;
  border-radius: 7px;
}

.dsh-invest-ui-tabs[data-orientation='vertical'] .dsh-invest-ui-tabs-indicator {
  display: none;
}

.dsh-invest-ui-swipe-pager-viewport {
  flex: 1 0 auto;
  position: relative;
  touch-action: pan-y;
  overflow: hidden;
  overflow: clip;
  transition: height 180ms ease;
}

.dsh-invest-ui-swipe-pager-track {
  display: flex;
  align-items: flex-start;
  touch-action: pan-y;
  transition: transform 220ms cubic-bezier(0.22, 0.61, 0.36, 1);
  will-change: transform;
}

.dsh-invest-ui-swipe-pager-track[data-dragging='true'] {
  transition: none;
  cursor: grabbing;
}

.dsh-invest-ui-swipe-pager-track[data-instant='true'] {
  transition: none;
}

.dsh-invest-ui-pager {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  container: dsh-invest-ui-pager / inline-size;
}

.dsh-invest-ui-pager-viewport {
  min-width: 0;
  overflow: hidden;
}

.dsh-invest-ui-pager-track {
  display: flex;
  min-width: 0;
  touch-action: pan-y;
}

.dsh-invest-ui-pager-slide {
  flex: 0 0 100%;
  min-width: 0;
  overflow-wrap: anywhere;
}

.dsh-invest-ui-pager-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
}

.dsh-invest-ui-pager-dots {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.dsh-invest-ui-pager-arrow,
.dsh-invest-ui-pager-dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  min-width: 28px;
  min-height: 28px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  cursor: pointer;
}

.dsh-invest-ui-pager-arrow:focus-visible,
.dsh-invest-ui-pager-dot:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, currentColor);
  outline-offset: 1px;
}

.dsh-invest-ui-pager-arrow[data-disabled] {
  opacity: 0.35;
  cursor: not-allowed;
}

.dsh-invest-ui-pager-dot::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.45;
}

.dsh-invest-ui-pager-dot[data-current]::before {
  width: 18px;
  border-radius: 99px;
  background: var(--dsw-alias-brand-primary, currentColor);
  opacity: 1;
}

.dsh-invest-ui-date {
  container: dsh-invest-ui-date / inline-size;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.dsh-invest-ui-date-label {
  color: var(--dsw-alias-label-secondary, inherit);
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-ui-date-control {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  height: 32px;
  padding: 0 2px 0 8px;
  border: 1px solid var(--dsw-alias-border-l2, currentColor);
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1, transparent);
}

.dsh-invest-ui-date-control:focus-within {
  border-color: var(--dsw-alias-brand-primary, currentColor);
}

.dsh-invest-ui-date-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
}

.dsh-invest-ui-date-input::placeholder {
  color: var(--dsw-alias-label-tertiary, inherit);
}

.dsh-invest-ui-date-trigger {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  cursor: pointer;
}

.dsh-invest-ui-date-trigger:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, currentColor);
  outline-offset: 1px;
}

.dsh-invest-ui-date-positioner {
  z-index: var(--dsh-invest-ui-overlay-z, 80);
}

.dsh-invest-ui-date-content {
  box-sizing: border-box;
  width: min(340px, calc(100vw - 24px));
  padding: 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1, Canvas);
  color: var(--dsw-alias-label-primary, inherit);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
}

.dsh-invest-ui-date-view {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-ui-date-view-control {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.dsh-invest-ui-date-range {
  flex: 1;
  text-align: center;
  font-size: 12px;
  font-weight: 500;
}

.dsh-invest-ui-date-nav {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  cursor: pointer;
}

.dsh-invest-ui-date-nav:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, currentColor);
  outline-offset: 1px;
}

.dsh-invest-ui-date-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

.dsh-invest-ui-date-weekday {
  padding: 2px 0;
  color: var(--dsw-alias-label-tertiary, inherit);
  font-size: 10px;
  font-weight: 500;
  text-align: center;
}

.dsh-invest-ui-date-cell {
  padding: 0;
  text-align: center;
}

.dsh-invest-ui-date-day {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.dsh-invest-ui-date-day[data-selected] {
  background: var(--dsw-alias-brand-primary, currentColor);
  color: var(--dsw-alias-brand-text, #fff);
}

.dsh-invest-ui-date-day[data-today] {
  box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary, currentColor);
}

.dsh-invest-ui-date-day[data-outside-month] {
  color: var(--dsw-alias-label-tertiary, inherit);
  opacity: 0.5;
}

.dsh-invest-ui-date-day[data-disabled] {
  opacity: 0.3;
  cursor: not-allowed;
}

.dsh-invest-ui-date-day:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, currentColor);
  outline-offset: -2px;
}

.dsh-invest-ui-time {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.dsh-invest-ui-time-label {
  color: var(--dsw-alias-label-secondary, inherit);
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-ui-time-input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2, currentColor);
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
}

.dsh-invest-ui-time-input:focus {
  border-color: var(--dsw-alias-brand-primary, currentColor);
  outline: 0;
}

@media (hover: hover) {
  .dsh-invest-ui-tabs-trigger:hover {
    background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.08));
    color: var(--dsw-alias-label-primary, inherit);
  }

  .dsh-invest-ui-pager-arrow:hover,
  .dsh-invest-ui-pager-dot:hover {
    background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.08));
    color: var(--dsw-alias-label-primary, inherit);
  }

  .dsh-invest-ui-date-trigger:hover {
    background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.08));
    color: var(--dsw-alias-label-primary, inherit);
  }

  .dsh-invest-ui-date-nav:hover {
    background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.08));
  }

  .dsh-invest-ui-date-day:hover {
    background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.1));
  }
}

@container dsh-invest-ui-date (max-width: 240px) {
  .dsh-invest-ui-date-clear {
    display: none;
  }
}

@container dsh-invest-ui-tabs (max-width: 560px) {
  .dsh-invest-ui-tabs-trigger {
    min-height: 40px;
    padding: 0 12px;
  }

  .dsh-invest-ui-tabs[data-variant='segmented'] .dsh-invest-ui-tabs-trigger {
    padding: 0 8px;
  }
}

@container dsh-invest-ui-tabs (max-width: 360px) {
  .dsh-invest-ui-tabs-trigger {
    font-size: 12px;
  }
}

@container dsh-invest-ui-pager (max-width: 560px) {
  .dsh-invest-ui-pager-arrow,
  .dsh-invest-ui-pager-dot {
    min-width: 40px;
    min-height: 40px;
  }
}

@media (pointer: coarse) {
  .dsh-invest-ui-tabs-trigger {
    min-height: 40px;
  }

  .dsh-invest-ui-pager-arrow,
  .dsh-invest-ui-pager-dot {
    min-width: 40px;
    min-height: 40px;
  }

  .dsh-invest-ui-date-control {
    height: 40px;
  }

  .dsh-invest-ui-date-input {
    font-size: 16px;
  }

  .dsh-invest-ui-date-trigger,
  .dsh-invest-ui-date-nav {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-ui-date-day {
    width: 40px;
    height: 40px;
    font-size: 13px;
  }

  .dsh-invest-ui-date-content {
    padding: 8px;
  }

  .dsh-invest-ui-time-input {
    height: 40px;
    font-size: 16px;
  }
}

.dsh-invest-ui-book {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-ui-book-head,
.dsh-invest-ui-book-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  align-items: center;
}

.dsh-invest-ui-book.is-leveled .dsh-invest-ui-book-head,
.dsh-invest-ui-book.is-leveled .dsh-invest-ui-book-row {
  grid-template-columns: 32px repeat(3, minmax(0, 1fr));
}

.dsh-invest-ui-book-head {
  padding: 0 0 3px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  color: var(--dsw-alias-label-tertiary, #808080);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-ui-book-head > span {
  text-align: right;
}

.dsh-invest-ui-book-head-label {
  text-align: left;
}

.dsh-invest-ui-book-row {
  position: relative;
  padding: 2px 0;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-ui-book-label {
  color: var(--dsw-alias-label-tertiary, #808080);
}

.dsh-invest-ui-book-price,
.dsh-invest-ui-book-size,
.dsh-invest-ui-book-total {
  position: relative;
  z-index: 1;
  text-align: right;
}

.dsh-invest-ui-book-size,
.dsh-invest-ui-book-total {
  color: var(--dsw-alias-label-secondary, #606060);
}

.dsh-invest-ui-book-bar {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 0;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.10));
  pointer-events: none;
  transition: width 220ms ease-out;
}

.dsh-invest-ui-book-mid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1px 8px;
  align-items: baseline;
  margin: 3px 0;
  padding: 4px 0;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 12.5px;
  font-weight: 500;
}

.dsh-invest-ui-book-mid > span:nth-child(2) {
  text-align: right;
}

.dsh-invest-ui-book-mid > span:nth-child(3) {
  grid-column: 1 / -1;
  color: var(--dsw-alias-label-tertiary, #808080);
  font-size: 10.5px;
  font-weight: 400;
  text-align: center;
}

.dsh-invest-ui-tape {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.dsh-invest-ui-tape-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--dsw-alias-label-tertiary, #808080);
  font-size: 10.5px;
}

.dsh-invest-ui-tape-title {
  font-weight: 500;
}

.dsh-invest-ui-tape-count {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-ui-tape-table {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.dsh-invest-ui-tape-columns {
  display: grid;
  grid-template-columns: 62px minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px;
  color: var(--dsw-alias-label-tertiary, #808080);
  font-size: 10.5px;
}

.dsh-invest-ui-tape-columns > span {
  text-align: right;
}

.dsh-invest-ui-tape-columns > span:first-child {
  text-align: left;
}

.dsh-invest-ui-tape-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.dsh-invest-ui-tape-row {
  display: grid;
  grid-template-columns: 62px minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px;
  align-items: baseline;
  padding: 2px 0;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-ui-tape-time {
  color: var(--dsw-alias-label-tertiary, #808080);
}

.dsh-invest-ui-tape-price,
.dsh-invest-ui-tape-size {
  text-align: right;
}

.dsh-invest-ui-tape-size {
  color: var(--dsw-alias-label-secondary, #606060);
}

.dsh-invest-ui-code-editor {
  display: flex;
  flex: 1;
  width: 100%;
  min-width: 0;
  min-height: 0;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 12px;
}

.dsh-invest-ui-code-editor .cm-editor {
  flex: 1;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: transparent;
  color: inherit;
  font-size: inherit;
}

.dsh-invest-ui-code-editor .cm-editor.cm-focused {
  outline: none;
}

.dsh-invest-ui-code-editor .cm-scroller {
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  line-height: 20px;
}

.dsh-invest-ui-code-editor .cm-content {
  padding: 12px 0;
  caret-color: var(--dsw-alias-brand-primary, currentColor);
}

.dsh-invest-ui-code-editor .cm-line {
  padding: 0 16px;
}

.dsh-invest-ui-code-editor .cm-gutters {
  padding: 12px 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, inherit);
  line-height: 20px;
}

.dsh-invest-ui-code-editor .cm-lineNumbers .cm-gutterElement {
  min-width: 2.4em;
  padding: 0 8px 0 6px;
}

.dsh-invest-ui-code-editor .cm-editor.cm-focused .cm-activeLine {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
}

.dsh-invest-ui-code-editor .cm-editor.cm-focused .cm-activeLineGutter {
  background: transparent;
  color: var(--dsw-alias-brand-primary, currentColor);
}

.dsh-invest-ui-code-editor .cm-cursor,
.dsh-invest-ui-code-editor .cm-dropCursor {
  border-left-color: var(--dsw-alias-brand-primary, currentColor);
}

.dsh-invest-ui-code-editor .cm-selectionBackground,
.dsh-invest-ui-code-editor ::selection {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.08));
}

.dsh-invest-ui-code-editor .cm-panels {
  border: 0;
  background: var(--dsw-alias-bg-layer-2, transparent);
  color: var(--dsw-alias-label-primary, inherit);
}

.dsh-invest-ui-code-editor .cm-panels.cm-panels-top {
  border-bottom: 1px solid var(--dsw-alias-border-l1, currentColor);
}

.dsh-invest-ui-code-editor .cm-panels.cm-panels-bottom {
  border-top: 1px solid var(--dsw-alias-border-l1, currentColor);
}

.dsh-invest-ui-code-editor .cm-panel.cm-search {
  padding: 6px 8px;
  font-size: 11px;
}

.dsh-invest-ui-code-editor .cm-panel.cm-search label {
  color: var(--dsw-alias-label-secondary, inherit);
  font-size: 10.5px;
}

.dsh-invest-ui-code-editor .cm-panel.cm-search [name=close] {
  color: var(--dsw-alias-label-tertiary, inherit);
}

.dsh-invest-ui-code-editor .cm-textfield {
  padding: 2px 6px;
  border: 1px solid var(--dsw-alias-border-l2, currentColor);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
}

.dsh-invest-ui-code-editor .cm-button {
  padding: 2px 8px;
  border: 1px solid var(--dsw-alias-border-l2, currentColor);
  border-radius: 6px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06));
  background-image: none;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
}

.dsh-invest-ui-code-editor .cm-searchMatch {
  background: var(--dsw-alias-state-warn-secondary, rgba(255, 200, 0, 0.3));
}

.dsh-invest-ui-code-editor .cm-searchMatch.cm-searchMatch-selected {
  background: var(--dsw-alias-state-warn-primary, rgba(255, 150, 0, 0.4));
}

.dsh-invest-ui-code-editor .cm-tooltip {
  border: 1px solid var(--dsw-alias-border-l2, currentColor);
  background: var(--dsw-alias-bg-layer-3, transparent);
  color: var(--dsw-alias-label-primary, inherit);
}

.dsh-invest-ui-code-editor .cm-foldGutter {
  display: none;
}

.dsh-invest-ui-code-heading {
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 500;
}

.dsh-invest-ui-code-strong {
  font-weight: 500;
}

.dsh-invest-ui-code-emphasis {
  font-style: italic;
}

.dsh-invest-ui-code-link {
  color: var(--dsw-alias-brand-primary, #2962ff);
  text-decoration: underline;
}

.dsh-invest-ui-code-code {
  color: var(--dsw-alias-state-business-primary, currentColor);
}

.dsh-invest-ui-code-quote {
  color: var(--dsw-alias-label-secondary, inherit);
  font-style: italic;
}

.dsh-invest-ui-code-list {
  color: var(--dsw-alias-brand-primary, #2962ff);
}

.dsh-invest-ui-code-strike {
  text-decoration: line-through;
}

.dsh-invest-ui-code-comment {
  color: var(--dsw-alias-label-tertiary, inherit);
  font-style: italic;
}

.dsh-invest-ui-code-muted {
  color: var(--dsw-alias-label-tertiary, inherit);
}

@media (prefers-reduced-motion: reduce) {
  .dsh-invest-ui-tabs-indicator {
    transition: none;
  }

  .dsh-invest-ui-book-bar {
    transition: none;
  }
}
`;

/**
 * 本版本的样式标签 id。
 *
 * 不能固定成一个 id：各个消费包是**独立打包**的，核心更新后装回旧版行情页时，
 * 旧副本先注入的标签会让新组件缺样式。带上内容版本号后，新副本会追加自己的
 * 一份（CSS 是累积的，重复规则无害），旧副本也不会被删。
 */
export const UI_PRIMITIVES_STYLE_ID = `dsh-invest-ui-primitives-styles-${versionOf(UI_PRIMITIVES_CSS)}`;

/**
 * 幂等注入共享样式。
 * @param doc - 目标文档；Node/SSR 下可传 undefined。
 * @returns 移除本次注入的函数；本版本已存在时是 no-op。
 */
export function ensureUiPrimitivesStyles(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): () => void {
  if (doc === undefined) return () => { /* SSR：没有 DOM 可注入 */ };
  const existing = doc.getElementById(UI_PRIMITIVES_STYLE_ID);
  if (existing !== null) return () => { /* 本版本已由另一个实例注入 */ };
  const style = doc.createElement('style');
  style.id = UI_PRIMITIVES_STYLE_ID;
  style.textContent = UI_PRIMITIVES_CSS;
  doc.head.appendChild(style);
  return () => { style.remove(); };
}
