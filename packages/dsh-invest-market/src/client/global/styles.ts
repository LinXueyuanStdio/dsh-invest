export const GLOBAL_CSS = `
/* 只按阅读顺序放置全球页外层卡片，避免后面的窄卡回填到前面宽卡之前。 */
.dsh-invest-market-panel[data-category='global'] .dsh-invest-market-page > .dsh-invest-market-module-grid {
  grid-auto-flow: row;
  reading-flow: grid-rows;
}
.dsh-invest-market-world-panel { container: world / inline-size; }
.dsh-invest-market-section:is(
  [data-section='coins'], [data-section='cryptoStats'], [data-section='goldPositions'], [data-section='etfFlows'],
  [data-section='overnight'], [data-section='shibor'], [data-section='bondSpread'],
  [data-section='metalPositions'], [data-section='metalStocks']
) > .dsh-invest-market-world-panel {
  background: transparent;
  border: 0;
  padding: 0;
}
.dsh-invest-market-filters {
  display: flex;
  gap: 4px;
  padding: 3px 0;
  overflow-x: auto;
  scrollbar-width: thin;
  white-space: nowrap;
}
.dsh-invest-market-filters button,
.dsh-invest-market-agenda-row,
.dsh-invest-market-matrix {
  background: transparent;
  color: inherit;
  text-align: start;
  font: inherit;
  border: 0;
  border-radius: 6px;
  padding: 0;
}
.dsh-invest-market-filters button {
  background: var(--market-hover);
  color: var(--market-text-soft);
  cursor: pointer;
  font-size: 12px;
  min-height: 28px;
  padding: 3px 8px;
}
.dsh-invest-market-filters b { margin-inline-start: 3px; font-size: 11px; font-weight: 600; }
.dsh-invest-market-filters button[aria-pressed=true] {
  color: var(--market-accent);
  background: color-mix(in srgb, var(--market-accent) 12%, transparent);
  font-weight: 600;
}
.dsh-invest-market-matrix {
  display: grid;
  width: 100%;
  grid-template-columns: 1.35fr repeat(4,minmax(0,1fr));
  align-items: center;
  gap: 4px;
  font-size: 12px;
  text-align: end;
  min-height: 36px;
  line-height: 1.45;
  padding: 5px 2px;
}
.dsh-invest-market-filters:has(+ .dsh-invest-market-filters) { float: left; margin-inline-end: 6px; }
.dsh-invest-market-filters + .dsh-invest-market-filters { justify-content: end; }
.dsh-invest-market-matrix.is-fund:not(button),
.dsh-invest-market-matrix:first-child { color: var(--market-text-soft); }
.dsh-invest-market-matrix > :first-child { text-align: start; }
.dsh-invest-market-matrix.is-risk { grid-template-columns: minmax(76px,1fr) 1.25fr 64px; }
.dsh-invest-market-matrix.is-valuation { grid-template-columns: 1.7fr 1fr 1fr 1.2fr; }
.dsh-invest-market-matrix.is-fund { grid-template-columns: minmax(68px,1.4fr) 0.85fr 1fr 1fr; }
.dsh-invest-market-matrix + .dsh-invest-market-matrix,
.dsh-invest-market-agenda-row + .dsh-invest-market-agenda-row { border-top: 1px solid var(--market-border); }
.dsh-invest-market-risk-bar { height: 18px; position: relative; }
.dsh-invest-market-risk-bar::after {
  content: "";
  position: absolute;
  left: 50%;
  height: 100%;
  width: 1px;
  background: var(--market-text-soft);
}
.dsh-invest-market-risk-bar i { position: absolute; height: 9px; top: 4px; background: currentColor; border-radius: 2px; }
.dsh-invest-market-agenda-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; padding: 3px 2px; }
.dsh-invest-market-agenda-head small:nth-child(3) { color: var(--market-accent); margin-inline-start: auto; }
.dsh-invest-market-agenda .dsh-invest-market-filters { padding-bottom: 6px; }
.dsh-invest-market-agenda-list { margin-top: 5px; max-height: 324px; overflow: auto; scrollbar-width: thin; }
.dsh-invest-market-agenda-row {
  display: grid;
  width: 100%;
  grid-template-columns: 44px 68px minmax(0,1fr) 12px;
  column-gap: 8px;
  align-items: center;
  padding: 7px 5px;
  line-height: 1.5;
  font-size: 12px;
  color: var(--market-text-soft);
}
.dsh-invest-market-agenda-row-copy { color: var(--market-text); }
.dsh-invest-market-agenda-row-copy strong { display: block; font-size: 13px; font-weight: 500; }
.dsh-invest-market-agenda-row[aria-expanded=false] strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dsh-invest-market-agenda-row-copy > span { display: flex; flex-wrap: wrap; gap: 2px 14px; color: var(--market-text-soft); }
.dsh-invest-market-agenda-row-copy b { color: var(--market-text); font-weight: 600; }
.dsh-invest-market-agenda-row-copy small { margin-top: 5px; }
.dsh-invest-market-agenda-row > i {
  width: 6px;
  height: 6px;
  border-block-end: 1.5px solid currentColor;
  border-inline-end: 1.5px solid currentColor;
  transform: rotate(45deg);
  align-self: center;
}
.dsh-invest-market-agenda-row[aria-expanded=true] > i { transform: rotate(225deg); }
.dsh-invest-market-agenda-row[data-next=true] time { color: var(--market-accent); font-weight: 650; }
.dsh-invest-market-region { font-size: 11px; line-height: 1.3; }
.dsh-invest-market-region > span:first-child { display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.dsh-invest-market-region [role=img] { display: flex; gap: 2px; margin-top: 4px; }
.dsh-invest-market-region i { width: 5px; height: 4px; border-radius: 1px; background: var(--market-border); }
.dsh-invest-market-region i[data-filled=true] { background: currentColor; }
.dsh-invest-market-agenda-row time { font-size: 11px; }
.dsh-invest-market-agenda-row:hover strong,
.dsh-invest-market-agenda-row[aria-expanded=true] strong { color: var(--market-accent); }
.dsh-invest-market-agenda-row[data-next=true] { box-shadow: inset 2px 0 var(--market-accent); }
.dsh-invest-market-region span[data-high=true] { color: var(--market-up); }
.dsh-invest-market-filters button:hover,
.dsh-invest-market-matrix:enabled:hover,
.dsh-invest-market-agenda-row:hover,
.dsh-invest-market-agenda-row[aria-expanded=true] {
  cursor: pointer;
  color: var(--market-accent);
  background: color-mix(in srgb, var(--market-accent) 9%, transparent);
}
.dsh-invest-market-matrix:focus-visible,
.dsh-invest-market-filters button:focus-visible,
.dsh-invest-market-agenda-row:focus-visible { outline: 2px solid var(--market-accent); outline-offset: -2px; }
@container world (max-width: 365px) {
  .dsh-invest-market-matrix { gap: 2px; font-size: 11px; padding-inline: 0; }
  .dsh-invest-market-matrix > span:not(:first-child) { white-space: nowrap; }
  .dsh-invest-market-matrix small { font-size: 10px; }
  .dsh-invest-market-agenda-row { grid-template-columns: 48px minmax(0,1fr) 10px; gap: 2px 8px; padding: 6px 2px; }
  .dsh-invest-market-region { grid-area: 2 / 1; align-self: start; }
  .dsh-invest-market-agenda-row-copy { align-self: center; grid-area: 1 / 2 / 3 / 3; }
  .dsh-invest-market-agenda-row[aria-expanded=false] strong {
    display: -webkit-box;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }
}
@media (pointer: coarse) {
  .dsh-invest-market-filters button { min-height: 36px; }
  .dsh-invest-market-matrix:enabled,
  .dsh-invest-market-agenda-row { min-height: 42px; }
}

.dsh-invest-market-sector-map,
.dsh-invest-market-correlation {
  display: grid;
  gap: 3px;
  grid-template-columns: repeat(4,minmax(0,1fr));
  margin-block: 6px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-sector-map button,
.dsh-invest-market-correlation button,
.dsh-invest-market-advance,
.dsh-invest-market-metal-ratio,
.dsh-invest-market-schedule {
  border: none;
  width: 100%;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  border-radius: 5px;
  padding: 6px 3px;
  min-height: 34px;
}
.dsh-invest-market-sector-map button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  overflow-wrap: anywhere;
}
.dsh-invest-market-sector-map button:first-child { grid-column: span 2; }
.dsh-invest-market-sector-map button.is-up { color: var(--market-up); }
.dsh-invest-market-sector-map button.is-down { color: var(--market-down); }
.dsh-invest-market-sector-map strong { font-size: 15px; }
.dsh-invest-market-sector-map span:last-child { color: var(--market-text-soft); font-size: 10px; }
.dsh-invest-market-advance {
  display: grid;
  text-align: start;
  gap: 6px;
  grid-template-columns: 1fr auto;
}
.dsh-invest-market-advance span:nth-child(n+3) { grid-column: 1 / -1; display: flex; justify-content: space-between; }
.dsh-invest-market-advance span:nth-child(3) { height: 6px; border-radius: 3px; overflow: hidden; }
.dsh-invest-market-advance i { background: var(--market-text-soft); }
.dsh-invest-market-advance i:first-child { background: var(--market-up); }
.dsh-invest-market-advance i:last-child { background: var(--market-down); }
.dsh-invest-market-advance b { font-weight: 500; color: var(--market-text-soft); }
.dsh-invest-market-advance b:first-child { color: var(--market-up); }
.dsh-invest-market-advance b:last-child { color: var(--market-down); }
.dsh-invest-market-correlation {
  grid-template-columns: repeat(7,minmax(0,1fr));
  align-items: center;
  font-size: 11px;
  text-align: center;
  color: var(--market-text-soft);
}
.dsh-invest-market-correlation > div { display: contents; }
.dsh-invest-market-correlation button { color: var(--market-text); padding: 0; min-width: 0; }
.dsh-invest-market-metal-ratio,
.dsh-invest-market-schedule {
  display: grid;
  grid-template-columns: minmax(0,1fr) 18% minmax(5ch,14%) minmax(8ch,17%);
  gap: 6px;
  align-items: center;
  text-align: end;
}
.dsh-invest-market-metal-ratio span:first-child { text-align: start; }
.dsh-invest-market-metal-ratio svg { width: 100%; height: 24px; }
.dsh-invest-market-schedule { display: flex; text-align: start; gap: 10px; }
.dsh-invest-market-schedule time { white-space: nowrap; color: var(--market-text-soft); }
.dsh-invest-market-schedule > :last-child { margin-inline-start: auto; text-align: end; }
.dsh-invest-market-releases { max-height: 300px; overflow: auto; scrollbar-width: thin; }
.dsh-invest-market-releases strong { min-width: 4ch; }
.dsh-invest-market-advance:hover,
.dsh-invest-market-metal-ratio:hover,
.dsh-invest-market-schedule:hover,
.dsh-invest-market-metal-ratio[aria-expanded=true],
.dsh-invest-market-schedule[aria-expanded=true] { background: var(--market-hover); }
.dsh-invest-market-correlation button:hover,
.dsh-invest-market-correlation button[aria-pressed=true],
.dsh-invest-market-sector-map button:enabled:hover,
.dsh-invest-market-sector-map button:focus-visible,
.dsh-invest-market-correlation button:focus-visible,
.dsh-invest-market-metal-ratio:focus-visible,
.dsh-invest-market-advance:focus-visible,
.dsh-invest-market-schedule:focus-visible { outline: 2px solid var(--market-accent); outline-offset: -2px; }
@container world (max-width: 390px) {
  .dsh-invest-market-sector-map { grid-template-columns: repeat(3,minmax(0,1fr)); }
  .dsh-invest-market-sector-map button { font-size: 11px; }
  .dsh-invest-market-correlation { gap: 2px; }
  .dsh-invest-market-correlation button { font-size: clamp(9px,3.4cqi,12px); }
  .dsh-invest-market-schedule { gap: 6px; font-size: 11px; }
}
@media (pointer: coarse) {
  .dsh-invest-market-schedule,
  .dsh-invest-market-metal-ratio,
  .dsh-invest-market-correlation button { min-height: 40px; }
}
`;
