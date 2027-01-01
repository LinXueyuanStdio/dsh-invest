export const YIELD_CSS = `
.dsh-invest-market-bonds { container: bonds / inline-size; }
.dsh-invest-market-bonds > .dsh-invest-market-bond-grid {
  grid-template-columns: minmax(0, 1fr);
  column-gap: 14px;
}
.dsh-invest-market-bond-grid > .dsh-invest-market-section {
  container: bond-ranks / inline-size;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
}
.dsh-invest-market-bond-grid > .dsh-invest-market-section > * { grid-column: 1 / -1; }
.dsh-invest-market-bonds .dsh-invest-market-bond-grid .dsh-invest-market-section-head {
  box-sizing: border-box;
  min-height: 40px;
  padding-block: 0;
}
@media (pointer: coarse) {
  .dsh-invest-market-bonds .dsh-invest-market-bond-grid .dsh-invest-market-section-head { min-height: 48px; }
}
@container bond-ranks (min-width: 660px) {
  .dsh-invest-market-bonds .dsh-invest-market-rankings > .dsh-invest-market-module-grid {
    grid-template-columns: repeat(var(--market-columns), minmax(0, 1fr));
  }
}
@container bond-ranks (340px <= width < 660px) {
  .dsh-invest-market-bond-grid > .dsh-invest-market-section > .dsh-invest-market-section-head {
    grid-column: 1;
    border-bottom: 0;
  }
  .dsh-invest-market-bond-grid > .dsh-invest-market-section .dsh-invest-market-section-rule { display: none; }
  .dsh-invest-market-bonds .dsh-invest-market-rankings { display: contents; }
  .dsh-invest-market-bonds .dsh-invest-market-rankings > .dsh-invest-market-segments {
    grid-column: 2;
    margin-block: 0;
    align-self: center;
    justify-self: end;
  }
  .dsh-invest-market-bonds .dsh-invest-market-rankings > .dsh-invest-market-module-grid {
    grid-column: 1 / -1;
    border-top: 1px solid var(--market-border);
  }
}
@container bond-ranks (width < 660px) {
  .dsh-invest-market-bonds .dsh-invest-market-rankings .dsh-invest-market-module { padding-bottom: 0; }
  .dsh-invest-market-bonds .dsh-invest-market-rankings .dsh-invest-market-module > .dsh-invest-market-card {
    padding: 0;
    border: 0;
    background: transparent;
  }
  .dsh-invest-market-bonds .dsh-invest-market-rankings:not([data-count="1"]) .dsh-invest-market-card-head:has(.dsh-invest-market-chips:empty):not(:has(button)) { display: none; }
}
.dsh-invest-market-yield-axis { position: relative; }
.dsh-invest-market-yield-axis > button { display: none; }
@container bonds (min-width: 800px) {
  .dsh-invest-market-bonds > .dsh-invest-market-bond-grid { grid-template-columns: max(490px, 46%) minmax(0, 1fr); }
}
@container bonds (width < 800px) {
  .dsh-invest-market-bonds .dsh-invest-market-yield-axis > button {
    display: block;
    position: absolute;
    inset: 0 auto 0 0;
    width: calc(var(--yield-axis) - 4px);
    padding-inline: 0;
    color: var(--market-accent);
    background: var(--market-accent-bg);
  }
  .dsh-invest-market-yield-table[data-expanded=false] { display: none; }
  .dsh-invest-market-bonds .dsh-invest-market-yield-graph { min-height: 128px; }
}
.dsh-invest-market-yield {
  --yield-bank: color-mix(in srgb, var(--market-warn) 85%, var(--market-text));
  --yield-mtn: color-mix(in srgb, var(--market-accent) 30%, var(--dsw-alias-state-success-primary, #0ecb81));
  --yield-axis: 52px;
  background: transparent;
  border: 0;
  padding: 0;
  margin-block: 0;
}
.dsh-invest-market-yield button {
  border: 0;
  color: inherit;
  background: transparent;
  border-radius: 6px;
  font: inherit;
  font-variant-numeric: inherit;
  padding: 4px 8px;
  min-height: 30px;
  cursor: pointer;
}
.dsh-invest-market-yield button:disabled { cursor: default; }
.dsh-invest-market-yield button:focus-visible, .dsh-invest-market-yield [role=slider]:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -2px;
}
@media (hover: hover) {
  .dsh-invest-market-yield button:enabled:hover { background: var(--market-hover); }
}
.dsh-invest-market-yield button[aria-pressed=true] {
  color: var(--market-accent);
  background: var(--market-accent-bg);
  font-weight: 500;
}
.dsh-invest-market-yield-toolbar { justify-content: start; gap: 6px 12px; }
.dsh-invest-market-yield-toolbar .dsh-invest-market-depth-tools {
  background: var(--market-card);
  padding: 2px;
  border-radius: 8px;
  gap: 1px;
}
.dsh-invest-market-yield-toolbar .dsh-invest-market-depth-readings {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  border: 0;
  padding: 0;
  margin-inline-start: auto;
}
.dsh-invest-market-yield-toolbar b { font-size: 14px; }
.dsh-invest-market-yield-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px 16px; }
.dsh-invest-market-yield-plot { display: flex; flex-direction: column; min-width: 0; container: yield-plot / inline-size; }
.dsh-invest-market-yield-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.dsh-invest-market-yield-cards > div { display: flex; flex-direction: column; }
.dsh-invest-market-yield-cards button {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 6px;
  text-align: start;
  padding: 3px 4px;
  flex: 1;
}
.dsh-invest-market-yield-cards button > span:first-child { flex-basis: 100%; }
.dsh-invest-market-yield-cards strong { font-weight: 500; font-size: 18px; color: var(--market-text); }
.dsh-invest-market-yield-cards > div > div { padding-inline: 4px; }
.dsh-invest-market-yield-cards b { white-space: nowrap; }
.dsh-invest-market-yield i {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-inline-end: 5px;
}
.dsh-invest-market-yield-graph {
  flex: 1;
  min-height: 154px;
  margin: 18px 0 10px var(--yield-axis);
  position: relative;
  display: grid;
  place-items: center;
  cursor: crosshair;
  touch-action: pan-y;
  user-select: none;
}
.dsh-invest-market-yield-graph svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.dsh-invest-market-yield-grid {
  position: absolute;
  inset-inline: 0;
  border-top: 1px dashed var(--market-border);
}
.dsh-invest-market-yield-grid[data-zero=true] { border-top: 1px solid var(--market-divider); }
.dsh-invest-market-yield-grid span {
  position: absolute;
  right: calc(100% + 6px);
  transform: translateY(-50%);
  font-size: 11px;
  white-space: nowrap;
}
.dsh-invest-market-yield-range { position: relative; height: 20px; margin-left: var(--yield-axis); }
.dsh-invest-market-yield-range span {
  position: absolute;
  width: 40px;
  margin-left: -20px;
  text-align: center;
  white-space: nowrap;
  font-size: 11px;
}
.dsh-invest-market-yield-range span[data-current=true] { color: var(--market-accent); font-weight: 500; }
.dsh-invest-market-tenors { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); margin-left: var(--yield-axis); }
.dsh-invest-market-tenors button { padding-inline: 0; white-space: nowrap; }
.dsh-invest-market-yield-table {
  --yield-columns: 3;
  container: yield-table / inline-size;
  display: grid;
  grid-template-rows: auto repeat(8, 1fr);
  min-width: 0;
  align-content: start;
}
.dsh-invest-market-yield-table[data-metric=premium] { --yield-columns: 2; }
.dsh-invest-market-yield-table > button, .dsh-invest-market-yield-table > div {
  display: grid;
  grid-template-columns: 42px repeat(var(--yield-columns), minmax(0, 1fr));
  align-items: center;
  text-align: end;
  padding-inline: 6px;
  gap: 3px;
}
.dsh-invest-market-yield-table > div { padding-block: 5px; border-bottom: 1px solid var(--market-divider); }
.dsh-invest-market-yield-table > button { color: var(--market-text); font-size: 13px; }
.dsh-invest-market-yield-table > button { border-bottom: 1px solid transparent; }
.dsh-invest-market-yield-table > button:not([aria-pressed=true]) { border-radius: 0; border-color: var(--market-border); }
.dsh-invest-market-yield-table span:first-child { text-align: start; }
.dsh-invest-market-yield-table small { display: none; }
.dsh-invest-market-yield-dates {
  --yield-days: 6;
  display: flex;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  border-top: 1px solid var(--market-border);
  padding-top: 6px;
  scrollbar-width: thin;
}
.dsh-invest-market-yield-dates button {
  flex: 1 0 calc(100% / var(--yield-days));
  scroll-snap-align: start;
  box-sizing: border-box;
  padding-inline: 2px;
  white-space: nowrap;
}
@container depth (min-width: 480px) {
  .dsh-invest-market-yield-dates { --yield-days: 10; }
}
@container depth (min-width: 780px) {
  .dsh-invest-market-yield-body { grid-template-columns: minmax(0, 1fr) minmax(350px, 42%); }
  .dsh-invest-market-yield-table { grid-area: 1 / 2; padding-left: 12px; border-left: 1px solid var(--market-divider); }
  .dsh-invest-market-yield-dates { --yield-days: 16; grid-column: 1 / -1; }
}
@container depth (min-width: 1120px) {
  .dsh-invest-market-yield-dates { --yield-days: 23; }
}
@container yield-table (min-width: 480px) {
  .dsh-invest-market-yield-table small { display: inline-block; min-width: 50px; font-size: 12px; }
}
@container depth (min-width: 1180px) {
  .dsh-invest-market-yield-graph { min-height: 192px; }
}
@container depth (max-width: 630px) {
  .dsh-invest-market-yield-toolbar .dsh-invest-market-depth-tools:nth-child(2) { order: 1; }
  .dsh-invest-market-yield-toolbar .dsh-invest-market-depth-readings {
    flex-direction: column;
    align-items: end;
    gap: 0;
  }
}
@container yield-plot (max-width: 510px) {
  .dsh-invest-market-yield-cards { gap: 2px; }
  .dsh-invest-market-yield-cards strong { font-size: 16px; }
  .dsh-invest-market-yield-cards button, .dsh-invest-market-yield-cards > div > div { padding-inline: 1px; }
  .dsh-invest-market-yield-cards button > span { flex-basis: 100%; }
  .dsh-invest-market-yield-cards b { display: block; }
}
@container depth (max-width: 540px) {
  .dsh-invest-market-yield-table > button, .dsh-invest-market-yield-table > div { padding-inline: 2px; }
}
@container depth (max-width: 340px) {
  .dsh-invest-market-yield-table > button, .dsh-invest-market-yield-table > div { grid-template-columns: 34px repeat(var(--yield-columns), minmax(0, 1fr)); }
  .dsh-invest-market-yield-toolbar button { padding-inline: 5px; }
  .dsh-invest-market-tenors button { font-size: 11px; }
}
@media (pointer: coarse) {
  .dsh-invest-market-yield button { min-height: 40px; }
}
`;
