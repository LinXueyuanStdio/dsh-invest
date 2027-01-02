import { MASONRY_ROW_HEIGHT } from 'dsh-invest-ui-primitives';

// 只高亮有独立外框的卡片，组合榜单内部的分栏不再叠一层背景。
const FRAME = `:is(
  .dsh-invest-market-module-grid .dsh-invest-market-section,
  .dsh-invest-market-pulse-grid .dsh-invest-market-section,
  .dsh-invest-market-module-grid > .dsh-invest-market-module > .dsh-invest-market-card
)`;

/** 行情卡片。网格决定跨列，模块内的容器查询只看卡片实际可用宽度。 */
export const CARD_CSS = `
.dsh-invest-market-module-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  column-gap: 12px;
}

.dsh-invest-market-module-grid > .dsh-invest-market-module {
  min-width: 0;
  padding-bottom: 10px;
  container-type: inline-size;
}

.dsh-invest-market-module:empty,
.dsh-invest-market-module-grid:empty { display: none; }
.dsh-invest-market-module-grid > [data-full='true'] { grid-column: 1 / -1; }
.dsh-invest-market-module-grid > .dsh-invest-market-module > .dsh-invest-market-card {
  background: var(--market-card);
  border: 1px solid var(--market-border);
  border-radius: 10px;
  padding: 10px;
}

/* 单列保留自然行高。窄屏加载多层榜单时不需要等待逐层测量。 */
@container (min-width: 660px) {
  .dsh-invest-market-module-grid[data-measured='true'] {
    grid-auto-rows: ${MASONRY_ROW_HEIGHT}px;
  }
  .dsh-invest-market-module-grid[data-measured='true'] > .dsh-invest-market-module {
    grid-row-end: span var(--market-rows);
  }
  .dsh-invest-market-module-grid {
    grid-template-columns: repeat(min(2, var(--market-columns)), minmax(0, 1fr));
    grid-auto-flow: dense;
  }
  .dsh-invest-market-module-grid > [data-wide='true'] { grid-column: span 2; }
}

@container (min-width: 980px) {
  .dsh-invest-market-module-grid { grid-template-columns: repeat(min(3, var(--market-columns)), minmax(0, 1fr)); }
}

@container (min-width: 1300px) {
  .dsh-invest-market-module-grid { grid-template-columns: repeat(min(4, var(--market-columns)), minmax(0, 1fr)); }
}

@container (min-width: 1620px) {
  .dsh-invest-market-module-grid:has(> [data-module-slot='etf.rankings']) > [data-module-slot='etf.flow'] { grid-column: span 2; }
  .dsh-invest-market-module-grid:has(> [data-module-slot='etf.flow']:not(:empty)) > [data-module-slot='etf.rankings'] { grid-column: span 3; }
  .dsh-invest-market-module-grid > [data-module-slot='a-share.hotspots'] {
    grid-column: span 2;
  }
  .dsh-invest-market-module-grid { grid-template-columns: repeat(min(5, var(--market-columns)), minmax(0, 1fr)); }
  .dsh-invest-market-module-grid > [data-module-slot='a-share.movers'] { grid-column: span 3; }
}

@container (min-width: 1940px) {
  .dsh-invest-market-module-grid { grid-template-columns: repeat(min(6, var(--market-columns)), minmax(0, 1fr)); }
  .dsh-invest-market-module-grid > [data-module-slot='a-share.sector-heat'] { grid-column: span 3; }
  .dsh-invest-market-module-grid > [data-module-slot='a-share.movers'] { grid-column: span 4; }
}

.dsh-invest-market-module-grid .dsh-invest-market-section {
  container-type: inline-size;
  border: 1px solid var(--market-border);
  border-radius: 10px;
  background: var(--market-card);
  padding: 0 10px 10px;
}

${FRAME} {
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--market-text) 6%, transparent);
}
@media (prefers-reduced-motion: no-preference) {
  ${FRAME} { transition: border-color 160ms ease, background-color 160ms ease; }
  .dsh-invest-market-module-handle { transition: opacity 120ms ease, background-color 120ms ease; }
}
@media (hover: hover) {
  ${FRAME}:hover {
    border-color: color-mix(in srgb, var(--market-accent) 30%, var(--market-border));
    background-color: var(--market-card-hover);
  }
}
${FRAME}:focus-within {
  border-color: color-mix(in srgb, var(--market-accent) 38%, var(--market-border));
}

.dsh-invest-market-source-setup {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 12px 2px;
  color: var(--market-text-soft);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.dsh-invest-market-source-setup[data-compact] {
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  padding-block: 6px;
}
.dsh-invest-market-source-setup > strong {
  display: flex;
  gap: 6px;
  align-items: center;
  color: var(--market-text);
  font-weight: 500;
}
.dsh-invest-market-source-setup > strong svg { color: var(--market-accent); }
.dsh-invest-market-source-setup > div { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
@media (pointer: coarse) {
  .dsh-invest-market-source-setup button { min-height: 40px; }
}

.dsh-invest-market-signal-source {
  min-width: 0;
  max-width: 55%;
  color: var(--market-text-soft);
  font-size: 11px;
  text-align: end;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-invest-market-signal-source:is(button) {
  padding: 3px 0;
  border: none;
  background: transparent;
  font-family: inherit;
  cursor: pointer;
  touch-action: manipulation;
}
.dsh-invest-market-signal-source:is(button):hover,
.dsh-invest-market-signal-source:is(button):focus-visible,
.dsh-invest-market-signal-source:is(button)[aria-expanded="true"] {
  color: var(--market-text);
  text-decoration: underline;
  text-underline-offset: 3px;
}
@media (pointer: coarse) {
  .dsh-invest-market-signal-source:is(button) { min-height: 40px; min-width: 40px; margin-block: -8px; }
  .dsh-invest-market-section, .dsh-invest-market-card { -webkit-touch-callout: none; }
}
.dsh-invest-market-heading {
  position: relative;
  display: flex;
  align-items: center;
  min-width: min(38%, 108px);
}
.dsh-invest-market-card-meta {
  display: flex;
  flex: 1 1 0;
  justify-content: flex-end;
  align-items: center;
  min-width: min(28%, 90px);
  min-height: 24px;
  gap: 8px;
}
.dsh-invest-market-card-meta:has(> :not(.dsh-invest-market-signal-source)) {
  flex-basis: auto;
}
.dsh-invest-market-card-more {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 22px;
  margin: 0;
  padding: 2px 4px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--market-text-soft);
  font-family: inherit;
  font-size: 11px;
  font-weight: 400;
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
}
.dsh-invest-market-card-more:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}
@media (hover: hover) {
  .dsh-invest-market-card-more:hover { color: var(--market-text); background: var(--market-hover); }
}
@media (pointer: coarse) {
  .dsh-invest-market-card-more { min-width: 40px; min-height: 40px; margin-block: -8px; }
}
.dsh-invest-market-card-meta > :is(button, small) { white-space: nowrap; }
.dsh-invest-market-card-meta > :is(button, small):not(.dsh-invest-market-signal-source) { flex: none; }
.dsh-invest-market-card-meta > .dsh-invest-market-signal-source {
  max-width: 100%;
  min-width: 0;
}
.dsh-invest-market-heading .dsh-invest-market-chip:not(button) {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-invest-market-heading > .dsh-invest-market-chips > .is-action {
  position: relative;
  z-index: 1;
  flex: none;
  pointer-events: var(--market-retry-events, none);
}
.dsh-invest-market-heading > .dsh-invest-market-chips ~ * {
  opacity: calc(1 - var(--market-status-opacity, 0));
}
.dsh-invest-market-heading:has(> .dsh-invest-market-chips :focus-visible) {
  --market-status-opacity: 1;
  --market-retry-events: auto;
}
@media (hover: hover) {
  .dsh-invest-market-section:hover > .dsh-invest-market-section-head > .dsh-invest-market-heading,
  .dsh-invest-market-card:hover > .dsh-invest-market-card-head > .dsh-invest-market-heading,
  .dsh-invest-market-etf-lane:hover > .dsh-invest-market-etf-lane-head > .dsh-invest-market-heading {
    --market-status-opacity: 1;
    --market-retry-events: auto;
  }
}
.dsh-invest-market-root .dsh-invest-page-actions:has(.dsh-invest-market-detail-sources) {
  min-width: 0;
  max-width: 60%;
}
.dsh-invest-market-detail-sources {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
  gap: 5px;
}
.dsh-invest-market-detail-sources:empty { display: none; }
.dsh-invest-market-detail-sources > .dsh-invest-market-signal-source { max-width: 100%; }
.dsh-invest-market-detail-page .dsh-invest-market-detail-sources {
  max-width: 42%;
  margin-inline-start: auto;
}
.dsh-invest-market-detail-sources .dsh-invest-market-chip { flex: none; }
.dsh-invest-market-detail-page .dsh-invest-market-detail-sources .dsh-invest-market-signal-source { min-width: 0; }
.dsh-invest-market-detail-page .dsh-invest-instrument-header:has(.dsh-invest-market-detail-sources) .dsh-invest-instrument-identity {
  max-width: 100%;
}
.dsh-invest-market-detail-sources .is-action > svg { display: none; }
@container dsh-invest-instrument (max-width: 480px) {
  .dsh-invest-market-detail-sources .is-action > svg { display: block; }
  .dsh-invest-market-detail-sources .is-action > span { display: none; }
  .dsh-invest-market-detail-sources .is-action { padding: 5px; }
}
.dsh-invest-market-module-grid .dsh-invest-market-section-head {
  padding-block: 7px;
  border-bottom: 1px solid var(--market-border);
  min-height: 20px;
}

.dsh-invest-market-module-grid .dsh-invest-market-section-title { font-size: 13px; }
.dsh-invest-market-module-grid .dsh-invest-market-section-rule { display: none; }
.dsh-invest-market-module-handle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin: 0 -4px 0 -2px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--market-muted);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.dsh-invest-market-etf-lane-head > .dsh-invest-market-module-handle { margin-inline-end: 0; }
.dsh-invest-market-module-handle:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}
@media (hover: hover) {
  .dsh-invest-market-module:not(:hover):not(:focus-within) .dsh-invest-market-module-handle { opacity: .45; }
  .dsh-invest-market-module-handle:hover {
    color: var(--market-text-soft);
    background: var(--market-card-hover);
  }
}
@media (pointer: coarse) {
  .dsh-invest-market-module-handle { width: 40px; height: 40px; }
}
.dsh-invest-market-module[data-dragging] { opacity: .55; }
.dsh-invest-market-module[data-dragging] .dsh-invest-market-module-handle { cursor: grabbing; }
.dsh-invest-market-module[data-drop] { position: relative; }
.dsh-invest-market-module[data-drop]::after {
  content: '';
  position: absolute;
  pointer-events: none;
  background: var(--market-accent);
  border-radius: 2px;
}
.dsh-invest-market-module[data-drop='top']::after { inset: 0 0 auto; height: 3px; }
.dsh-invest-market-module[data-drop='bottom']::after { inset: auto 0 6px; height: 3px; }
.dsh-invest-market-module[data-drop='left']::after { inset: 0 auto 10px 0; width: 3px; }
.dsh-invest-market-module[data-drop='right']::after { inset: 0 0 10px auto; width: 3px; }

.dsh-invest-market-module-grid .dsh-invest-market-card {
  background: transparent;
  padding: 0;
  border-radius: 0;
}

.dsh-invest-market-module-grid .dsh-invest-market-valuations {
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
@container (max-width: 560px) {
  .dsh-invest-market-module-grid .dsh-invest-market-card + .dsh-invest-market-card {
    padding-top: 8px;
    border-top: 1px solid var(--market-border);
  }
  .dsh-invest-market-module-grid .dsh-invest-market-hotspots { grid-template-columns: minmax(0, 1fr); }
}

@container (min-width: 561px) {
  .dsh-invest-market-module-grid .dsh-invest-market-hotspots,
  .dsh-invest-market-module-grid .dsh-invest-market-movers { gap: 18px; }
}

.dsh-invest-market-module-grid .dsh-invest-market-sentiment-figure span,
.dsh-invest-market-module-grid .dsh-invest-market-limit-review-figure span,
.dsh-invest-market-module-grid .dsh-invest-market-size-name { white-space: normal; overflow-wrap: anywhere; }
.dsh-invest-market-module-grid .dsh-invest-market-limit-review-figure strong {
  font-size: clamp(14px, 5.5cqi, 18px);
}
@container (max-width: 370px) {
  .dsh-invest-market-module-grid .dsh-invest-market-size-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.dsh-invest-market-lockup-pages {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--market-text-soft);
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-lockup-pages button:disabled { opacity: .55; cursor: default; }

@media (pointer: coarse) {
  .dsh-invest-market-lockup-pages button,
  .dsh-invest-market-lockup-range { min-height: 40px; }
}

@container (min-width: 580px) {
  .dsh-invest-market-module-grid .dsh-invest-market-indices { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}

@container (min-width: 294px) and (max-width: 579px) {
  .dsh-invest-market-module-grid .dsh-invest-market-indices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@container (max-width: 370px) {
  .dsh-invest-market-module-grid .dsh-invest-market-index { padding-inline: 4px; }
  .dsh-invest-market-module-grid .dsh-invest-market-index-head { flex-wrap: wrap; }
}

/* 常规 PE、PB、股息率三列，交易所总股本和计算股本口径两列对照。 */
.dsh-invest-market-module-grid .dsh-invest-market-valuations .dsh-invest-market-card { gap: 4px; }
.dsh-invest-market-module-grid .dsh-invest-market-valuation {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: start;
  gap: 3px 10px;
}
.dsh-invest-market-module-grid .dsh-invest-market-valuation[data-official='true'] {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.dsh-invest-market-module-grid .dsh-invest-market-valuation-row {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  overflow-wrap: anywhere;
}
.dsh-invest-market-module-grid .dsh-invest-market-valuation dd {
  flex-direction: column;
  gap: 1px;
}
.dsh-invest-market-module-grid .dsh-invest-market-valuation-asof { grid-column: 1 / -1; text-align: end; }

/* 分类目录不启动行情订阅。 */
.dsh-invest-market-panel .dsh-invest-market-categories {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 310px), 1fr));
}

/* 报价板占整行，避免后置的榜单越过它回填。估值缺席时让可见小卡平分宽度。 */
.dsh-invest-market-overseas > .dsh-invest-market-module-grid {
  grid-auto-flow: row;
  reading-flow: grid-rows;
}
@container (min-width: 660px) {
  .dsh-invest-market-overseas > .dsh-invest-market-module-grid:not(:has(> :nth-child(3 of :not([data-full], :empty)))) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dsh-invest-market-overseas > .dsh-invest-market-module-grid:not(:has(> :nth-child(2 of :not([data-full], :empty)))) {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* 单列榜单超过两张卡宽时拆列；窄卡仍保留原来的逐行排名。 */
.dsh-invest-market-rankings .dsh-invest-market-card { container-type: inline-size; }
@container (min-width: 570px) {
  .dsh-invest-market-section:is([data-section$='-gainers'], [data-section$='-losers']) .dsh-invest-market-rows,
  .dsh-invest-market-rankings .dsh-invest-market-rows {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
    column-gap: 20px;
  }
  .dsh-invest-market-section:is([data-section$='-gainers'], [data-section$='-losers']) .dsh-invest-market-row,
  .dsh-invest-market-rankings .dsh-invest-market-row { border-top-color: var(--market-border); }
}

/* 独立龙虎榜与研究目录。保留自然的 DOM/键盘顺序。 */
@container (min-width: 660px) {
  .dsh-invest-market-module[data-scene='market:a-share-lhb'] .dsh-invest-market-section[data-section='lhb'] .dsh-invest-market-rows,
  .dsh-invest-market-panel .dsh-invest-market-research {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 10px;
  }
  .dsh-invest-market-module[data-scene='market:a-share-lhb'] .dsh-invest-market-section[data-section='lhb'] .dsh-invest-market-limit-up-row,
  .dsh-invest-market-panel .dsh-invest-market-research > .dsh-invest-market-research-line,
  .dsh-invest-market-panel .dsh-invest-market-research > .dsh-invest-market-reading-item,
  .dsh-invest-market-panel .dsh-invest-market-research > .dsh-invest-market-research-story {
    border: 1px solid var(--market-border);
    border-radius: 10px;
    background: var(--market-card);
    padding: 10px 12px;
    min-width: 0;
  }
  .dsh-invest-market-panel .dsh-invest-market-reading-item > :first-child { padding-top: 0; }
  .dsh-invest-market-panel .dsh-invest-market-reading-item > :last-child { padding-bottom: 0; }
  .dsh-invest-market-research > input,
  .dsh-invest-market-research > small,
  .dsh-invest-market-research > button.dsh-invest-market-text-button,
  .dsh-invest-market-research > .dsh-invest-market-research-search,
  .dsh-invest-market-research > .dsh-invest-market-research-stats,
  .dsh-invest-market-research > .dsh-invest-market-research-hint { grid-column: 1 / -1; }
  .dsh-invest-market-research > input,
  .dsh-invest-market-panel label.dsh-invest-market-research-search,
  .dsh-invest-market-panel form.dsh-invest-market-research-search { max-width: 420px; }
  .dsh-invest-market-research-stats {
    max-width: 620px;
    padding: 10px 12px;
    background: var(--market-card);
    border-radius: 10px;
  }
}

.dsh-invest-market-section[data-section='option-chain'] {
  width: min(100%, 960px);
  align-self: center;
}

@media (hover: hover) {
  .dsh-invest-market-panel .dsh-invest-market-research > button.dsh-invest-market-research-line:hover,
  .dsh-invest-market-module[data-scene='market:a-share-lhb'] .dsh-invest-market-section[data-section='lhb'] .dsh-invest-market-limit-up-row.is-clickable:hover {
    background: var(--market-card-hover);
  }
}
`;
