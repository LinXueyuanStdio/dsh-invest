export const SIGNAL_CSS = `
.dsh-invest-market-signal {
  display: grid;
  min-width: 0;
  gap: 10px;
  padding-block: 2px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-signal-options,
.dsh-invest-market-signal-readout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  font-size: 12px;
  color: var(--market-text-soft);
}
.dsh-invest-market-signal-options { gap: 4px; }
.dsh-invest-market-signal-options button {
  font: inherit;
  color: inherit;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 6px 10px;
  min-height: 32px;
  border-radius: 7px;
}
.dsh-invest-market-signal-options button[aria-pressed=true] {
  background: var(--market-accent-bg);
  color: var(--market-text);
  font-weight: 600;
}
.dsh-invest-market-signal-readout span::before {
  content: "";
  display: inline-block;
  width: 10px;
  height: 3px;
  vertical-align: middle;
  margin-inline-end: 5px;
  background: var(--market-accent);
}
.dsh-invest-market-signal-readout span + span::before { background: var(--market-warn); }
.dsh-invest-market-signal-readout b { font-size: 15px; color: var(--market-text); }
.dsh-invest-market-signal-readout time { margin-inline-start: auto; }
.dsh-invest-market-signal-plot {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 4px 8px;
  color: var(--market-text-soft);
  font-size: 13px;
}
.dsh-invest-market-signal-plot div { display: flex; justify-content: space-between; }
.dsh-invest-market-signal-plot div:first-child { flex-direction: column; align-items: end; }
.dsh-invest-market-signal-plot div:last-child { grid-column: 2; }
.dsh-invest-market-signal-plot svg {
  display: block;
  width: 100%;
  height: 124px;
  touch-action: pan-y;
  cursor: crosshair;
  overflow: visible;
}
.dsh-invest-market-signal-plot path { fill: none; vector-effect: non-scaling-stroke; }
.dsh-invest-market-signal .dsh-invest-market-hint { margin: 0; line-height: 1.5; color: var(--market-text-soft); font-size: 12px; }
.dsh-invest-market-signal-options button:focus-visible,
.dsh-invest-market-signal-plot svg:focus-visible { outline: 2px solid var(--market-accent); outline-offset: 2px; }
@media (hover: hover) {
  .dsh-invest-market-signal-options button:hover { background: var(--market-hover); }
}
`;
