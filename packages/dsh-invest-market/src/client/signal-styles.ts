export const SIGNAL_CSS = `
.dsh-invest-market-signal {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 6px;
  min-width: 0;
  padding-block: 3px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-signal > :not(.dsh-invest-market-signal-options) { flex: 1 1 100%; min-width: 0; }
.dsh-invest-market-signal-options, .dsh-invest-market-signal-readout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 10px;
  font-size: 12px;
  color: var(--market-text-soft);
}
.dsh-invest-market-signal-options {
  width: fit-content;
  gap: 2px;
  padding: 2px;
  background: var(--market-card);
  border-radius: 9px;
}
.dsh-invest-market-signal-options button {
  font: inherit;
  color: inherit;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 6px 9px;
  min-height: 32px;
  border-radius: 7px;
}
.dsh-invest-market-signal-options button[aria-pressed=true] {
  background: var(--market-sheet);
  box-shadow: 0 0 0 1px var(--market-border);
  color: var(--market-text);
  font-weight: 600;
}
.dsh-invest-market-signal-options + .dsh-invest-market-signal-options {
  background: transparent;
  margin-inline-start: auto;
  padding: 0;
}
.dsh-invest-market-signal-options + .dsh-invest-market-signal-options button { padding-inline: 7px; }
.dsh-invest-market-signal-options + .dsh-invest-market-signal-options button[aria-pressed=true] {
  background: var(--market-accent-bg);
  color: color-mix(in srgb, var(--market-accent) 80%, var(--market-text));
  box-shadow: none;
}
.dsh-invest-market-signal-source, .dsh-invest-market-signal-readout time {
  font-size: 11px;
  color: var(--market-text-soft);
  text-align: end;
  overflow-wrap: anywhere;
}
.dsh-invest-market-signal-source { max-width: 55%; }
.dsh-invest-market-signal-readout span::before {
  content: "";
  display: inline-block;
  width: 9px;
  height: 3px;
  border-radius: 3px;
  vertical-align: middle;
  margin-inline-end: 4px;
  background: var(--market-accent);
}
.dsh-invest-market-signal-readout span + span::before { background: var(--market-warn); }
.dsh-invest-market-signal-readout b { font-size: 15px; font-weight: 600; color: var(--market-text); }
.dsh-invest-market-signal-readout span:first-child b { font-size: 18px; letter-spacing: -.02em; }
.dsh-invest-market-signal-readout small { font-size: 11px; }
.dsh-invest-market-signal-readout time { margin-inline-start: auto; }
.dsh-invest-market-signal [data-tone=up] { color: var(--market-up); }
.dsh-invest-market-signal [data-tone=down] { color: var(--market-down); }
.dsh-invest-market-signal-plot { color: var(--market-text-soft); font-size: 11px; padding-top: 7px; }
.dsh-invest-market-signal-frame { position: relative; height: clamp(150px, 42cqi, 205px); }
.dsh-invest-market-signal-frame svg {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: pan-y;
  cursor: crosshair;
  overflow: visible;
}
.dsh-invest-market-signal-plot path[stroke] { fill: none; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
.dsh-invest-market-signal-tick, .dsh-invest-market-signal-dates {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.dsh-invest-market-signal-tick {
  position: absolute;
  inset-inline: 3px;
  transform: translateY(-50%);
  pointer-events: none;
}
.dsh-invest-market-signal-tick span {
  padding: 0 2px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--market-sheet) 78%, transparent);
  text-shadow: 0 0 2px var(--market-sheet);
}
.dsh-invest-market-signal-frame i {
  position: absolute;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--market-accent);
  transform: translate(-50%, -50%);
  box-shadow: 0 0 0 2px var(--market-sheet);
  pointer-events: none;
}
.dsh-invest-market-signal-dates { margin-top: 12px; }
.dsh-invest-market-signal .dsh-invest-market-hint {
  padding: 7px 9px;
  border-radius: 7px;
  background: var(--market-card);
  margin: 0;
  line-height: 1.55;
  color: var(--market-text-soft);
  font-size: 12px;
}
.dsh-invest-market-signal-options button:focus-visible,
.dsh-invest-market-signal-plot svg:focus-visible { outline: 2px solid var(--market-accent); outline-offset: 2px; }
@media (hover: hover) {
  .dsh-invest-market-signal-options button:hover { background: var(--market-hover); }
}
@media (pointer: coarse) {
  .dsh-invest-market-signal-options button { min-height: 38px; }
}
`;
