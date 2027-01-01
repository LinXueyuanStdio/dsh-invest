export const FUTURES_CSS = `
.dsh-invest-market-page.dsh-invest-market-futures { gap: 5px; }

.dsh-invest-market-page.dsh-invest-market-futures .dsh-invest-market-segments {
  flex-wrap: nowrap;
  margin-block: 0;
  padding: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.dsh-invest-market-futures .dsh-invest-market-segments > button {
  flex-shrink: 0;
  outline-offset: -2px;
}

.dsh-invest-market-futures .dsh-invest-market-section-head .dsh-invest-market-segments {
  flex: none;
  align-self: center;
}

.dsh-invest-market-futures .dsh-invest-market-module-grid .dsh-invest-market-section-head:has(.dsh-invest-market-segments) {
  padding-block: 2px;
}

.dsh-invest-market-futures .dsh-invest-market-segment,
.dsh-invest-market-futures .dsh-invest-market-text-button {
  min-height: 30px;
  padding-block: 3px;
}

.dsh-invest-market-futures .dsh-invest-market-quote-board[data-preview] { gap: 4px; }

@container (max-width: 460px) {
  .dsh-invest-market-futures [data-section='quotes'] .dsh-invest-market-section-head:has(.dsh-invest-market-segments) .dsh-invest-market-section-title {
    display: none;
  }
  .dsh-invest-market-futures [data-section='quotes'] .dsh-invest-market-section-head .dsh-invest-market-segments {
    order: -1;
  }
}

.dsh-invest-market-futures [data-preview] .dsh-invest-market-quote-region {
  gap: 0;
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-futures [data-preview] .dsh-invest-market-quote-region-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 34px;
  gap: 6px;
  color: var(--market-text);
  font-size: 14px;
  font-weight: 600;
}

.dsh-invest-market-futures [data-preview] .dsh-invest-market-text-button {
  flex-shrink: 0;
  min-width: 44px;
  padding-inline: 6px;
  border: none;
  color: var(--market-accent);
  background: transparent;
  font-size: 12px;
  font-weight: 400;
}

.dsh-invest-market-futures .dsh-invest-market-quote-board[data-preview][data-layout='grid'] .dsh-invest-market-quote-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.dsh-invest-market-futures [data-preview][data-layout='grid'] .dsh-invest-market-quote-item {
  padding: 10px 3px;
  gap: 5px;
  background: color-mix(in srgb, var(--market-text) 4%, transparent);
}

.dsh-invest-market-futures .dsh-invest-market-quote-board[data-preview][data-layout='grid'] .dsh-invest-market-quote-grid > .dsh-invest-market-quote-item:last-child {
  grid-column: auto;
}

.dsh-invest-market-futures [data-preview] .dsh-invest-market-quote-name { color: var(--market-text); }
.dsh-invest-market-futures [data-preview] .dsh-invest-market-quote-meta { column-gap: 4px; }
.dsh-invest-market-futures [data-preview] .dsh-invest-market-quote-pct { padding: 0 2px; }
.dsh-invest-market-futures [data-preview][data-layout='grid'] .dsh-invest-market-quote-price {
  font-size: 16px;
  font-weight: 600;
}

@container (max-width: 303px) {
  .dsh-invest-market-futures .dsh-invest-market-quote-board[data-preview][data-layout='grid'] .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 379px) {
  .dsh-invest-market-futures [data-preview] .dsh-invest-market-day-facts { flex-direction: column; }
}
@media (pointer: coarse) {
  .dsh-invest-market-futures .dsh-invest-market-segment,
  .dsh-invest-market-futures .dsh-invest-market-text-button,
  .dsh-invest-market-futures [data-preview] .dsh-invest-market-quote-region-title {
    min-height: 40px;
  }
}
.dsh-invest-market-futures-extra summary {
  font-size: 12px;
  cursor: pointer;
  color: var(--market-text-soft);
  line-height: 32px;
}
.dsh-invest-market-daily {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-daily h4 { font-weight: 600; margin: 6px 0 0; font-size: 14px; }
.dsh-invest-market-daily small, .dsh-invest-market-daily-meta {
  color: var(--market-text-soft);
  font-size: 12px;
}
.dsh-invest-market-daily-meta {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 11px;
}
.dsh-invest-market-daily [data-direction='up'] { color: var(--market-up); }
.dsh-invest-market-daily [data-direction='down'] { color: var(--market-down); }
.dsh-invest-market-daily-interest {
  padding-block: 4px 8px;
  border-block: 1px solid var(--market-border);
}
.dsh-invest-market-interest-bars {
  display: flex;
  align-items: flex-end;
  margin: 10px 0 4px;
  font-size: 12px;
}
.dsh-invest-market-interest-bars > div {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}
.dsh-invest-market-interest-bars i {
  width: min(50%, 36px);
  background: currentColor;
  border-radius: 3px 3px 0 0;
}
.dsh-invest-market-interest-bars small {
  width: 100%;
  text-align: center;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  border-top: 1px solid var(--market-border);
  padding-top: 3px;
}
.dsh-invest-market-active-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 146px), 1fr));
  gap: 6px;
}
.dsh-invest-market-active-options > div {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 5px;
  padding: 10px 8px;
  background: color-mix(in srgb, var(--market-text) 5%, transparent);
  border-radius: 6px;
  text-align: center;
}
.dsh-invest-market-active-options strong { font-size: 15px; font-weight: 600; }
.dsh-invest-market-daily table {
  table-layout: fixed;
  width: 100%;
  text-align: right;
  border-collapse: collapse;
}
.dsh-invest-market-daily th, .dsh-invest-market-daily td { padding: 0; overflow-wrap: anywhere; }
.dsh-invest-market-daily th:first-child { width: 36%; }
.dsh-invest-market-daily th:first-child, .dsh-invest-market-daily td:first-child { text-align: left; }
.dsh-invest-market-daily th { font-size: 12px; font-weight: 400; color: var(--market-text-soft); }
.dsh-invest-market-daily table button {
  min-height: 30px;
  width: 100%;
  text-align: right;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  cursor: pointer;
  color: inherit;
}
.dsh-invest-market-daily th:not([aria-sort='none']) button { color: var(--market-accent); }
.dsh-invest-market-daily td { border-top: 1px solid var(--market-border); padding-block: 8px; }
.dsh-invest-market-daily td small { display: block; font-size: 11px; color: var(--market-muted); }
.dsh-invest-market-daily td button { text-align: left; }
.dsh-invest-market-daily tr[data-open=true] { cursor: pointer; }
@media (hover: hover) {
  .dsh-invest-market-daily tr[data-open=true]:hover { background: var(--market-hover); }
}
@container (max-width: 480px) {
  .dsh-invest-market-active-options > div:last-child:nth-child(3) {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: center;
  }
  .dsh-invest-market-active-options > div:last-child:nth-child(3) strong {
    grid-area: 1 / 2 / 3 / 3;
  }
}
@container (max-width: 340px) {
  .dsh-invest-market-active-options { grid-template-columns: minmax(0, 1fr); }
  .dsh-invest-market-active-options > div {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: center;
    padding: 7px 4px;
    font-size: 12px;
  }
  .dsh-invest-market-active-options strong { grid-area: 1 / 2 / 3 / 3; font-size: 13px; }
}
@container (max-width: 420px) {
  .dsh-invest-market-interest-bars, .dsh-invest-market-interest-bars small { font-size: 11px; }
  .dsh-invest-market-daily table { font-size: 12px; }
}
@container (max-width: 340px) {
  .dsh-invest-market-daily th:last-child, .dsh-invest-market-daily td:last-child { display: none; }
  .dsh-invest-market-daily th:first-child { width: 45%; }
  .dsh-invest-market-interest-bars { font-size: 10px; }
}
@media (pointer: coarse) {
  .dsh-invest-market-futures-extra summary, .dsh-invest-market-daily th button { min-height: 40px; }
}
`;
