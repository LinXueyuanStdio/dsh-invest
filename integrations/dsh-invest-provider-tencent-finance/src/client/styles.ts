/**
 * 「成交趋势」「全球机会」两张卡与详情 body 的样式（作用域化）。
 *
 * 外框、卡槽网格与卡片标题由首页画，这里只画 body：成交趋势的最新值/柱状走势/
 * 逐日列表，以及全球机会的七行快照与详情表。三条规矩与仓库其余界面一致：每个
 * 顶层选择器以 `.dsh-invest-*` 开头；主题令牌只用宿主声明过的名字且带 fallback；
 * 响应式走容器查询（卡片根是容器）。
 *
 * @module dsh-invest-provider-tencent-finance/client/styles
 */

const STYLE_ID = 'dsh-invest-provider-tencent-finance-styles';

/** 样式表正文；`tests/client/cards.spec.tsx` 的类名覆盖用例逐条核对渲染出的类。 */
export const TENCENT_CSS = `
.dsh-invest-tencent-card,
.dsh-invest-tencent-detail {
  --tencent-text: var(--dsw-alias-label-primary, #e6e8eb);
  --tencent-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --tencent-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --tencent-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --tencent-bar: var(--dsw-alias-label-tertiary, #8a8f98);
  --tencent-bar-latest: var(--dsw-alias-state-business-primary, #2563eb);
  --tencent-up: var(--dsw-alias-state-error-primary, #e5484d);
  --tencent-down: var(--dsw-alias-state-success-primary, #0ecb81);
  min-width: 0;
  color: var(--tencent-text);
  font-size: 12px;
  line-height: 1.45;
}

.dsh-invest-tencent-card {
  container-type: inline-size;
}

.dsh-invest-tencent-detail {
  container-type: inline-size;
}

.dsh-invest-tencent-state {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  padding: 6px 2px;
  color: var(--tencent-muted);
}

.dsh-invest-tencent-state-hint {
  font-size: 11px;
}

.dsh-invest-tencent-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.dsh-invest-tencent-state-loading {
  gap: 7px;
  padding: 7px 2px;
}

.dsh-invest-tencent-skeleton-line {
  height: 8px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--tencent-text) 7%, transparent);
}

.dsh-invest-tencent-skeleton-line.is-wide {
  width: 100%;
}

.dsh-invest-tencent-skeleton-line.is-mid {
  width: 76%;
}

.dsh-invest-tencent-skeleton-line.is-short {
  width: 48%;
}


.dsh-invest-tencent-state-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: var(--tencent-text);
}

.dsh-invest-tencent-error-message {
  color: var(--tencent-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-tencent-retry {
  min-height: 28px;
  padding: 2px 10px;
  border: 1px solid var(--tencent-border);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.dsh-invest-tencent-retry:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #2563eb);
  outline-offset: 1px;
}

.dsh-invest-tencent-stale {
  margin: 0 0 4px;
  color: var(--tencent-muted);
  font-size: 11px;
}

/* 标签 / 数值 / 日期 / 涨跌各占一列:窄卡也不会折行,视觉起点永远一致。 */
.dsh-invest-tencent-latest {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 2px;
  padding-bottom: 5px;
  border-bottom: 1px solid color-mix(in srgb, var(--tencent-border) 55%, transparent);
}

.dsh-invest-tencent-latest-label {
  color: var(--tencent-muted);
  font-size: 10.5px;
}

.dsh-invest-tencent-amount {
  color: var(--tencent-text);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 20px;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-latest.is-detail .dsh-invest-tencent-amount {
  font-size: 26px;
}

.dsh-invest-tencent-date {
  min-width: 0;
  overflow: hidden;
  color: var(--tencent-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-tencent-change {
  padding: 1px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--tencent-text) 5%, transparent);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-change.dsh-invest-tencent-up {
  background: color-mix(in srgb, var(--tencent-up) 10%, transparent);
}

.dsh-invest-tencent-change.dsh-invest-tencent-down {
  background: color-mix(in srgb, var(--tencent-down) 10%, transparent);
}

.dsh-invest-tencent-up {
  color: var(--tencent-up);
}

.dsh-invest-tencent-down {
  color: var(--tencent-down);
}

.dsh-invest-tencent-chart {
  display: block;
  width: 100%;
  height: 32px;
  overflow: hidden;
}

.dsh-invest-tencent-chart-baseline {
  stroke: color-mix(in srgb, var(--tencent-border) 90%, transparent);
  stroke-width: 0.4;
  stroke-dasharray: 1.2 1.8;
}

.dsh-invest-tencent-chart-detail {
  height: 120px;
  margin: 6px 0 10px;
}

.dsh-invest-tencent-bar {
  fill: var(--tencent-bar);
}

.dsh-invest-tencent-bar-latest {
  fill: var(--tencent-bar-latest);
}

.dsh-invest-tencent-caption {
  margin: 3px 0 0;
  color: var(--tencent-muted);
  font-size: 10px;
}

.dsh-invest-tencent-caveat {
  margin: 1px 0 0;
  color: var(--tencent-muted);
  font-size: 10px;
}

.dsh-invest-tencent-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-tencent-row {
  display: grid;
  grid-template-columns: 6.6em minmax(0, 1fr) 6.2em;
  align-items: center;
  gap: 6px;
  padding: 3px 4px;
  border-radius: 6px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-row-head {
  color: var(--tencent-muted);
  font-size: 10.5px;
  border-bottom: 1px solid var(--tencent-border);
  border-radius: 0;
}

.dsh-invest-tencent-row-head span {
  white-space: nowrap;
}

.dsh-invest-tencent-num {
  text-align: right;
}

/* 全球机会：卡片是两列七行（窄容器一列），详情是八列表。 */

.dsh-invest-tencent-global-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
  margin-bottom: 4px;
}

/* 每个资产是一枚小牌:名字一行、价格与涨跌一行,两列拼成一块行情板。 */
.dsh-invest-tencent-global-row {
  display: grid;
  grid-template-areas: 'name name' 'value change';
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 2px 6px;
  min-width: 0;
  padding: 6px 7px;
  border: 1px solid color-mix(in srgb, var(--tencent-border) 85%, transparent);
  border-radius: 9px;
  background: color-mix(in srgb, var(--tencent-text) 3%, transparent);
  font-variant-numeric: tabular-nums;
}

@media (hover: hover) {
  .dsh-invest-tencent-global-row:hover {
    border-color: color-mix(in srgb, var(--tencent-bar-latest) 26%, var(--tencent-border));
  }
}

/* 七个资产两列排:最后一个不能被留在半格里,让它横跨整行。 */
.dsh-invest-tencent-global-row:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}

.dsh-invest-tencent-global-name {
  display: flex;
  grid-area: name;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  color: var(--tencent-soft);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-tencent-global-tone {
  flex: none;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--tencent-muted);
}

.dsh-invest-tencent-global-tone[data-tone='up'] {
  background: var(--tencent-up);
}

.dsh-invest-tencent-global-tone[data-tone='down'] {
  background: var(--tencent-down);
}

.dsh-invest-tencent-global-tone[data-tone='missing'] {
  opacity: 0.4;
}

.dsh-invest-tencent-global-value {
  grid-area: value;
  color: var(--tencent-text);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.15;
}

.dsh-invest-tencent-global-change {
  display: inline-flex;
  grid-area: change;
  justify-content: flex-end;
  gap: 4px;
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 10px;
}

.dsh-invest-tencent-global-pct {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-global-missing {
  grid-column: 1 / -1;
  color: var(--tencent-muted);
  font-size: 11px;
}

.dsh-invest-tencent-asof {
  display: inline;
  margin: 0;
  color: var(--tencent-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-source {
  display: inline;
  margin: 0 0 0 6px;
  color: var(--tencent-muted);
  font-size: 10px;
}

.dsh-invest-tencent-global-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-tencent-global-table-row {
  display: grid;
  grid-template-columns: minmax(4.6em, 1.5fr) repeat(6, minmax(0, 1fr)) minmax(7.4em, 1.1fr);
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 4px;
  border-radius: 6px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-global-table-head {
  color: var(--tencent-muted);
  font-size: 11px;
  border-bottom: 1px solid var(--tencent-border);
  border-radius: 0;
}

.dsh-invest-tencent-global-cell {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-tencent-global-time {
  padding-left: 6px;
  color: var(--tencent-muted);
  font-size: 11px;
}

@container (max-width: 320px) {
  .dsh-invest-tencent-global-list {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container (max-width: 520px) {
  .dsh-invest-tencent-global-table-row {
    gap: 4px;
    font-size: 11px;
  }
}

@container (max-width: 220px) {
  .dsh-invest-tencent-row {
    grid-template-columns: 5.6em minmax(0, 1fr) 5.8em;
    gap: 4px;
  }
}
`;

/**
 * 把样式表插进文档一次。多次调用（重挂/HMR）不会重复插入。
 */
export function ensureStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID) !== null) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = TENCENT_CSS;
  document.head.append(style);
}
