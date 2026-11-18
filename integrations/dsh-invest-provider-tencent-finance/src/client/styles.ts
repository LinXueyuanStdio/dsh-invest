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

.dsh-invest-tencent-latest {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 2px;
}

.dsh-invest-tencent-latest-label {
  color: var(--tencent-muted);
  font-size: 11px;
}

.dsh-invest-tencent-amount {
  font-size: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-latest.is-detail .dsh-invest-tencent-amount {
  font-size: 24px;
}

.dsh-invest-tencent-date {
  color: var(--tencent-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-change {
  font-variant-numeric: tabular-nums;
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
  height: 34px;
  overflow: visible;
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
  margin: 4px 0 0;
  color: var(--tencent-muted);
  font-size: 11px;
}

.dsh-invest-tencent-caveat {
  margin: 2px 0 0;
  color: var(--tencent-muted);
  font-size: 11px;
}

.dsh-invest-tencent-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-tencent-row {
  display: grid;
  grid-template-columns: 6.6em minmax(0, 1fr) 5.2em;
  align-items: center;
  gap: 6px;
  padding: 3px 4px;
  border-radius: 6px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-row-head {
  color: var(--tencent-muted);
  font-size: 11px;
  border-bottom: 1px solid var(--tencent-border);
  border-radius: 0;
}

.dsh-invest-tencent-num {
  text-align: right;
}

/* 全球机会：卡片是两列七行（窄容器一列），详情是八列表。 */

.dsh-invest-tencent-global-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 10px;
}

.dsh-invest-tencent-global-row {
  display: grid;
  grid-template-columns: minmax(4.6em, 1fr) auto minmax(6.2em, auto);
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  padding: 3px 4px;
  border-radius: 6px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-global-name {
  overflow: hidden;
  color: var(--tencent-soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-tencent-global-value {
  font-weight: 600;
  text-align: right;
}

.dsh-invest-tencent-global-change {
  display: inline-flex;
  justify-content: flex-end;
  gap: 5px;
  font-size: 11px;
}

.dsh-invest-tencent-global-pct {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-global-missing {
  grid-column: 2 / span 2;
  color: var(--tencent-muted);
  text-align: right;
}

.dsh-invest-tencent-asof {
  margin: 6px 0 0;
  color: var(--tencent-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-source {
  margin: 0;
  color: var(--tencent-muted);
  font-size: 11px;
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
    grid-template-columns: 5.6em minmax(0, 1fr) 4.6em;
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
