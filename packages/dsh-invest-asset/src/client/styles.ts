/**
 * 本插件的样式表(作用域化 + 容器查询)。
 *
 * 三条规矩与核心一致:
 *  1. 每个顶层选择器都以 `.dsh-invest-asset-*` 开头 —— 这是宿主界面里的一个页面,
 *     裸元素选择器或与宿主撞名的类会污染整个 DSH;
 *  2. 主题令牌只用宿主声明过的名字,并且都带 fallback(读不到时仍有可读颜色);
 *  3. 响应式走容器查询,不用视口 media:侧栏宽度跟随折叠/拖拽,而视口不动。
 *
 * @module dsh-invest-asset/client/styles
 */

export const ASSET_CSS = `
.dsh-invest-asset-root {
  /*
   * 涨=红、跌=绿,与自选/K 线的中文口径一致;分不清方向时用 --asset-muted。
   * 颜色只作为**语义**给类用,数据本身不带方向假设。
   */
  --asset-up: var(--dsh-invest-up, var(--dsw-alias-state-error-primary, #f6465d));
  --asset-down: var(--dsh-invest-down, var(--dsw-alias-state-success-primary, #0ecb81));
  --asset-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --asset-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --asset-bg: var(--dsw-alias-bg-base, transparent);
  --asset-layer: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --asset-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  --asset-text: var(--dsw-alias-label-primary, #e6e8eb);
  --asset-text-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --asset-accent: #4d8dff;
  --asset-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: auto;
  color: var(--asset-text);
  background: var(--asset-bg);
  container-type: inline-size;
  font-size: 13px;
  line-height: 1.45;
}

.dsh-invest-asset-header {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px 8px;
  background: var(--asset-bg);
}

.dsh-invest-asset-heading {
  min-width: 0;
}

.dsh-invest-asset-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.dsh-invest-asset-subtitle {
  margin: 2px 0 0;
  color: var(--asset-muted);
  font-size: 12px;
}

.dsh-invest-asset-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.dsh-invest-asset-updated {
  color: var(--asset-muted);
  font-size: 11px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-asset-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--asset-border);
  border-radius: 7px;
  color: var(--asset-text-soft);
  background: transparent;
  cursor: pointer;
}

@media (hover: hover) {
  .dsh-invest-asset-icon-button:hover:not(:disabled) {
    color: var(--asset-text);
    background: var(--asset-hover);
  }
}

.dsh-invest-asset-icon-button:disabled {
  cursor: default;
  opacity: 0.55;
}

.dsh-invest-asset-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin: 0 14px 8px;
  padding: 8px 10px;
  border: 1px solid var(--asset-border);
  border-radius: 8px;
  background: var(--asset-layer);
  color: var(--asset-text-soft);
  font-size: 12px;
}

.dsh-invest-asset-banner.is-error {
  border-color: color-mix(in srgb, var(--asset-up) 45%, var(--asset-border));
}

.dsh-invest-asset-banner.is-warn {
  border-color: color-mix(in srgb, var(--asset-warn) 45%, var(--asset-border));
}

.dsh-invest-asset-banner-main {
  min-width: 0;
}

.dsh-invest-asset-banner-title {
  color: var(--asset-text);
  font-weight: 600;
}

.dsh-invest-asset-banner-hint {
  margin-top: 2px;
  color: var(--asset-muted);
  overflow-wrap: anywhere;
}

.dsh-invest-asset-inline-button {
  flex: none;
  padding: 3px 8px;
  border: 1px solid var(--asset-border);
  border-radius: 6px;
  color: var(--asset-text);
  background: transparent;
  cursor: pointer;
  font-size: 12px;
}

@media (hover: hover) {
  .dsh-invest-asset-inline-button:hover {
    background: var(--asset-hover);
  }
}

.dsh-invest-asset-failures {
  margin: 0 14px 8px;
  padding: 8px 10px;
  border: 1px dashed var(--asset-border);
  border-radius: 8px;
  color: var(--asset-text-soft);
  font-size: 12px;
}

.dsh-invest-asset-failure-list {
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-asset-failure-item {
  display: flex;
  gap: 8px;
  min-width: 0;
  padding: 1px 0;
  overflow-wrap: anywhere;
}

.dsh-invest-asset-failure-id {
  flex: none;
  max-width: 45%;
  color: var(--asset-muted);
  overflow-wrap: anywhere;
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, monospace);
}

.dsh-invest-asset-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
  padding: 0 14px 10px;
}

.dsh-invest-asset-kpi {
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--asset-border);
  border-radius: 8px;
  background: var(--asset-layer);
}

.dsh-invest-asset-kpi-label {
  color: var(--asset-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-asset-kpi-value {
  margin-top: 2px;
  font-size: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-asset-kpi-sub {
  margin-top: 1px;
  color: var(--asset-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-asset-switch {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 14px 8px;
}

.dsh-invest-asset-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid transparent;
  border-radius: 999px;
  color: var(--asset-text-soft);
  background: transparent;
  cursor: pointer;
  font-size: 12px;
}

@media (hover: hover) {
  .dsh-invest-asset-tab:hover {
    background: var(--asset-hover);
  }
}

.dsh-invest-asset-tab[aria-selected='true'] {
  border-color: color-mix(in srgb, var(--asset-accent) 55%, var(--asset-border));
  color: var(--asset-text);
  background: color-mix(in srgb, var(--asset-accent) 14%, transparent);
}

.dsh-invest-asset-tab-count {
  padding: 0 5px;
  border-radius: 999px;
  color: var(--asset-muted);
  background: var(--asset-hover);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-asset-status {
  padding: 0 14px 8px;
  color: var(--asset-muted);
  font-size: 12px;
}

.dsh-invest-asset-empty {
  margin: 0 14px 14px;
  padding: 22px 16px;
  border: 1px dashed var(--asset-border);
  border-radius: 10px;
  text-align: center;
}

.dsh-invest-asset-empty-title {
  color: var(--asset-text);
  font-size: 13px;
  font-weight: 600;
}

.dsh-invest-asset-empty-action {
  margin-top: 10px;
  padding: 6px 12px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.24));
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-asset-empty-hint {
  margin-top: 4px;
  color: var(--asset-muted);
  font-size: 12px;
}

.dsh-invest-asset-layout {
  display: grid;
  grid-template-columns: minmax(220px, 300px) minmax(0, 1fr);
  gap: 10px;
  align-items: start;
  padding: 0 14px 14px;
  min-height: 0;
}

.dsh-invest-asset-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-asset-card {
  display: block;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--asset-border);
  border-radius: 8px;
  color: inherit;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

@media (hover: hover) {
  .dsh-invest-asset-card:hover {
    background: var(--asset-hover);
  }
}

.dsh-invest-asset-card[aria-selected='true'] {
  border-color: color-mix(in srgb, var(--asset-accent) 60%, var(--asset-border));
  background: color-mix(in srgb, var(--asset-accent) 10%, transparent);
}

.dsh-invest-asset-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.dsh-invest-asset-card-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.dsh-invest-asset-card-scope {
  flex: none;
  color: var(--asset-muted);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.dsh-invest-asset-card-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  margin-top: 3px;
  color: var(--asset-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-asset-card-metric {
  white-space: nowrap;
}

.dsh-invest-asset-card-metric strong {
  color: var(--asset-text-soft);
  font-weight: 500;
}

.dsh-invest-asset-card-scope-line {
  margin-top: 2px;
  color: var(--asset-muted);
  font-size: 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-asset-detail {
  min-width: 0;
  border: 1px solid var(--asset-border);
  border-radius: 10px;
  background: var(--asset-bg);
}

.dsh-invest-asset-detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px 10px;
  padding: 10px 12px 8px;
  border-bottom: 1px solid var(--asset-border);
}

.dsh-invest-asset-detail-title {
  flex: 0 1 auto;
  min-width: 180px;
}

.dsh-invest-asset-detail-label {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-asset-detail-id {
  margin-top: 1px;
  color: var(--asset-muted);
  font-size: 11px;
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, monospace);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-asset-detail-totals {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 2px 12px;
  max-width: 100%;
  color: var(--asset-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-asset-detail-total strong {
  color: var(--asset-text-soft);
  font-weight: 500;
}

.dsh-invest-asset-section {
  padding: 10px 12px;
}

.dsh-invest-asset-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.dsh-invest-asset-section-title {
  font-size: 12px;
  font-weight: 600;
}

.dsh-invest-asset-section-meta {
  color: var(--asset-muted);
  font-size: 11px;
}

.dsh-invest-asset-table-wrap {
  container-type: inline-size;
  overflow-x: auto;
}

.dsh-invest-asset-table {
  width: 100%;
  min-width: 320px;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-asset-table th {
  padding: 4px 6px;
  border-bottom: 1px solid var(--asset-border);
  color: var(--asset-muted);
  font-size: 10px;
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

.dsh-invest-asset-table td {
  padding: 5px 6px;
  border-bottom: 1px solid color-mix(in srgb, var(--asset-border) 55%, transparent);
  white-space: nowrap;
}

.dsh-invest-asset-table tbody tr:last-child td {
  border-bottom: 0;
}

@media (hover: hover) {
  .dsh-invest-asset-table tbody tr:hover {
    background: var(--asset-hover);
  }
}

.dsh-invest-asset-num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-asset-symbol {
  margin-right: 6px;
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 12px;
}

.dsh-invest-asset-symbol-button {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.dsh-invest-asset-symbol-button:hover {
  color: var(--dsw-alias-label-primary, #202020);
  text-decoration: underline;
}

.dsh-invest-asset-symbol-button:focus-visible {
  outline: 2px solid var(--dsw-alias-accent, #4d8dff);
  outline-offset: 2px;
}

.dsh-invest-asset-side {
  display: inline-block;
  min-width: 28px;
  vertical-align: middle;
  padding: 0 4px;
  border: 1px solid var(--asset-border);
  border-radius: 4px;
  color: var(--asset-text-soft);
  font-size: 10px;
  text-align: center;
}

.dsh-invest-asset-side.is-long {
  border-color: color-mix(in srgb, var(--asset-up) 45%, var(--asset-border));
  color: var(--asset-up);
}

.dsh-invest-asset-side.is-short {
  border-color: color-mix(in srgb, var(--asset-down) 45%, var(--asset-border));
  color: var(--asset-down);
}

.dsh-invest-asset-up {
  color: var(--asset-up);
}

.dsh-invest-asset-down {
  color: var(--asset-down);
}

.dsh-invest-asset-flat {
  color: var(--asset-muted);
}

.dsh-invest-asset-empty-row {
  padding: 10px 6px;
  color: var(--asset-muted);
  font-size: 12px;
  text-align: center;
}

.dsh-invest-asset-recon {
  margin-top: 10px;
  padding: 8px 10px;
  border: 1px dashed color-mix(in srgb, var(--asset-warn) 45%, var(--asset-border));
  border-radius: 8px;
  background: color-mix(in srgb, var(--asset-warn) 7%, transparent);
}

.dsh-invest-asset-recon-title {
  color: var(--asset-warn);
  font-size: 12px;
  font-weight: 600;
}

.dsh-invest-asset-recon-hint {
  margin-top: 2px;
  color: var(--asset-muted);
  font-size: 11px;
}

.dsh-invest-asset-recon-table {
  width: 100%;
  margin-top: 6px;
  border-collapse: collapse;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-asset-recon-table th {
  padding: 3px 6px;
  color: var(--asset-muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

.dsh-invest-asset-recon-table td {
  padding: 3px 6px;
  white-space: nowrap;
}

.dsh-invest-asset-root[data-density='compact'] .dsh-invest-asset-table td {
  padding-top: 3px;
  padding-bottom: 3px;
}

.dsh-invest-asset-root[data-density='compact'] .dsh-invest-asset-card {
  padding: 6px 8px;
}

.dsh-invest-asset-root[data-density='compact'] .dsh-invest-asset-kpi {
  padding: 6px 8px;
}

.dsh-invest-asset-root[data-density='compact'] .dsh-invest-asset-kpi-value {
  font-size: 16px;
}

@media (pointer: coarse) {
  .dsh-invest-asset-icon-button {
    width: 40px;
    height: 40px;
    border-radius: 10px;
  }

  .dsh-invest-asset-tab {
    min-height: 40px;
    padding: 6px 12px;
    font-size: 13px;
  }

  .dsh-invest-asset-inline-button {
    min-height: 40px;
    padding: 8px 12px;
    font-size: 13px;
  }

  .dsh-invest-asset-card {
    min-height: 44px;
  }

  .dsh-invest-asset-check {
    min-height: 40px;
  }

  /*
   * iOS Safari 聚焦小于 16px 的文本框会放大整页，而且没有 JS 能还原。
   * 只放大文本类控件；checkbox 的触控面积由它所在的 label 承担。
   */
  .dsh-invest-asset-check input:not([type='checkbox']),
  .dsh-invest-asset-check select {
    min-height: 40px;
    font-size: 16px;
  }
}

@container (max-width: 720px) {
  .dsh-invest-asset-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .dsh-invest-asset-summary {
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  }

  .dsh-invest-asset-detail-head {
    flex-direction: column;
  }

  /*
   * 列方向下 flex-basis 是高度：不覆写会让标题拿到 180px 的空白。
   */
  .dsh-invest-asset-detail-title {
    flex: 0 0 auto;
    min-width: 0;
  }

  .dsh-invest-asset-detail-label,
  .dsh-invest-asset-detail-id {
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .dsh-invest-asset-detail-totals {
    justify-content: flex-start;
  }
}

@container (max-width: 480px) {
  .dsh-invest-asset-header {
    flex-direction: column;
    align-items: stretch;
    flex-wrap: nowrap;
  }

  .dsh-invest-asset-actions {
    justify-content: space-between;
  }

  .dsh-invest-asset-updated {
    white-space: normal;
  }

  .dsh-invest-asset-kpi-value {
    font-size: 16px;
  }

  /*
   * 五张汇总卡在 320/390 是两列，最后一张独占一行会留下半格空白；
   * 让它横跨整行，读起来是「总结」而不是漏了一张。
   */
  .dsh-invest-asset-summary > :last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }

  .dsh-invest-asset-recon-table td {
    white-space: normal;
    overflow-wrap: anywhere;
  }
}

/*
 * 表格按**自己拿到的宽度**折叠列或改成卡片:侧栏里详情区通常只有 300–500px,
 * 而根容器可能很宽(窗口/全屏)。容器查询挂在 table-wrap 上,不靠根宽度猜。
 */
@container (max-width: 680px) {
  .dsh-invest-asset-table .is-avg,
  .dsh-invest-asset-table .is-weight {
    display: none;
  }
}

/*
 * 再窄就不要再压列了:一行持仓变成一张卡片，所有字段都还在，不需要横向滚动。
 * 每个数值格用 data-label 当字段名，桌面表格里这个伪元素不显示。
 */
@container (max-width: 520px) {
  .dsh-invest-asset-table {
    min-width: 0;
  }

  .dsh-invest-asset-table thead {
    display: none;
  }

  .dsh-invest-asset-table,
  .dsh-invest-asset-table tbody {
    display: block;
  }

  .dsh-invest-asset-table tr {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 12px;
    padding: 9px 0;
    border-bottom: 1px solid color-mix(in srgb, var(--asset-border) 55%, transparent);
  }

  .dsh-invest-asset-table tbody tr:last-child {
    border-bottom: 0;
  }

  .dsh-invest-asset-table td,
  .dsh-invest-asset-table td.dsh-invest-asset-num,
  .dsh-invest-asset-table td.is-avg,
  .dsh-invest-asset-table td.is-mark,
  .dsh-invest-asset-table td.is-weight {
    display: block;
    padding: 0;
    border: 0;
    text-align: left;
    white-space: normal;
  }

  .dsh-invest-asset-table td::before {
    content: attr(data-label);
    display: block;
    color: var(--asset-muted);
    font-size: 10px;
    line-height: 1.3;
  }

  .dsh-invest-asset-table td:first-child {
    grid-column: 1 / -1;
    padding-bottom: 2px;
  }

  .dsh-invest-asset-table td:first-child::before {
    content: none;
  }

  .dsh-invest-asset-table td.dsh-invest-asset-empty-row {
    display: block;
    grid-column: 1 / -1;
    padding: 10px 0;
    text-align: center;
  }

  .dsh-invest-asset-table td.dsh-invest-asset-empty-row::before {
    content: none;
  }
}
`;

/** 样式表元素的 id(重复挂载时按它去重)。 */
const STYLE_ID = 'dsh-invest-asset-styles';

/**
 * 把样式表注入文档(幂等)。
 * @returns 本次是否真的注入了。
 */
export function ensureStyles(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.getElementById(STYLE_ID) !== null) return false;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = ASSET_CSS;
  document.head.appendChild(style);
  return true;
}
