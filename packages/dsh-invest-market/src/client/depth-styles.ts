export const DEPTH_CSS = `
.dsh-invest-market-depth {
  container: depth / inline-size;
  background: color-mix(in srgb, var(--market-accent) 4%, var(--market-card));
  color: var(--market-text-soft);
  border: 1px solid var(--market-divider);
  border-radius: 12px;
  margin-block: 6px;
  padding: 10px 12px;
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dsh-invest-market-depth b { font-weight: 500; color: var(--market-text); }
.dsh-invest-market-depth [data-tone="up"] { color: var(--market-up); }
.dsh-invest-market-depth [data-tone="down"] { color: var(--market-down); }
.dsh-invest-market-depth-title,
.dsh-invest-market-depth-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
}
.dsh-invest-market-depth-title { justify-content: space-between; }
.dsh-invest-market-depth-tools { gap: 3px; }
.dsh-invest-market-depth-title > b { font-size: 14px; }
.dsh-invest-market-depth-action {
  cursor: pointer;
  border: 0;
  background: transparent;
  color: var(--market-text-soft);
  font: inherit;
  font-variant-numeric: tabular-nums;
  padding: 4px 7px;
  min-height: 40px;
  border-radius: 7px;
}
.dsh-invest-market-depth-action:enabled:hover { background: color-mix(in srgb, var(--market-accent) 8%, transparent); }
.dsh-invest-market-depth-action[aria-pressed="true"] {
  color: var(--market-accent);
  background: color-mix(in srgb, var(--market-accent) 13%, transparent);
}
.dsh-invest-market-depth-action:disabled { opacity: .55; cursor: default; }
.dsh-invest-market-depth-split { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-items: center; }
.dsh-invest-market-depth-readings { display: grid; gap: 6px; min-width: 0; }
.dsh-invest-market-depth-readings > div { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; justify-content: space-between; }
.dsh-invest-market-depth-readings strong { font-weight: 500; font-size: 19px; color: var(--market-text); }
.dsh-invest-market-depth-scroll { min-width: 0; overflow: auto; }
@container depth (min-width: 680px) {
  .dsh-invest-market-depth-split { grid-template-columns: minmax(0, 1fr) minmax(218px, 32%); gap: 24px; }
  .dsh-invest-market-depth-readings { border-inline-start: 1px solid var(--market-divider); padding-inline-start: 16px; }
}
.dsh-invest-market-yield-plot { display: grid; gap: 3px; min-width: 0; }
.dsh-invest-market-yield-plot svg { display: block; width: 100%; height: 164px; overflow: visible; }
.dsh-invest-market-tenors { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); }
.dsh-invest-market-tenors button { padding-inline: 0; }
.dsh-invest-market-yield-key { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-inline-end: 6px; }
.dsh-invest-market-yield-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: 8px; }
.dsh-invest-market-yield-cards > div { display: grid; gap: 6px; border-radius: 8px; padding: 10px; background: var(--market-sheet); }
.dsh-invest-market-depth-bars { padding: 6px 8px; gap: 4px; font-size: 11px; }
.dsh-invest-market-depth-bars .dsh-invest-market-depth-action { padding-inline: 6px; }
.dsh-invest-market-bars-plot { display: flex; min-width: 0; }
.dsh-invest-market-bars-plot button {
  flex: 1;
  border: 0;
  border-radius: 6px;
  min-width: 0;
  font: inherit;
  color: var(--market-accent);
  padding: 2px 0;
  background: transparent;
  cursor: pointer;
}
.dsh-invest-market-bars-plot button:disabled { cursor: default; color: var(--market-muted); }
.dsh-invest-market-bars-plot button[aria-pressed=true],
.dsh-invest-market-bars-plot button:enabled:hover {
  background: color-mix(in srgb, currentColor 12%, transparent);
}
.dsh-invest-market-bars-plot svg { display: block; width: 100%; height: 46px; }
.dsh-invest-market-bars-plot button[aria-pressed=false] rect { opacity: .58; }
.dsh-invest-market-bars-notes { display: flex; flex-wrap: wrap; gap: 3px 9px; margin-top: 4px; }
.dsh-invest-market-flow .etf-balance { display: grid; gap: 4px; font-size: 12px; }
.dsh-invest-market-flow .etf-balance svg { border-radius: 5px; }
.dsh-invest-market-flow .etf-balance-parts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.dsh-invest-market-flow .etf-balance-parts button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 3px 10px;
  color: var(--market-text-soft);
}
.dsh-invest-market-flow .etf-balance-parts b { color: var(--market-text); font-weight: 500; }
.dsh-invest-market-flow .etf-balance-parts button[aria-pressed=true] { background: var(--market-accent-bg); }
.dsh-invest-market-flow .etf-balance button { min-height: 40px; }
.dsh-invest-market-flow .etf-balance button:disabled { opacity: .55; }
.dsh-invest-market-metal-pairs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 78px), 1fr));
  gap: 4px;
}
.dsh-invest-market-metal b { display: block; font-size: 14px; color: var(--market-text); }
.dsh-invest-market-metal-detail { display: flex; flex-wrap: wrap; gap: 2px 12px; justify-content: space-between; }
.dsh-invest-market-stat.dsh-invest-market-dominance {
  border: 0; font: inherit; color: inherit; cursor: pointer;
  flex-direction: row; justify-content: center; gap: 6px; padding-inline: 4px;
}
.dsh-invest-market-dominance span { display: block; }
.dsh-invest-market-dominance:hover { box-shadow: inset 0 0 0 1px var(--market-accent); }
.dsh-invest-market-token-chart { font-size: 11px; color: var(--market-text-soft); }
.dsh-invest-market-bins .dsh-invest-market-bars-plot { font-size: 11px; }
@container depth (max-width: 320px) {
  .dsh-invest-market-bins .dsh-invest-market-bars-plot { font-size: 10px; }
}
.dsh-invest-market-research > .dsh-invest-market-depth { grid-column: 1 / -1; }
.dsh-invest-market-drawdowns { display: grid; gap: 4px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.dsh-invest-market-drawdowns button {
  display: grid; grid-template-columns: 1fr auto; align-items: center; text-align: start;
  font-size: 12px; gap: 6px; padding: 8px;
  background: var(--market-sheet);
}
.dsh-invest-market-drawdowns svg { grid-row: 2; grid-column: 1 / -1; }
.dsh-invest-market-quarters { display: flex; text-align: center; font-size: 11px; }
.dsh-invest-market-quarters > div { min-width: 53px; flex: 1; }
.dsh-invest-market-quarters svg { display: block; }
.dsh-invest-market-flow .etf-overview { display: grid; gap: 12px; }
@container etf-flow (min-width: 920px) {
  .dsh-invest-market-flow .etf-overview:has(.etf-balance) {
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); align-items: center; gap: 28px;
  }
}
`;
