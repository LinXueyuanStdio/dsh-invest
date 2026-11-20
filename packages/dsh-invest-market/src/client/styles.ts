/**
 * 行情页样式表（作用域化 + 容器查询）。
 *
 * 三条规矩与核心一致：
 *  1. 每个顶层选择器都以 `.dsh-invest-market-*` 开头；
 *  2. 主题令牌只用宿主声明过的名字，并且都带 fallback；
 *  3. 响应式走容器查询，不用视口宽度 media query。
 *
 * @module dsh-invest-market/client/styles
 */

export const MARKET_CSS = `
.dsh-invest-market-empty-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  margin: 12px;
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.24));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.06));
}

.dsh-invest-market-empty-card p {
  margin: 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, inherit);
}

.dsh-invest-market-empty-card-action {
  padding: 4px 10px;
  border: 1px solid var(--dsw-alias-brand-primary, #4d6bfe);
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-market-root {
  --market-up: var(--dsw-alias-state-error-primary, #f6465d);
  --market-down: var(--dsw-alias-state-success-primary, #0ecb81);
  --market-text: var(--dsw-alias-label-primary, #e6e8eb);
  --market-text-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --market-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --market-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --market-bg: var(--dsw-alias-bg-base, transparent);
  --market-layer: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --market-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  --market-accent: #4d8dff;
  --market-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: auto;
  padding: 14px;
  color: var(--market-text);
  background: var(--market-bg);
  container-type: inline-size;
  font-size: 13px;
  line-height: 1.45;
}

.dsh-invest-market-root .is-up {
  color: var(--market-up);
}

.dsh-invest-market-root .is-down {
  color: var(--market-down);
}

.dsh-invest-market-root .is-flat {
  color: var(--market-text-soft);
}

.dsh-invest-market-root .is-unavailable {
  opacity: 0.55;
}

.dsh-invest-market-header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 4px;
  background: var(--market-bg);
}

.dsh-invest-market-heading {
  min-width: 0;
}

.dsh-invest-market-title {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  letter-spacing: 0.01em;
}

.dsh-invest-market-subtitle {
  margin: 2px 0 0;
  color: var(--market-muted);
  font-size: 12px;
}

.dsh-invest-market-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex: none;
  flex-wrap: wrap;
}

.dsh-invest-market-status {
  border: 1px solid currentColor;
  border-radius: 999px;
  padding: 1px 7px;
  font-size: 10px;
  line-height: 1.5;
  white-space: nowrap;
}

.dsh-invest-market-status.is-trading {
  color: var(--market-accent);
}

.dsh-invest-market-status.is-auction,
.dsh-invest-market-status.is-break,
.dsh-invest-market-status.is-preopen {
  color: var(--market-warn);
}

.dsh-invest-market-status.is-closed {
  color: var(--market-muted);
}

.dsh-invest-market-stale {
  color: var(--market-warn);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-updated {
  color: var(--market-muted);
  font-size: 11px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--market-border);
  border-radius: 7px;
  color: var(--market-text-soft);
  background: transparent;
  cursor: pointer;
}

@media (hover: hover) {
  .dsh-invest-market-icon-button:hover {
    color: var(--market-text);
    background: var(--market-hover);
  }
}

.dsh-invest-market-icon-button:focus-visible,
.dsh-invest-market-text-button:focus-visible,
.dsh-invest-market-news-title:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

.dsh-invest-market-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-section-head,
.dsh-invest-market-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-section-title {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.06em;
}

.dsh-invest-market-chips {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  flex-wrap: wrap;
  min-width: 0;
}

.dsh-invest-market-chip {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border: 1px solid currentColor;
  border-radius: 999px;
  color: var(--market-muted);
  background: transparent;
  font-family: inherit;
  font-size: 9px;
  line-height: 1.6;
  white-space: nowrap;
}

.dsh-invest-market-chip.is-cached {
  color: var(--market-accent);
}

.dsh-invest-market-chip.is-stale,
.dsh-invest-market-chip.is-error {
  color: var(--market-warn);
}

.dsh-invest-market-chip.is-action {
  cursor: pointer;
}

@media (hover: hover) {
  .dsh-invest-market-chip.is-action:hover {
    background: var(--market-hover);
  }
}

.dsh-invest-market-item-state {
  color: var(--market-muted);
  font-size: 9px;
  line-height: 1.4;
}

.dsh-invest-market-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid var(--market-border);
  border-radius: 9px;
  background: var(--market-layer);
}

.dsh-invest-market-card-title {
  margin: 0;
  color: var(--market-text-soft);
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-market-global {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: thin;
}

.dsh-invest-market-global-item {
  display: grid;
  gap: 1px;
  flex: 0 0 auto;
  min-width: 82px;
  padding: 6px 8px;
  border: 1px solid var(--market-border);
  border-radius: 8px;
  background: var(--market-layer);
}

.dsh-invest-market-global-item.is-clickable {
  cursor: pointer;
  color: inherit;
  font: inherit;
  text-align: left;
}

.dsh-invest-market-global-item.is-clickable:hover {
  border-color: var(--market-accent, var(--market-border));
}

.dsh-invest-market-global-item:disabled {
  cursor: default;
}

.dsh-invest-market-global-name {
  color: var(--market-muted);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-global-price {
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-global-pct {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-indices {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-index {
  display: grid;
  gap: 1px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--market-border);
  border-radius: 9px;
  background: var(--market-layer);
}

.dsh-invest-market-index-name {
  color: var(--market-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-index-price {
  font-size: 17px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-index-pct {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-index-amount {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-pulse,
.dsh-invest-market-hotspots {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-breadth {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-market-breadth-labels {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-breadth-track {
  display: flex;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--market-border);
}

.dsh-invest-market-breadth-seg {
  height: 100%;
}

.dsh-invest-market-breadth-seg.is-up {
  background: var(--market-up);
}

.dsh-invest-market-breadth-seg.is-down {
  background: var(--market-down);
}

.dsh-invest-market-breadth-seg.is-flat {
  background: var(--market-muted);
}

.dsh-invest-market-turnover {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-market-turnover-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.dsh-invest-market-turnover-amount {
  font-size: 18px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-change {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-meta {
  display: grid;
  grid-template-columns: auto 1fr auto 1fr;
  gap: 4px 8px;
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-turnover-meta strong {
  color: var(--market-text-soft);
  font-weight: 500;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-series {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 34px;
}

.dsh-invest-market-turnover-bar-wrap {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  height: 100%;
  min-width: 0;
}

.dsh-invest-market-turnover-bar {
  width: 100%;
  border-radius: 2px 2px 0 0;
  background: var(--market-accent);
  opacity: 0.7;
}

.dsh-invest-market-turnover-bar-label {
  color: var(--market-muted);
  font-size: 9px;
  white-space: nowrap;
}

.dsh-invest-market-trends {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-trend {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--market-border);
  border-radius: 9px;
  background: var(--market-layer);
}

.dsh-invest-market-trend-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.dsh-invest-market-trend-name {
  color: var(--market-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-trend-pct {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-chart {
  display: block;
  width: 100%;
  height: 56px;
}

.dsh-invest-market-chart-baseline {
  stroke: var(--market-border);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.dsh-invest-market-chart-average {
  stroke: var(--market-muted);
  stroke-width: 1;
  stroke-dasharray: 2 2;
  opacity: 0.7;
}

.dsh-invest-market-chart-price {
  stroke: var(--market-accent);
  stroke-width: 1.5;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.dsh-invest-market-chart.is-up .dsh-invest-market-chart-price {
  stroke: var(--market-up);
}

.dsh-invest-market-chart.is-down .dsh-invest-market-chart-price {
  stroke: var(--market-down);
}

.dsh-invest-market-chart-empty {
  display: grid;
  place-items: center;
  height: 56px;
  border-radius: 6px;
  color: var(--market-muted);
  background: var(--market-layer);
  font-size: 10px;
}

.dsh-invest-market-movers {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-rows {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-row {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-row:first-child {
  border-top: 0;
}

.dsh-invest-market-rank {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-identity {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-market-name {
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-code {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-value {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  min-width: 0;
}

.dsh-invest-market-primary {
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-secondary {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-news-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  align-items: start;
}

.dsh-invest-market-news-card {
  min-height: 120px;
}

.dsh-invest-market-news {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-news-item {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  column-gap: 8px;
  row-gap: 2px;
  padding: 6px 0;
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-news-item:first-child {
  border-top: 0;
}

.dsh-invest-market-news-time {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-news-title {
  color: var(--market-text);
  font-size: 12px;
  line-height: 1.4;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.dsh-invest-market-news-title:hover {
  text-decoration: underline;
}

.dsh-invest-market-news-summary {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--market-text-soft);
  font-size: 11px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.dsh-invest-market-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border: 1px solid var(--market-border);
  border-radius: 8px;
  color: var(--market-text-soft);
  background: var(--market-layer);
  font-size: 11px;
}

.dsh-invest-market-notice-text {
  flex: none;
}

.dsh-invest-market-notice-detail {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--market-muted);
}

.dsh-invest-market-text-button {
  flex: none;
  margin-left: auto;
  padding: 2px 8px;
  border: 1px solid var(--market-border);
  border-radius: 6px;
  color: var(--market-text);
  background: transparent;
  font-size: 11px;
  cursor: pointer;
}

@media (hover: hover) {
  .dsh-invest-market-text-button:hover {
    background: var(--market-hover);
  }
}

.dsh-invest-market-empty {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
}

.dsh-invest-market-empty-title {
  color: var(--market-text-soft);
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-market-empty-detail {
  font-size: 10px;
}

.dsh-invest-market-hint {
  margin: 0;
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-index.is-clickable,
.dsh-invest-market-row.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-index.is-clickable {
  width: 100%;
  color: inherit;
  font: inherit;
  text-align: left;
}

.dsh-invest-market-index.is-clickable:hover,
.dsh-invest-market-row.is-clickable:hover {
  background: var(--market-hover);
}

.dsh-invest-market-index.is-clickable:focus-visible,
.dsh-invest-market-row.is-clickable:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

.dsh-invest-market-facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 8px;
  margin: 0;
}

.dsh-invest-market-facts > div {
  padding: 8px;
  border-radius: 6px;
  background: var(--dsh-color-fill-secondary, rgb(127 127 127 / 8%));
}

.dsh-invest-market-facts dt {
  opacity: 0.62;
  font-size: 0.86em;
}

.dsh-invest-market-facts dd {
  margin: 3px 0 0;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.dsh-invest-market-ownership {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dsh-invest-market-ownership-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dsh-invest-market-ownership-title {
  margin: 0;
  font-size: 0.95em;
  opacity: 0.76;
}

.dsh-invest-market-research-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 4px;
  border-bottom: 1px solid var(--dsh-color-border-subtle, rgb(127 127 127 / 16%));
}

.dsh-invest-market-research-title {
  color: inherit;
  font-weight: 550;
  text-decoration: none;
}

.dsh-invest-market-research-title:hover {
  text-decoration: underline;
}

.dsh-invest-market-research-meta {
  opacity: 0.66;
  font-size: 0.92em;
}

.dsh-invest-market-data-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-data-table th,
.dsh-invest-market-data-table td {
  padding: 5px 6px;
  border-bottom: 1px solid var(--dsh-color-border-subtle, rgb(127 127 127 / 16%));
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-market-data-table th:first-child,
.dsh-invest-market-data-table td:first-child {
  text-align: left;
}

.dsh-invest-market-fund-flow-summary {
  display: flex;
  gap: 10px;
  align-items: baseline;
  padding: 6px 4px;
}

.dsh-invest-market-data-table .is-up {
  color: var(--dsh-color-danger, #d33);
}

.dsh-invest-market-data-table .is-down {
  color: var(--dsh-color-success, #080);
}

.dsh-invest-market-detail-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-board-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 8px;
  align-items: center;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-board-row:hover {
  background: var(--dsh-color-fill-secondary, rgb(127 127 127 / 10%));
}

.dsh-invest-market-board-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-board-code {
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-change {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-change.is-up {
  color: var(--dsh-color-danger, #d33);
}

.dsh-invest-market-change.is-down {
  color: var(--dsh-color-success, #080);
}

.dsh-invest-market-detail-tab {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-constituents {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-constituent-weight {
  min-width: 64px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-constituent-row.is-static {
  cursor: default;
}

.dsh-invest-market-constituent-more {
  align-self: center;
  margin-top: 8px;
}

.dsh-invest-market-constituent-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-constituent-index {
  letter-spacing: 0.04em;
}

.dsh-invest-market-constituent-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-constituent-row {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto 22px;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 4px 2px;
  border: 0;
  border-top: 1px solid var(--market-border);
  color: inherit;
  background: transparent;
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-constituent-list li:first-child .dsh-invest-market-constituent-row {
  border-top: 0;
}

.dsh-invest-market-constituent-row:hover {
  background: var(--market-hover);
}

.dsh-invest-market-constituent-row:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

.dsh-invest-market-constituent-rank {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-constituent-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-constituent-code,
.dsh-invest-market-constituent-market {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-loading {
  min-height: 40px;
}

.dsh-invest-market-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

.dsh-invest-market-skeleton-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-market-skeleton-row {
  display: block;
  height: 12px;
  border-radius: 4px;
  background: var(--market-layer);
}

@container (max-width: 900px) {
  .dsh-invest-market-movers {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 720px) {
  .dsh-invest-market-indices {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dsh-invest-market-news-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container (max-width: 560px) {
  .dsh-invest-market-pulse,
  .dsh-invest-market-hotspots,
  .dsh-invest-market-movers {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container (max-width: 420px) {
  .dsh-invest-market-trends {
    grid-template-columns: minmax(0, 1fr);
  }

  .dsh-invest-market-subtitle {
    display: none;
  }
}

@media (pointer: coarse) {
  .dsh-invest-market-icon-button {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-market-text-button {
    min-height: 40px;
    padding: 8px 12px;
    font-size: 12px;
  }
}
`;

/** 样式元素 id（幂等注入的判据）。 */
const STYLE_ID = 'dsh-invest-market-styles';

/**
 * 注入样式（只注入一份）。
 * @param doc - 文档；缺省用全局 `document`。
 * @returns 本次是否真的插入了。
 */
export function ensureStyles(
  doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
): boolean {
  if (doc === undefined) return false;
  if (doc.getElementById(STYLE_ID) !== null) return false;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = MARKET_CSS;
  doc.head.appendChild(style);
  return true;
}
