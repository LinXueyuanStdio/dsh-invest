export const LENS_CSS = `
.dsh-invest-market-lens {
  container: market-lens / inline-size;
  grid-column: 1 / -1;
  min-width: 0;
  background: color-mix(in srgb, var(--market-accent) 5%, var(--market-card));
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--market-text-soft);
}
.dsh-invest-market-lens [data-tone="up"] { color: var(--market-up); }
.dsh-invest-market-lens [data-tone="down"] { color: var(--market-down); }
.dsh-invest-market-lens b { font-weight: 500; }
.dsh-invest-market-lens-caption,
.dsh-invest-market-extremes > div,
.dsh-invest-market-lens-axis {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px;
}
.dsh-invest-market-lens-body { display: grid; gap: 8px; align-items: center; margin-top: 6px; }
.dsh-invest-market-extremes { display: grid; gap: 3px; }
.dsh-invest-market-extremes > b { font-size: 18px; color: var(--market-text); }
.dsh-invest-market-lane,
.dsh-invest-market-lens-toggle {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  border-radius: 7px;
  padding: 0 6px;
  min-height: 40px;
}
.dsh-invest-market-lens-toggle { color: var(--market-accent); cursor: pointer; }
.dsh-invest-market-lane {
  width: 100%;
  box-sizing: border-box;
  display: grid;
  text-align: start;
  align-items: center;
  grid-template-columns: clamp(70px, 26%, 130px) minmax(0, 1fr) 62px;
  overflow-wrap: anywhere;
}
.dsh-invest-market-lane > b { text-align: end; }
.dsh-invest-market-lane[aria-pressed] { cursor: pointer; }
.dsh-invest-market-lane[aria-pressed]:hover,
.dsh-invest-market-lens-toggle:hover { background: color-mix(in srgb, var(--market-accent) 8%, transparent); }
.dsh-invest-market-lane[aria-pressed=true],
.dsh-invest-market-lens-toggle[aria-pressed=true] {
  background: color-mix(in srgb, var(--market-accent) 14%, transparent);
  color: var(--market-accent);
}
.dsh-invest-market-strip { width: 100%; height: 46px; }
.dsh-invest-market-lens-axis { margin: 0 68px 0 clamp(76px, 26%, 136px); font-size: 11px; }
.dsh-invest-market-lens-body > * { min-width: 0; }
@container market-lens (min-width: 512px) {
  .dsh-invest-market-lens-body { grid-template-columns: minmax(155px, 26%) 1fr; gap: 24px; }
  .dsh-invest-market-extremes { border-inline-end: 1px solid var(--market-divider); padding-inline-end: 20px; }
}
.dsh-invest-market-profile { display: flex; gap: 12px; align-items: center; margin: 4px 0 8px; }
.dsh-invest-market-profile > svg { flex: 1; min-width: 0; height: 42px; }
.dsh-invest-market-profile > div { display: grid; gap: 3px; }
.dsh-invest-market-profile b { color: var(--market-text); }
.dsh-invest-market-plot { display: grid; align-items: center; gap: 6px; margin-top: 6px; }
.dsh-invest-market-plot > svg { width: 100%; height: 112px; }
.dsh-invest-market-plot > div { display: grid; grid-template-columns: repeat(2, 1fr); }
.dsh-invest-market-plot button:disabled { cursor: default; opacity: .55; color: var(--market-text-soft); }
@container market-lens (min-width: 410px) {
  .dsh-invest-market-plot { grid-template-columns: 1fr 1fr; }
}
.dsh-invest-market-bands { display: flex; overflow-x: auto; padding: 4px 0; }
.dsh-invest-market-bands > * {
  flex: 1 0 58px;
  min-width: 0;
  box-sizing: border-box;
  text-align: center;
  padding: 4px;
  color: var(--market-text);
  font-size: 11px;
}
.dsh-invest-market-bands svg { width: 100%; display: block; height: 36px; color: var(--market-accent); }
.dsh-invest-market-valuation-row dd { flex-wrap: wrap; }
.dsh-invest-market-slopes { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 6px; }
.dsh-invest-market-slopes svg { width: 100%; color: var(--market-accent); }
.dsh-invest-market-percentile { position: relative; }
.dsh-invest-market-five-year { position: absolute; inset: 0; width: 100%; height: 100%; }
`;
