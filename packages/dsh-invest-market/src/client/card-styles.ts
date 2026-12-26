import { MASONRY_ROW_HEIGHT } from 'dsh-invest-ui-primitives';

/** 行情卡片。网格决定跨列，模块内的容器查询只看卡片实际可用宽度。 */
export const CARD_CSS = `
.dsh-invest-market-module-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  column-gap: 12px;
}

.dsh-invest-market-module-grid[data-measured='true'] {
  grid-auto-rows: ${MASONRY_ROW_HEIGHT}px;
}

.dsh-invest-market-module-grid > .dsh-invest-market-module {
  min-width: 0;
  padding-bottom: 10px;
}

.dsh-invest-market-module:empty { display: none; }

@container (min-width: 660px) {
  .dsh-invest-market-module-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-flow: dense;
  }
  .dsh-invest-market-module-grid > [data-wide='true'] { grid-column: span 2; }
}

@container (min-width: 980px) {
  .dsh-invest-market-module-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@container (min-width: 1300px) {
  .dsh-invest-market-module-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}

@container (min-width: 1620px) {
  .dsh-invest-market-module-grid > [data-module-slot='a-share.hotspots'] {
    grid-column: span 2;
  }
  .dsh-invest-market-module-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .dsh-invest-market-module-grid > [data-module-slot='a-share.movers'] { grid-column: span 3; }
}

@container (min-width: 1940px) {
  .dsh-invest-market-module-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .dsh-invest-market-module-grid > [data-module-slot='a-share.sector-heat'] { grid-column: span 3; }
  .dsh-invest-market-module-grid > [data-module-slot='a-share.movers'] { grid-column: span 4; }
}

.dsh-invest-market-module-grid .dsh-invest-market-section {
  container-type: inline-size;
  border: 1px solid var(--market-border);
  border-radius: 10px;
  background: var(--market-card);
  padding: 0 10px 10px;
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--market-text) 6%, transparent);
}

.dsh-invest-market-module-grid .dsh-invest-market-section-head {
  padding-block: 7px;
  border-bottom: 1px solid var(--market-border);
  min-height: 20px;
}

.dsh-invest-market-module-grid .dsh-invest-market-section-title { font-size: 13px; }
.dsh-invest-market-module-grid .dsh-invest-market-section-rule { background: transparent; }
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
  .dsh-invest-market-module-grid .dsh-invest-market-pulse,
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

/* 大屏分组看预测市场，搜索后的单条分类也维持正常卡宽。 */
.dsh-invest-market-panel .dsh-invest-market-categories {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 310px), 1fr));
}
@container (min-width: 1300px) {
  .dsh-invest-market-page:has(> [data-module-slot^='prediction.']) {
    flex-flow: row wrap;
    align-items: flex-start;
  }
  .dsh-invest-market-module[data-module-slot^='prediction.'] {
    flex: 1 1 400px;
    container-type: inline-size;
  }
  .dsh-invest-market-page:has(> [data-module-slot^='prediction.']) > .dsh-invest-market-layout-footer {
    flex-basis: 100%;
  }
}

.dsh-invest-market-news-grid > .dsh-invest-market-card { container-type: inline-size; }
@container (min-width: 650px) {
  .dsh-invest-market-news-grid .dsh-invest-market-news {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
    gap: 8px 16px;
  }
  .dsh-invest-market-news-grid .dsh-invest-market-news-item:first-child {
    padding-top: 6px;
    border-top-color: var(--market-border);
  }
  .dsh-invest-market-news-grid .dsh-invest-market-news-item::after { display: none; }
}

/* 双榜与估值并排。关掉估值或未配置时，榜单仍能用满两列。 */
@container (min-width: 1000px) {
  .dsh-invest-market-overseas {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
  }
  .dsh-invest-market-overseas > * { grid-column: 1 / -1; }
  .dsh-invest-market-overseas:has(> [data-module-slot$='.valuation']:not(:empty)) > [data-module-slot$='.movers'] {
    grid-column: span 2;
  }
  .dsh-invest-market-overseas:has(> [data-module-slot$='.movers']) > [data-module-slot$='.valuation'] {
    grid-column: span 1;
  }
  .dsh-invest-market-overseas .dsh-invest-market-valuations {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  }
}

/* 单列榜单超过两张卡宽时拆列；窄卡仍保留原来的逐行排名。 */
.dsh-invest-market-lists > .dsh-invest-market-card,
.dsh-invest-market-rankings .dsh-invest-market-card { container-type: inline-size; }
@container (min-width: 570px) {
  .dsh-invest-market-lists .dsh-invest-market-rows,
  .dsh-invest-market-rankings .dsh-invest-market-rows {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
    column-gap: 20px;
  }
  .dsh-invest-market-lists .dsh-invest-market-row,
  .dsh-invest-market-rankings .dsh-invest-market-row { border-top-color: var(--market-border); }
}

/* 独立龙虎榜、基金档案与研究目录。保留自然的 DOM/键盘顺序。 */
@container (min-width: 660px) {
  .dsh-invest-market-page > .dsh-invest-market-section[data-section='lhb'] .dsh-invest-market-rows,
  .dsh-invest-market-panel .dsh-invest-market-etf-profiles,
  .dsh-invest-market-panel .dsh-invest-market-research,
  .dsh-invest-market-section[data-section='wire'] .dsh-invest-market-news {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 10px;
  }
  .dsh-invest-market-panel .dsh-invest-market-etf-profiles {
    border: 0;
    border-radius: 0;
    background: transparent;
    overflow: visible;
  }
  .dsh-invest-market-page > .dsh-invest-market-section[data-section='lhb'] .dsh-invest-market-limit-up-row,
  .dsh-invest-market-panel .dsh-invest-market-etf-profiles .dsh-invest-market-profile,
  .dsh-invest-market-panel .dsh-invest-market-research > .dsh-invest-market-research-line,
  .dsh-invest-market-panel .dsh-invest-market-research > .dsh-invest-market-reading-item,
  .dsh-invest-market-panel .dsh-invest-market-research > .dsh-invest-market-research-story,
  .dsh-invest-market-section[data-section='wire'] .dsh-invest-market-news .dsh-invest-market-news-item {
    border: 1px solid var(--market-border);
    border-radius: 10px;
    background: var(--market-card);
    padding: 10px 12px;
    min-width: 0;
  }
  .dsh-invest-market-panel .dsh-invest-market-reading-item > :first-child { padding-top: 0; }
  .dsh-invest-market-panel .dsh-invest-market-reading-item > :last-child { padding-bottom: 0; }
  .dsh-invest-market-section[data-section='wire'] .dsh-invest-market-news-item::before,
  .dsh-invest-market-section[data-section='wire'] .dsh-invest-market-news-item::after { display: none; }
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
  .dsh-invest-market-page > .dsh-invest-market-section[data-section='lhb'] .dsh-invest-market-limit-up-row.is-clickable:hover {
    background: var(--market-card-hover);
  }
}
`;
