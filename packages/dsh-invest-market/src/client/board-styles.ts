/** 行情板按工作区可用宽度排版。详情、排序及筛选不因侧栏伸缩重挂载。 */
import { DEPTH_CSS } from './depth-styles.ts';
import { LENS_CSS } from './lens-styles.ts';
import { INSIGHT_CSS } from './insight-styles.ts';
import { CARD_CSS } from './card-styles.ts';

export const BOARD_CSS = `
${CARD_CSS}
${LENS_CSS}
${DEPTH_CSS}
${INSIGHT_CSS}
.dsh-invest-market-board-info,
.dsh-invest-market-sample,
.dsh-invest-market-filter {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  color: var(--market-text-soft);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-board-info {
  grid-column: 1 / -1;
  justify-content: space-between;
}

.dsh-invest-market-board-info .dsh-invest-market-segment {
  border: 1px solid var(--market-border);
}

.dsh-invest-market-quote-board[data-layout='grid'] {
  display: grid;
  gap: 14px;
  grid-template-columns: minmax(0, 1fr);
}

.dsh-invest-market-quote-board .dsh-invest-market-quote-region-title {
  font-size: 12px;
  color: var(--market-text-soft);
}

.dsh-invest-market-quote-board .dsh-invest-market-quote-name {
  font-size: 12px;
  color: var(--market-text-soft);
  white-space: normal;
  overflow-wrap: anywhere;
}

.dsh-invest-market-quote-board .dsh-invest-market-quote-meta {
  flex-wrap: wrap;
  row-gap: 1px;
}

.dsh-invest-market-quote-item .dsh-invest-market-quote-change,
.dsh-invest-market-quote-item .dsh-invest-market-quote-pct {
  font-size: 11px;
}

.dsh-invest-market-quote-board[data-layout='grid'] .dsh-invest-market-quote-item {
  background: var(--market-card);
  padding: 8px;
  gap: 3px;
}

.dsh-invest-market-quote-board[data-layout='grid'] .dsh-invest-market-quote-price {
  font-size: 15px;
}

/* 明细换行不应把同一排的价格推离基线。 */
.dsh-invest-market-quote-board[data-layout='grid'][data-expanded='false'] .dsh-invest-market-quote-price {
  margin-top: auto;
}

.dsh-invest-market-day {
  display: grid;
  align-content: start;
  grid-column: 1 / -1;
  gap: 4px;
  padding: 8px 2px 0;
  color: var(--market-text-soft);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  overflow-wrap: anywhere;
}

.dsh-invest-market-day-facts,
.dsh-invest-market-panel .dsh-invest-market-etf-range-ends {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 6px;
  justify-content: space-between;
  font-size: 11px;
  color: var(--market-text-soft);
}

.dsh-invest-market-panel .dsh-invest-market-etf-range { gap: 6px; }
.dsh-invest-market-index .dsh-invest-market-etf-range { margin: 4px 2px 0; }
.dsh-invest-market-etf-row .dsh-invest-market-etf-range {
  grid-column: 2 / -1;
  margin-inline: 3px;
}
.dsh-invest-market-panel .dsh-invest-market-etf-range-ends span:last-child { margin-left: auto; }

.dsh-invest-market-filter > span:empty { display: none; }

.dsh-invest-market-filter input {
  font: inherit;
  font-size: 13px;
  color: var(--market-text);
  border: 1px solid var(--market-border);
  border-radius: 8px;
  background: var(--market-card);
  padding: 7px 10px;
  flex: 1 1 190px;
  max-width: 420px;
  min-width: 0;
}

.dsh-invest-market-filter input:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

.dsh-invest-market-rankings {
  display: grid;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr);
}

.dsh-invest-market-rankings > .dsh-invest-market-segments {
  justify-self: start;
  grid-column: 1 / -1;
}

.dsh-invest-market-rankings > [data-current='false'] { display: none; }
.dsh-invest-market-rankings .dsh-invest-market-card { flex: 1; }

@container (min-width: 590px) {
  .dsh-invest-market-rankings[data-count='2'],
  .dsh-invest-market-rankings[data-count='4'] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dsh-invest-market-rankings:not([data-count='3']) > .dsh-invest-market-segments { display: none; }
  .dsh-invest-market-rankings:not([data-count='3']) > .dsh-invest-market-module { display: flex; }
}

@container (min-width: 880px) {
  .dsh-invest-market-rankings[data-count='3'] { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .dsh-invest-market-rankings[data-count='3'] > .dsh-invest-market-segments { display: none; }
  .dsh-invest-market-rankings[data-count='3'] > .dsh-invest-market-module { display: flex; }
}

@container (min-width: 1160px) {
  .dsh-invest-market-rankings[data-count='4'],
  .dsh-invest-market-section[data-section='crypto-derivatives'] .dsh-invest-market-lists {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .dsh-invest-market-module[data-module-slot='global.movers'] {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* 两格或三格的组铺满一行，八格按 2 / 4 / 8 列展开。 */
.dsh-invest-market-quote-board[data-layout='grid'] .dsh-invest-market-quote-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 130px), 1fr));
  gap: 8px;
}

@container (min-width: 431px) and (max-width: 800px) {
  .dsh-invest-market-root .dsh-invest-market-hero-inner {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .dsh-invest-market-root .dsh-invest-market-hero-spacer { display: none; }
}

@container (min-width: 600px) {
  .dsh-invest-market-quote-board[data-layout='grid'] .dsh-invest-market-quote-grid:has(> :nth-child(8)) {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@container (min-width: 1160px) {
  .dsh-invest-market-quote-board[data-layout='grid'] .dsh-invest-market-quote-grid:has(> :nth-child(8)) {
    grid-template-columns: repeat(8, minmax(0, 1fr));
  }
}

/* 期货四组按 8:4 配对，每格留出日内区间与价格的宽度。 */
@container (min-width: 930px) {
  .dsh-invest-market-quote-board[data-layout='grid']:has(> [data-group='bonds']) {
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  }
  .dsh-invest-market-quote-board[data-layout='grid']:has(> [data-group='bonds']) .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .dsh-invest-market-quote-board[data-layout='grid'] [data-group='bonds'] .dsh-invest-market-quote-grid,
  .dsh-invest-market-quote-board[data-layout='grid'] [data-group='overseas'] .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* 港美股三大指数的名称、点位与涨幅可在同一行读完。 */
@container (min-width: 1060px) {
  .dsh-invest-market-overseas [data-group='indices'] .dsh-invest-market-quote-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    text-align: start;
    column-gap: 10px;
  }
  .dsh-invest-market-overseas [data-group='indices'] .dsh-invest-market-quote-meta { justify-content: end; }
}

/* 贵金属 2 + 4 + 2，现货、期货和 ETF 同屏。 */
@container (min-width: 1160px) {
  .dsh-invest-market-quote-board[data-layout='grid']:has(> [data-group='spot']) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr);
  }
}

@container (max-width: 589px) {
  .dsh-invest-market-quote-board[data-layout='grid'] .dsh-invest-market-quote-grid:has(> :nth-child(4)) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dsh-invest-market-panel .dsh-invest-market-segments {
    align-self: stretch;
    justify-self: stretch;
  }
  .dsh-invest-market-panel .dsh-invest-market-segment { flex: 1 1 auto; }
  .dsh-invest-market-board-info .dsh-invest-market-segment { flex: none; }
  .dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-item { padding-inline: 2px; }
}

/* 认购与认沽共用一条行权价轴。长名称与附加指标在原列内展开。 */
.dsh-invest-market-chain {
  color: var(--market-text);
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-variant-numeric: tabular-nums;
  text-align: center;
  font-size: 13px;
  overflow-wrap: anywhere;
}

.dsh-invest-market-chain caption {
  text-align: start;
  font-size: 12px;
  padding-block: 6px 12px;
  color: var(--market-text-soft);
}

.dsh-invest-market-chain th {
  font-weight: 500;
  background: var(--market-card);
  padding-block: 8px;
}

.dsh-invest-market-chain th:nth-child(2) { width: 22%; }
.dsh-invest-market-chain tr { border-bottom: 1px solid var(--market-border); }
.dsh-invest-market-chain td { padding: 0; vertical-align: top; }
.dsh-invest-market-chain tbody th { vertical-align: top; padding-top: 9px; }
.dsh-invest-market-chain summary:focus-visible { outline: 2px solid var(--market-accent); outline-offset: -2px; }
.dsh-invest-market-chain summary { padding: 9px 2px; cursor: pointer; }
.dsh-invest-market-chain summary span:last-child { display: block; font-size: 12px; }
.dsh-invest-market-chain details > span {
  display: block;
  padding: 2px 4px;
  font-size: 12px;
  color: var(--market-text-soft);
}
.dsh-invest-market-chain details[open] { padding-bottom: 8px; background: var(--market-card); }

.dsh-invest-market-levels {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--market-text-soft);
}
.dsh-invest-market-levels strong { color: var(--market-text); font-weight: 500; }

@container (min-width: 600px) {
  .dsh-invest-market-chain summary span:last-child { display: inline-block; min-width: 84px; }
  .dsh-invest-market-chain details > span { display: inline-block; padding-inline: 8px; }
}

@container (max-width: 589px) {
  .dsh-invest-market-quote-board[data-expanded='true'] [data-group='indices'] .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dsh-invest-market-quote-board[data-expanded='false'] [data-group='indices'] .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .dsh-invest-market-quote-board[data-expanded='true'] [data-group='indices'] .dsh-invest-market-quote-item:last-child,
  .dsh-invest-market-quote-board[data-layout='grid'] .dsh-invest-market-quote-grid:has(> :nth-child(4)) > :last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }
}

@media (pointer: coarse) {
  .dsh-invest-market-filter input,
  .dsh-invest-market-research input,
  .dsh-invest-market-research-search input { font-size: 16px; }
  .dsh-invest-market-panel .dsh-invest-market-segment { min-height: 40px; }
}

@media (hover: hover) {
  .dsh-invest-market-quote-board[data-layout='grid'] .dsh-invest-market-quote-item.is-clickable:hover {
    background: var(--market-card-hover);
  }
  .dsh-invest-market-panel .dsh-invest-market-segment[aria-pressed='false']:hover,
  .dsh-invest-market-research button.dsh-invest-market-research-line:hover {
    background: var(--market-hover);
  }
}

.dsh-invest-market-research-tools,
.dsh-invest-market-contract-months {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  grid-column: 1 / -1;
}
.dsh-invest-market-research-tools input { max-width: 360px; }
.dsh-invest-market-research-tools small { font-variant-numeric: tabular-nums; }
.dsh-invest-market-panel .dsh-invest-market-research[data-layout] {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--market-cell, 270px)), 1fr));
  gap: 8px;
  align-items: start;
}
.dsh-invest-market-research[data-layout='calendar'] { --market-cell: 102px; }
.dsh-invest-market-research[data-layout='compact'] { --market-cell: 154px; }
.dsh-invest-market-research[data-layout='small'] { --market-cell: 218px; }
.dsh-invest-market-research[data-layout='news'] { --market-cell: 335px; }
.dsh-invest-market-research[data-layout='article'] { --market-cell: 100%; max-width: 72ch; margin-inline: auto; }
.dsh-invest-market-research > .dsh-invest-market-research-hint,
.dsh-invest-market-research > .dsh-invest-market-research-search,
.dsh-invest-market-research > .dsh-invest-market-text-button,
.dsh-invest-market-research > .dsh-invest-market-levels,
.dsh-invest-market-research > .dsh-invest-market-research-stats { grid-column: 1 / -1; }
.dsh-invest-market-research > .dsh-invest-market-reading-item,
.dsh-invest-market-research > .dsh-invest-market-research-line,
.dsh-invest-market-research > .dsh-invest-market-research-story {
  min-width: 0;
  border: 1px solid var(--market-border);
  border-radius: 10px;
  padding: 9px 11px;
  background: var(--market-card);
}
.dsh-invest-market-research .dsh-invest-market-reading {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 10px;
  padding: 0;
  overflow-wrap: anywhere;
}
.dsh-invest-market-reading div:only-child,
.dsh-invest-market-extra .dsh-invest-market-reading div:last-child:nth-child(odd) { grid-column: 1 / -1; }
.dsh-invest-market-research .dsh-invest-market-reading dd { font-weight: 500; }
.dsh-invest-market-reading-item .dsh-invest-market-research-line { padding-block: 0 8px; }
.dsh-invest-market-drill:only-child .dsh-invest-market-research-line { padding-bottom: 0; }
.dsh-invest-market-drill { min-height: 28px; }
.dsh-invest-market-extra summary {
  margin-top: 6px;
  line-height: 28px;
  color: var(--market-accent);
  cursor: pointer;
  font-size: 12px;
}
.dsh-invest-market-extra summary:focus-visible { outline: 2px solid var(--market-accent); }
.dsh-invest-market-research[data-research='profile'] .dsh-invest-market-extra .dsh-invest-market-reading {
  grid-template-columns: minmax(0, 1fr);
}
.dsh-invest-market-research[data-research='profile'] .dsh-invest-market-extra .dsh-invest-market-reading > div {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
}
.dsh-invest-market-research[data-research='profile'] .dsh-invest-market-extra dd { text-align: end; }
.dsh-invest-market-research[data-layout='calendar'] .dsh-invest-market-research-line {
  justify-content: center;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-page > .dsh-invest-market-segments ~ .dsh-invest-market-segments .dsh-invest-market-segment {
  font-size: 12px;
  padding-inline: 10px;
}
@container (min-width: 660px) {
  .dsh-invest-market-chain details[open] {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
  }
  .dsh-invest-market-chain details[open]::details-content { display: contents; }
  .dsh-invest-market-chain details summary,
  .dsh-invest-market-chain .dsh-invest-market-contract-name { grid-column: 1 / -1; }
}
@media (pointer: coarse) {
  .dsh-invest-market-extra summary { line-height: 40px; }
  .dsh-invest-market-drill,
  .dsh-invest-market-research-tools input { min-height: 40px; }
}

.dsh-invest-market-period { margin-block: 6px; font-size: 13px; }
.dsh-invest-market-period-tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.dsh-invest-market-period-tools > button { min-height: 34px; margin-left: 0; font-size: 13px; }
.dsh-invest-market-period-tools .dsh-invest-market-segments { margin: 0; }
.dsh-invest-market-period small { display: block; font-size: 12px; color: var(--market-text-soft); }
.dsh-invest-market-period-grid {
  display: grid; gap: 0 24px; margin-top: 6px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
}
.dsh-invest-market-period-row {
  display: grid; grid-template-columns: minmax(0, 1fr) 32% minmax(68px, auto); align-items: center;
  gap: 8px; padding-block: 9px; border-top: 1px solid var(--market-divider); font-variant-numeric: tabular-nums;
}
.dsh-invest-market-member-report { padding-block: 10px; border-top: 1px solid var(--market-divider); min-width: 0; }
.dsh-invest-market-member-report .dsh-invest-market-reading { margin-bottom: 0; }
.dsh-invest-market-period-row > span { overflow-wrap: anywhere; }
.dsh-invest-market-period-row > small { grid-column: 2 / -1; text-align: end; }
.dsh-invest-market-period-row b { text-align: end; }
.dsh-invest-market-period-row .dsh-invest-market-chart { height: 36px; width: 100%; }
`;
