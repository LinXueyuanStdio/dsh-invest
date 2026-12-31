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
  .dsh-invest-market-futures .dsh-invest-market-section-head:has(.dsh-invest-market-segments) .dsh-invest-market-section-title {
    display: none;
  }
  .dsh-invest-market-futures .dsh-invest-market-section-head .dsh-invest-market-segments {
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
`;
