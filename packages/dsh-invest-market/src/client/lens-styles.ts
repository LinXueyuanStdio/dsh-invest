export const LENS_CSS = `
.dsh-invest-market-lens {
  container: market-lens / inline-size;
  grid-column: 1 / -1;
  min-width: 0;
  border-block-end: 1px solid var(--market-border);
  padding-bottom: 8px;
  font-size: 12px;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
  color: var(--market-text-soft);
  overflow-wrap: anywhere;
}
.dsh-invest-market-lens [data-tone="up"] { color: var(--market-up); }
.dsh-invest-market-lens [data-tone="down"] { color: var(--market-down); }
.dsh-invest-market-lens b { font-weight: 500; }
.dsh-invest-market-lens[data-market="hk"] { --art-color: #119994; }
.dsh-invest-market-lens[data-market="us"] { --art-color: #8572dc; }
.dsh-invest-market-lens[data-market="cn"] { --art-color: #cc8050; }
.dsh-invest-market-lens[data-market="futures"] { --art-color: #4785b5; }
.dsh-invest-market-lens[data-market="flow"] { --art-color: #169aab; }
.dsh-invest-market-lens[data-market="sectors"] { --art-color: #9761bf; }
.dsh-invest-market-lens[data-market="clock"] { --art-color: #567bcd; }
.dsh-invest-market-lens[data-market="steps"] { --art-color: #cb8236; }
.dsh-invest-market-lens[data-market="calendar"] { --art-color: #299896; }
.dsh-invest-market-depth[data-market="gold"] {
  --art-color: #c38b24;
  background: transparent;
  border: none;
  padding: 0;
}
.dsh-invest-market-feature {
  --illustration: var(--art-color, var(--market-accent));
  position: relative;
  isolation: isolate;
  display: grid;
  gap: 4px;
  align-content: center;
  background: linear-gradient(110deg, color-mix(in srgb, var(--illustration) 6%, transparent) 38%,
    color-mix(in srgb, var(--illustration) 16%, transparent));
  padding: 12px 14px;
  padding-inline-end: min(28%, 158px);
  border-radius: 12px;
}
.dsh-invest-market-art {
  position: absolute;
  right: 0;
  bottom: 0;
  width: min(41%, 210px);
  height: 100%;
  color: var(--illustration);
  opacity: .65;
  pointer-events: none;
  z-index: -1;
  mask-image: linear-gradient(90deg, transparent, black 44%);
}
.dsh-invest-market-highlight {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  font-size: 17px;
  font-weight: 500;
  color: var(--market-text);
  line-height: 1.3;
}
.dsh-invest-market-highlight strong {
  font-size: 22px;
  font-weight: 500;
  letter-spacing: -.02em;
}
.dsh-invest-market-highlight small { font-size: 13px; }
.dsh-invest-market-lens-caption,
.dsh-invest-market-context {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
}
.dsh-invest-market-lens-caption { min-height: 40px; padding-inline: 4px; }
.dsh-invest-market-lens-caption > span { flex: 1 1 120px; color: var(--market-text); }
.dsh-invest-market-lens-caption small { font-size: 11px; }
.dsh-invest-market-lane,
.dsh-invest-market-lens-toggle {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  border-radius: 8px;
  padding: 0 8px;
  min-height: 40px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.dsh-invest-market-lens-toggle { color: var(--market-accent); cursor: pointer; }
.dsh-invest-market-lane {
  width: 100%;
  box-sizing: border-box;
  display: grid;
  text-align: start;
  align-items: center;
  gap: 8px;
  color: var(--market-text);
  grid-template-columns: minmax(0, 30%) minmax(0, 1fr) 64px;
}
.dsh-invest-market-lane small { color: var(--market-text-soft); font-size: 11px; }
.dsh-invest-market-lane > b { text-align: end; font-size: 14px; }
.dsh-invest-market-lane[aria-pressed] {
  cursor: pointer;
  background: color-mix(in srgb, var(--art-color, var(--market-accent)) 5%, transparent);
}
.dsh-invest-market-groups[data-view="us"] .dsh-invest-market-lane > b small {
  color: var(--market-text-soft);
  display: block;
  font-weight: 400;
}
@container market-lens (max-width: 410px) {
  .dsh-invest-market-lens-caption small { display: none; }
  .dsh-invest-market-feature { padding-inline-end: 25%; }
  .dsh-invest-market-art { width: 32%; opacity: .56; }
}
.dsh-invest-market-lane:focus-visible,
.dsh-invest-market-lens-toggle:focus-visible { outline: 2px solid var(--market-accent); outline-offset: -2px; }
@media (hover: hover) {
  .dsh-invest-market-lane[aria-pressed]:enabled:hover,
  .dsh-invest-market-lens-toggle:enabled:hover { background: var(--market-hover); }
}
.dsh-invest-market-lane[aria-pressed=true],
.dsh-invest-market-lens-toggle[aria-pressed=true] {
  background: var(--market-accent-bg);
  color: var(--market-accent);
  box-shadow: inset 0 0 0 1px var(--market-accent);
}
.dsh-invest-market-groups { display: grid; gap: 4px; }
.dsh-invest-market-balance {
  display: block;
  position: relative;
  height: 6px;
  background: var(--market-border);
  border-radius: 3px;
}
.dsh-invest-market-balance::after {
  content: "";
  position: absolute;
  inset: -3px auto -3px 50%;
  width: 1px;
  background: var(--market-muted);
}
.dsh-invest-market-balance > span { position: absolute; inset-block: 0; border-radius: 3px; background: currentColor; }
.dsh-invest-market-strip { width: 100%; height: 24px; }
.dsh-invest-market-groups[data-view="hk"] .dsh-invest-market-lane {
  grid-template-columns: 26% minmax(0, 1fr) 60px 48px;
}
.dsh-invest-market-groups[data-view="hk"] .dsh-invest-market-lane > span:last-child { text-align: end; }
.dsh-invest-market-advances { display: flex; gap: 2px; }
.dsh-invest-market-advances > span { flex: 1; height: 10px; background: currentColor; border-radius: 2px; }
.dsh-invest-market-advances > [data-tone="flat"] { color: var(--market-muted); }
.dsh-invest-market-groups[data-view="us"] .dsh-invest-market-lane > span:nth-child(2) {
  display: flex;
  justify-content: space-between;
  gap: 2px 6px;
  flex-wrap: wrap;
  padding-inline-end: 8px;
  border-inline-end: 1px solid var(--market-divider);
}
.dsh-invest-market-index-ranks .dsh-invest-market-lane { min-height: 28px; padding-inline: 4px; }
.dsh-invest-market-index-ranks + .dsh-invest-market-context { justify-content: end; padding: 4px 4px 0; }
.dsh-invest-market-contracts { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 12px; }
.dsh-invest-market-contract-bars { display: flex; justify-content: space-evenly; height: 48px; gap: 4px; position: relative; }
.dsh-invest-market-contract-bars::before {
  position: absolute;
  content: "";
  inset: 50% 0 auto;
  height: 1px;
  background: var(--market-divider);
}
.dsh-invest-market-contract-bars > span { flex: 1; max-width: 32px; position: relative; background: currentColor; border-radius: 3px; }
@container market-lens (min-width: 364px) {
  .dsh-invest-market-groups[data-view="world"] { grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
  .dsh-invest-market-groups[data-view="world"] .dsh-invest-market-lane {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 1fr auto auto;
    padding: 8px 12px 12px;
    gap: 4px;
  }
  .dsh-invest-market-groups[data-view="world"] .dsh-invest-market-lane > b {
    grid-row: 2;
    font-size: 17px;
    text-align: start;
    margin-bottom: 4px;
  }
}
@container market-lens (min-width: 560px) {
  .dsh-invest-market-index-ranks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 24px; }
}
@container market-lens (min-width: 760px) {
  .dsh-invest-market-snapshot > .dsh-invest-market-feature { min-height: 78px; }
  .dsh-invest-market-snapshot .dsh-invest-market-highlight { font-size: 19px; }
  .dsh-invest-market-snapshot .dsh-invest-market-highlight strong { font-size: 26px; }
}
.dsh-invest-market-rank-summary {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, auto) minmax(44px, 1fr) minmax(0, auto);
  gap: 4px 10px;
  margin-bottom: 6px;
  padding-block: 6px;
  border-block-start: 1px solid var(--market-border);
}
.dsh-invest-market-rank-summary > svg { width: 100%; height: 42px; }
.dsh-invest-market-rank-summary > div:last-of-type { text-align: end; }
.dsh-invest-market-rank-summary strong { display: block; font-size: 15px; font-weight: 500; color: var(--market-text); }
.dsh-invest-market-rank-summary > span { grid-column: 1 / -1; text-align: end; }
.dsh-invest-market-plot { display: grid; align-items: center; gap: 6px; margin-block: 6px; }
.dsh-invest-market-plot > svg { width: 100%; height: 112px; }
.dsh-invest-market-plot > div { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; }
.dsh-invest-market-plot button { background: var(--market-card); color: var(--market-text-soft); }
.dsh-invest-market-plot button b { display: block; color: var(--market-text); font-size: 17px; }
.dsh-invest-market-plot button:disabled { cursor: default; opacity: .55; }
@container market-lens (min-width: 410px) {
  .dsh-invest-market-plot { grid-template-columns: 1fr 1fr; }
}
.dsh-invest-market-bands { display: flex; overflow-x: auto; padding: 8px 0 0; }
.dsh-invest-market-bands > * {
  flex: 1 0 64px;
  min-width: 0;
  box-sizing: border-box;
  text-align: center;
  padding: 4px;
  color: var(--market-text);
  font-size: 11px;
}
.dsh-invest-market-bands b { font-size: 14px; }
.dsh-invest-market-bands svg { width: 100%; display: block; height: 36px; color: var(--art-color); }
.dsh-invest-market-valuation-row dd { flex-wrap: wrap; }
.dsh-invest-market-percentile { position: relative; }
.dsh-invest-market-five-year { position: absolute; inset: 0; width: 100%; height: 100%; }
`;
