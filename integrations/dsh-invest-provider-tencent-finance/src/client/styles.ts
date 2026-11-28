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


/*
 * 失败态：左侧一道警告色状态轨 + 原因 + 重试。琥珀不是错误红：这张卡的红/绿
 * 是涨跌方向，故障不是一次行情。
 */
.dsh-invest-tencent-state-error {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  /* 贴内容:原因与重试是一句话,宽卡里也不许拉成一条通栏横幅。 */
  width: fit-content;
  max-width: 100%;
  margin: 2px 0 1px;
  padding: 6px 8px 6px 9px;
  border-left: 2px solid color-mix(in srgb, var(--dsw-alias-state-warn-label, #b26b00) 62%, transparent);
  border-radius: 0 6px 6px 0;
  background: color-mix(in srgb, var(--dsw-alias-state-warn-label, #b26b00) 6%, transparent);
}

.dsh-invest-tencent-error-message {
  display: -webkit-box;
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  color: var(--tencent-text);
  font-size: 12px;
  line-height: 1.45;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.dsh-invest-tencent-retry {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-height: 22px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.32));
  border-radius: 6px;
  background: transparent;
  color: var(--tencent-soft);
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-invest-tencent-retry:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 65%, transparent);
  outline-offset: 1px;
}

@media (hover: hover) {
  .dsh-invest-tencent-retry:hover {
    color: var(--tencent-text);
    background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  }
}

@media (pointer: coarse) {
  .dsh-invest-tencent-retry {
    min-height: 40px;
  }
}



/* 标签 / 数值 / 日期 / 涨跌各占一列:窄卡也不会折行,视觉起点永远一致。 */
/* 成交趋势卡:摘要行(交易日数 + 口径 + 较前日)+ 最新值一行 + 走势图。 */
.dsh-invest-tencent-turnover-summary {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  margin: 0 0 3px;
  padding: 0 0 4px;
  border-bottom: 1px solid color-mix(in srgb, var(--tencent-border) 60%, transparent);
}

.dsh-invest-tencent-turnover-count {
  flex: none;
  color: var(--tencent-text);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-turnover-hint {
  min-width: 0;
  overflow: hidden;
  color: var(--tencent-muted);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-tencent-turnover-delta {
  flex: none;
  margin-left: auto;
  padding: 0 5px;
  border: 1px solid color-mix(in srgb, var(--tencent-bar-latest) 28%, transparent);
  border-radius: 4px;
  color: var(--tencent-bar-latest);
  background: color-mix(in srgb, var(--tencent-bar-latest) 8%, transparent);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  line-height: 1.6;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-tencent-turnover-hero {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  margin: 0 0 2px;
}

.dsh-invest-tencent-turnover-hero .dsh-invest-tencent-date {
  justify-self: end;
}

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

.dsh-invest-tencent-chart-average {
  stroke: color-mix(in srgb, var(--tencent-muted) 82%, transparent);
  stroke-width: 0.8;
  stroke-dasharray: 2 2;
  opacity: 0.7;
  vector-effect: non-scaling-stroke;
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
  grid-template-columns: 86px minmax(0, 1fr) 80px;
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

.dsh-invest-tencent-detail .dsh-invest-tencent-row {
  padding-block: 5px;
  border-bottom: 1px solid color-mix(in srgb, var(--tencent-border) 45%, transparent);
  border-radius: 0;
}

.dsh-invest-tencent-detail .dsh-invest-tencent-row:not(.dsh-invest-tencent-row-head):last-child {
  border-bottom: 0;
}

.dsh-invest-tencent-detail .dsh-invest-tencent-row-head {
  font-size: 11px;
}

.dsh-invest-tencent-detail .dsh-invest-tencent-global-table-row {
  padding-block: 6px;
  border-radius: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--tencent-border) 45%, transparent);
}

.dsh-invest-tencent-detail .dsh-invest-tencent-global-table-head {
  border-bottom: 1px solid var(--tencent-border);
}

.dsh-invest-tencent-detail .dsh-invest-tencent-global-table-row:last-child {
  border-bottom: 0;
}

.dsh-invest-tencent-num {
  text-align: right;
}

/* 全球机会：一张带表头的行情台账（指数 / 商品两组），没有涨跌条。 */

.dsh-invest-tencent-global-summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 2px;
  color: var(--tencent-muted);
  font-size: 10px;
}

.dsh-invest-tencent-global-summary-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-tencent-global-breadth {
  display: inline-flex;
  flex: none;
  gap: 7px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-global-breadth-flat {
  color: var(--tencent-muted);
}

/* 表头与数据行共用一套轨道(subgrid)：列宽由内容算一次，两边永远对齐。 */
.dsh-invest-tencent-global-ledger {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto auto;
  column-gap: 10px;
  min-width: 0;
}

.dsh-invest-tencent-global-head,
.dsh-invest-tencent-global-quote {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  align-items: center;
  min-width: 0;
}

.dsh-invest-tencent-global-head {
  padding: 0 0 4px;
  border-bottom: 1px solid color-mix(in srgb, var(--tencent-border) 80%, transparent);
  color: var(--tencent-muted);
  font-size: 10px;
}

.dsh-invest-tencent-global-group-head {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: 5px;
  padding: 7px 0 2px;
}

.dsh-invest-tencent-global-group-title {
  margin: 0;
  color: var(--tencent-muted);
  font-size: 10px;
  font-weight: 500;
}

.dsh-invest-tencent-global-group-count {
  min-width: 14px;
  padding: 0 4px;
  border-radius: 999px;
  color: var(--tencent-muted);
  background: color-mix(in srgb, var(--tencent-text) 6%, transparent);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 9px;
  line-height: 1.5;
  text-align: center;
}

.dsh-invest-tencent-global-quote {
  padding: 4px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--tencent-border) 45%, transparent);
  font-variant-numeric: tabular-nums;
}

.dsh-invest-tencent-global-quote:last-child {
  border-bottom: 0;
}

.dsh-invest-tencent-global-quote-name {
  min-width: 0;
  overflow: hidden;
  color: var(--tencent-soft);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-tencent-global-quote-price {
  color: var(--tencent-text);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  font-weight: 600;
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-tencent-global-quote-change,
.dsh-invest-tencent-global-quote-pct {
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-tencent-global-quote-missing {
  grid-column: 2 / -1;
  color: var(--tencent-muted);
  font-size: 10.5px;
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-tencent-global-footer {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin: 6px 0 0;
}

.dsh-invest-tencent-asof {
  color: var(--tencent-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-tencent-source {
  color: var(--tencent-muted);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-tencent-global-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-tencent-global-table-row {
  display: grid;
  grid-template-columns: minmax(72px, 1.5fr) repeat(6, minmax(0, 1fr)) minmax(96px, 1.1fr);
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

/* 半宽卡先收掉「涨跌额」列（表头与数据行同一套 class，一起收）。 */
@container (max-width: 340px) {
  .dsh-invest-tencent-global-ledger {
    grid-template-columns: minmax(0, 1fr) auto auto;
  }

  .dsh-invest-tencent-global-change-col {
    display: none;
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
    grid-template-columns: 73px minmax(0, 1fr) 75px;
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
