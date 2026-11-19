/**
 * 七张东财卡片 body 的样式(作用域化)。
 *
 * 外框、卡槽网格与卡片标题由首页画,这里只画 body:列宽、状态行、涨跌颜色。三条
 * 规矩与仓库其余界面一致:每个顶层选择器以 `.dsh-invest-*` 开头;主题令牌只用宿主
 * 声明过的名字且带 fallback;响应式走容器查询(卡片自己的根是容器,窄跨度时先收起
 * 次要列,而不是让整页横向溢出)。
 *
 * @module dsh-invest-provider-eastmoney/client/styles
 */

const STYLE_ID = 'dsh-invest-provider-eastmoney-styles';

/** 样式表正文;`tests/client/cards.spec.tsx` 的类名覆盖用例逐条核对渲染出的类。 */
export const EASTMONEY_CSS = `
.dsh-invest-eastmoney-card,
.dsh-invest-eastmoney-detail {
  --eastmoney-text: var(--dsw-alias-label-primary, #e6e8eb);
  --eastmoney-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --eastmoney-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --eastmoney-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --eastmoney-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  --eastmoney-up: var(--dsw-alias-state-error-primary, #e5484d);
  --eastmoney-down: var(--dsw-alias-state-success-primary, #0ecb81);
  --eastmoney-accent: var(--dsw-alias-state-business-primary, #2563eb);
  --eastmoney-gap: 4px;
  min-width: 0;
  color: var(--eastmoney-text);
  font-size: 12px;
  line-height: 1.45;
}

.dsh-invest-eastmoney-card {
  container-type: inline-size;
}

.dsh-invest-eastmoney-detail {
  container-type: inline-size;
}

.dsh-invest-eastmoney-caption {
  margin: 0 0 6px;
  color: var(--eastmoney-muted);
  font-size: 11px;
}

.dsh-invest-eastmoney-stale {
  margin: 0 0 6px;
  color: var(--eastmoney-muted);
  font-size: 11px;
}

.dsh-invest-eastmoney-table {
  display: grid;
  /* 列宽由父级网格定义,表头与每一行用 subgrid 共享 —— 这才是同一张表对齐的前提。 */
  column-gap: var(--eastmoney-gap);
  row-gap: 0;
  min-width: 0;
}

.dsh-invest-eastmoney-table[data-table='stocks'] {
  grid-template-columns: 1.8em minmax(0, 1fr) auto auto auto;
}

.dsh-invest-eastmoney-table[data-table='stocks-detail'] {
  grid-template-columns: 1.8em minmax(0, 1.6fr) 4.4em auto auto auto;
}

.dsh-invest-eastmoney-table[data-table='sectors'] {
  grid-template-columns: minmax(0, 1fr) auto auto minmax(0, 1fr);
}

.dsh-invest-eastmoney-table[data-table='limit-up'] {
  grid-template-columns: minmax(0, 1fr) auto auto minmax(0, 1.3fr);
}

.dsh-invest-eastmoney-table[data-table='limit-up-detail'] {
  grid-template-columns: minmax(0, 1.2fr) 4.4em auto auto auto auto minmax(0, 1.2fr);
}

.dsh-invest-eastmoney-table[data-table='capital-flow'] {
  grid-template-columns: minmax(0, 1fr) auto auto auto;
}

.dsh-invest-eastmoney-table[data-table='capital-flow-detail'] {
  grid-template-columns: 1.8em minmax(0, 1.4fr) 4.4em auto auto auto auto;
}

.dsh-invest-eastmoney-head,
.dsh-invest-eastmoney-row {
  display: grid;
  align-items: center;
  min-width: 0;
  /* 横向不留内缩:表头、数据行与卡片标题共用同一条左边线。 */
  padding: 4px 0;
  font-variant-numeric: tabular-nums;
}

/* 每个变体既是父级模板的名字,也是「这一行参与 subgrid」的锚点。 */
.dsh-invest-eastmoney-row-stocks,
.dsh-invest-eastmoney-row-stocks-detail,
.dsh-invest-eastmoney-row-sectors,
.dsh-invest-eastmoney-row-limit-up,
.dsh-invest-eastmoney-row-limit-up-detail,
.dsh-invest-eastmoney-row-capital-flow,
.dsh-invest-eastmoney-row-capital-flow-detail {
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
}

.dsh-invest-eastmoney-head {
  padding-bottom: 5px;
  color: var(--eastmoney-muted);
  font-size: 10.5px;
  border-bottom: 1px solid color-mix(in srgb, var(--eastmoney-border) 80%, transparent);
}

.dsh-invest-eastmoney-row {
  width: 100%;
  border: 0;
  border-radius: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--eastmoney-border) 50%, transparent);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}

.dsh-invest-eastmoney-row:last-child {
  border-bottom-color: transparent;
}

/* 板块行的相对强弱条:绝对定位在行底,不参与列宽计算。 */
.dsh-invest-eastmoney-row-bar {
  position: relative;
  overflow: hidden;
}

.dsh-invest-eastmoney-bar {
  position: absolute;
  inset: auto auto 0 0;
  height: 2px;
  border-radius: 0 2px 2px 0;
  pointer-events: none;
  opacity: 0.55;
}

.dsh-invest-eastmoney-bar-up {
  background: var(--eastmoney-up);
}

.dsh-invest-eastmoney-bar-down {
  background: var(--eastmoney-down);
}

@media (hover: hover) {
  .dsh-invest-eastmoney-row:hover {
    background: var(--eastmoney-hover);
  }
}

.dsh-invest-eastmoney-row:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #2563eb);
  outline-offset: -2px;
}

.dsh-invest-eastmoney-calendar-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-eastmoney-calendar-row {
  display: grid;
  grid-template-columns: 4.2em minmax(0, 1fr);
  gap: 7px;
  min-width: 0;
  padding: 6px 4px;
  border-bottom: 1px solid color-mix(in srgb, var(--eastmoney-border) 55%, transparent);
}

.dsh-invest-eastmoney-calendar-row:last-of-type {
  border-bottom-color: transparent;
}

.dsh-invest-eastmoney-calendar-when {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  color: var(--eastmoney-soft);
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
}

.dsh-invest-eastmoney-calendar-date {
  white-space: nowrap;
}

.dsh-invest-eastmoney-visually-hidden {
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

.dsh-invest-eastmoney-calendar-tile {
  position: relative;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 34px;
  border: 1px solid color-mix(in srgb, var(--eastmoney-border) 90%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--eastmoney-text) 4%, transparent);
  line-height: 1;
}

.dsh-invest-eastmoney-calendar-tile-month {
  color: var(--eastmoney-muted);
  font-size: 9px;
  letter-spacing: 0.04em;
}

.dsh-invest-eastmoney-calendar-tile-day {
  margin-top: 2px;
  color: var(--eastmoney-text);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-eastmoney-calendar-time {
  color: var(--eastmoney-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 10px;
}

.dsh-invest-eastmoney-calendar-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-eastmoney-calendar-event {
  min-width: 0;
  overflow: hidden;
  color: var(--eastmoney-text);
  font-size: 12.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-eastmoney-calendar-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: var(--eastmoney-muted);
  font-size: 11px;
  line-height: 1.35;
}

.dsh-invest-eastmoney-calendar-country {
  color: var(--eastmoney-soft);
}

.dsh-invest-eastmoney-calendar-importance {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--eastmoney-hover);
  font-size: 10.5px;
}

.dsh-invest-eastmoney-calendar-importance[data-importance='4'],
.dsh-invest-eastmoney-calendar-importance-high {
  color: var(--eastmoney-up);
  background: color-mix(in srgb, var(--eastmoney-up) 10%, transparent);
}

.dsh-invest-eastmoney-calendar-importance[data-importance='3'],
.dsh-invest-eastmoney-calendar-importance-medium {
  color: var(--eastmoney-soft);
}

.dsh-invest-eastmoney-calendar-importance-low {
  color: var(--eastmoney-muted);
}

.dsh-invest-eastmoney-calendar-value {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-eastmoney-calendar-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-eastmoney-calendar-source {
  margin: 6px 0 0;
  color: var(--eastmoney-muted);
  font-size: 11px;
}

.dsh-invest-eastmoney-calendar-table-head,
.dsh-invest-eastmoney-calendar-table-row {
  display: grid;
  grid-template-columns: 5.6em 3em minmax(0, 1.6fr) 4.2em 4.8em 4em 4em 4em;
  align-items: center;
  gap: var(--eastmoney-gap);
  min-width: 0;
  padding: 4px;
}

.dsh-invest-eastmoney-calendar-table-head {
  color: var(--eastmoney-muted);
  font-size: 11px;
  border-bottom: 1px solid var(--eastmoney-border);
}

.dsh-invest-eastmoney-calendar-cell {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-eastmoney-rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  color: var(--eastmoney-muted);
  background: color-mix(in srgb, var(--eastmoney-text) 5%, transparent);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-eastmoney-head .dsh-invest-eastmoney-rank {
  background: transparent;
}

.dsh-invest-eastmoney-row[data-rank='1'] .dsh-invest-eastmoney-rank {
  color: var(--eastmoney-accent, #2563eb);
  background: color-mix(in srgb, var(--eastmoney-accent, #2563eb) 12%, transparent);
}

.dsh-invest-eastmoney-row[data-rank='2'] .dsh-invest-eastmoney-rank {
  color: var(--eastmoney-soft);
  background: color-mix(in srgb, var(--eastmoney-text) 8%, transparent);
}

.dsh-invest-eastmoney-row[data-rank='3'] .dsh-invest-eastmoney-rank {
  color: var(--eastmoney-muted);
  background: color-mix(in srgb, var(--eastmoney-text) 7%, transparent);
}

.dsh-invest-eastmoney-name {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-eastmoney-name .dsh-invest-eastmoney-ticker {
  display: block;
  margin-left: 0;
  color: var(--eastmoney-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 10px;
  line-height: 1.2;
  letter-spacing: 0.02em;
}

.dsh-invest-eastmoney-ticker {
  margin-left: 6px;
  color: var(--eastmoney-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-eastmoney-num {
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

/* 涨跌幅用淡底胶囊;颜色仍来自 up/down,不引入第三套语义色。 */
.dsh-invest-eastmoney-pct {
  justify-self: end;
  padding: 1px 5px;
  border-radius: 5px;
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 11px;
}

.dsh-invest-eastmoney-pct.dsh-invest-eastmoney-up {
  background: color-mix(in srgb, var(--eastmoney-up) 10%, transparent);
}

.dsh-invest-eastmoney-pct.dsh-invest-eastmoney-down {
  background: color-mix(in srgb, var(--eastmoney-down) 10%, transparent);
}

.dsh-invest-eastmoney-streak {
  justify-self: end;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--eastmoney-up) 26%, transparent);
  border-radius: 999px;
  color: var(--eastmoney-up);
  background: color-mix(in srgb, var(--eastmoney-up) 8%, transparent);
  font-size: 10.5px;
}

.dsh-invest-eastmoney-up {
  color: var(--eastmoney-up);
}

.dsh-invest-eastmoney-down {
  color: var(--eastmoney-down);
}

.dsh-invest-eastmoney-reason {
  min-width: 0;
  overflow: hidden;
  color: var(--eastmoney-soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-eastmoney-count {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0 0 5px;
  padding: 0 1px 5px;
  border-bottom: 1px solid color-mix(in srgb, var(--eastmoney-border) 55%, transparent);
}

.dsh-invest-eastmoney-count-label {
  color: var(--eastmoney-muted);
  font-size: 10.5px;
}

.dsh-invest-eastmoney-count-value {
  color: var(--eastmoney-text);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 20px;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-eastmoney-ma-list {
  display: grid;
  grid-template-columns: 6.6em minmax(0, 1fr) auto auto;
  column-gap: var(--eastmoney-gap);
  row-gap: 0;
  min-width: 0;
}

.dsh-invest-eastmoney-ma-head,
.dsh-invest-eastmoney-ma-row {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  align-items: start;
  min-width: 0;
  padding: 5px 4px 5px 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--eastmoney-border) 55%, transparent);
}

.dsh-invest-eastmoney-ma-row {
  position: relative;
}

/* 时间轴:一条细线 + 每行一个节点,让「最近披露」有方向。 */
.dsh-invest-eastmoney-ma-row::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 0;
  bottom: 0;
  width: 1px;
  background: color-mix(in srgb, var(--eastmoney-border) 85%, transparent);
}

.dsh-invest-eastmoney-ma-row::after {
  content: '';
  position: absolute;
  left: 1.5px;
  top: 10px;
  width: 6px;
  height: 6px;
  border: 1px solid var(--eastmoney-border);
  border-radius: 50%;
  background: var(--eastmoney-text);
}

.dsh-invest-eastmoney-ma-head {
  color: var(--eastmoney-muted);
  font-size: 11px;
}

.dsh-invest-eastmoney-ma-date {
  color: var(--eastmoney-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-eastmoney-ma-main {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-eastmoney-ma-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-eastmoney-ma-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  color: var(--eastmoney-muted);
  font-size: 11px;
}

.dsh-invest-eastmoney-ma-acquirer {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-eastmoney-ma-progress {
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--eastmoney-accent, #2563eb) 24%, var(--eastmoney-border));
  border-radius: 999px;
  color: var(--eastmoney-soft);
  background: color-mix(in srgb, var(--eastmoney-accent, #2563eb) 7%, transparent);
  font-size: 10.5px;
  white-space: nowrap;
}

.dsh-invest-eastmoney-ma-amount {
  color: var(--eastmoney-soft);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-eastmoney-ma-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-eastmoney-ma-table-head,
.dsh-invest-eastmoney-ma-table-row {
  display: grid;
  grid-template-columns: 6.6em minmax(0, 1.6fr) 5.6em minmax(0, 1fr) 5.4em 5.2em;
  align-items: center;
  gap: var(--eastmoney-gap);
  min-width: 0;
  padding: 4px;
}

.dsh-invest-eastmoney-ma-table-head {
  color: var(--eastmoney-muted);
  font-size: 11px;
  border-bottom: 1px solid var(--eastmoney-border);
}

.dsh-invest-eastmoney-ma-table-head span {
  white-space: nowrap;
}

.dsh-invest-eastmoney-ma-cell {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-eastmoney-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 10px 2px;
  color: var(--eastmoney-muted);
}

.dsh-invest-eastmoney-state-loading {
  gap: 7px;
  padding: 7px 2px;
}

.dsh-invest-eastmoney-skeleton-line {
  height: 8px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--eastmoney-text) 7%, transparent);
}

.dsh-invest-eastmoney-skeleton-line.is-wide {
  width: 100%;
}

.dsh-invest-eastmoney-skeleton-line.is-mid {
  width: 76%;
}

.dsh-invest-eastmoney-skeleton-line.is-short {
  width: 48%;
}


.dsh-invest-eastmoney-state-error {
  color: var(--dsw-alias-state-error-primary, #e5484d);
}

.dsh-invest-eastmoney-error-message {
  color: var(--eastmoney-soft);
  overflow-wrap: anywhere;
}

.dsh-invest-eastmoney-retry {
  padding: 3px 10px;
  border: 1px solid var(--eastmoney-border);
  border-radius: 6px;
  background: transparent;
  color: var(--eastmoney-text);
  font: inherit;
  cursor: pointer;
}

@media (hover: hover) {
  .dsh-invest-eastmoney-retry:hover {
    background: var(--eastmoney-hover);
  }
}

/*
 * 详情在 390px 的手机上放不下 8 列：不压字号，改成整表横向滚动（列宽按可读值保底）。
 * 用详情的容器宽度判断，而不是视口 —— 详情在桌面侧栏里也可能很窄。
 */
@container (max-width: 420px) {
  .dsh-invest-eastmoney-calendar-table {
    overflow-x: auto;
  }

  .dsh-invest-eastmoney-calendar-table-head,
  .dsh-invest-eastmoney-calendar-table-row {
    grid-template-columns: 5.2em 2.8em minmax(9em, 1fr) 3.4em 4em 3.4em 3.4em 3.4em;
    min-width: 34em;
  }
}

@container (max-width: 420px) {
  .dsh-invest-eastmoney-ma-table {
    overflow-x: auto;
  }

  .dsh-invest-eastmoney-ma-table-head,
  .dsh-invest-eastmoney-ma-table-row {
    grid-template-columns: 6.4em minmax(9em, 1fr) 5.4em minmax(8em, 1fr) 5.2em 5em;
    min-width: 34.5em;
  }
}

@container (max-width: 300px) {
  .dsh-invest-eastmoney-hide-narrow {
    display: none;
  }

  /* 窄卡先收起日期列：披露日期在详情里仍在，标题里的「哪天」不是扫读的第一列。 */
  .dsh-invest-eastmoney-ma-list {
    grid-template-columns: minmax(0, 1fr) auto auto;
  }

  .dsh-invest-eastmoney-ma-date {
    display: none;
  }
}

/*
 * 数据中心(静态入口):四行入口按钮。整卡点击归外框,行自己是原生按钮并标
 * [data-card-interactive];窄卡收起说明行,只留入口名与箭头。
 */
.dsh-invest-eastmoney-dc {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsh-invest-eastmoney-dc-caption {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-eastmoney-dc-caption-title {
  font-weight: 600;
}

.dsh-invest-eastmoney-dc-caption-hint {
  color: var(--eastmoney-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-eastmoney-dc-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  min-width: 0;
}

/* 窄卡先把说明收起来:两列入口本身仍然对齐,title 上还能悬停看到全文。 */
@container (max-width: 360px) {
  /* 视觉上收起,读屏仍能读到这一行说明(不是 display:none)。 */
  .dsh-invest-eastmoney-dc-hint {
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
}

/* 再窄一点就把图标与箭头收小,让入口名不被截断。 */
@container (max-width: 340px) {
  .dsh-invest-eastmoney-dc-row {
    grid-template-columns: 20px minmax(0, 1fr);
    gap: 5px;
    padding: 6px;
  }

  .dsh-invest-eastmoney-dc-icon {
    width: 20px;
    height: 20px;
    border-radius: 6px;
  }

  .dsh-invest-eastmoney-dc-arrow {
    display: none;
  }
}

.dsh-invest-eastmoney-dc-row {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 7px 7px;
  border: 1px solid color-mix(in srgb, var(--eastmoney-border) 90%, transparent);
  border-radius: 9px;
  background: color-mix(in srgb, var(--eastmoney-text) 3%, transparent);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease;
}

.dsh-invest-eastmoney-dc-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  color: var(--eastmoney-accent, #2563eb);
  background: color-mix(in srgb, var(--eastmoney-accent, #2563eb) 10%, transparent);
}

@media (hover: hover) {
  .dsh-invest-eastmoney-dc-row:hover {
    background: var(--eastmoney-hover);
  }
}

.dsh-invest-eastmoney-dc-row:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #2563eb);
  outline-offset: -2px;
}

.dsh-invest-eastmoney-dc-main {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-eastmoney-dc-name {
  font-weight: 600;
}

.dsh-invest-eastmoney-dc-hint {
  color: var(--eastmoney-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-eastmoney-dc-arrow {
  color: var(--eastmoney-muted);
}

.dsh-invest-eastmoney-dc-note {
  margin: 0;
  padding-top: 5px;
  border-top: 1px solid color-mix(in srgb, var(--eastmoney-border) 55%, transparent);
  color: var(--eastmoney-muted);
  font-size: 10.5px;
  line-height: 1.4;
}

`;

/**
 * 把样式表插进文档一次。多次调用(重挂/HMR)不会重复插入。
 */
export function ensureStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID) !== null) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = EASTMONEY_CSS;
  document.head.append(style);
}
