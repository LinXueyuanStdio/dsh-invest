export const PREDICTION_CSS = `
.dsh-invest-market-prediction-tools,
.dsh-invest-market-prediction-card footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 10px;
  font-size: 11px;
  color: var(--market-text-soft);
}

.dsh-invest-market-prediction-tools .dsh-invest-market-segments {
  flex-wrap: wrap;
}

.dsh-invest-market-prediction-tools .dsh-invest-market-segment {
  padding: 6px 10px;
}

.dsh-invest-market-prediction-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.dsh-invest-market-prediction-grid:has([aria-expanded='true']) {
  align-items: start;
}

.dsh-invest-market-prediction-card {
  background: var(--market-sheet);
  border: 1px solid var(--market-sheet-stroke);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  gap: 10px;
}

.dsh-invest-market-prediction-card h4 {
  font-size: 14px;
  line-height: 1.45;
  font-weight: 600;
  margin: 0;
}

.dsh-invest-market-outcomes {
  display: grid;
  gap: 5px;
  margin-top: auto;
}

.dsh-invest-market-outcome {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 8px;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  padding: 7px 9px;
  min-height: 34px;
  border: none;
  border-radius: 7px;
  background: var(--market-card);
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.dsh-invest-market-outcome:disabled {
  cursor: default;
  opacity: 1;
}

.dsh-invest-market-outcome strong {
  font-size: 14px;
  font-weight: 600;
  margin-inline-start: auto;
}

.dsh-invest-market-outcome small {
  font-size: 11px;
  color: var(--market-text-soft);
}

.dsh-invest-market-outcome small.is-up { color: color-mix(in srgb, var(--market-up) 66%, var(--market-text)); }
.dsh-invest-market-outcome small.is-down { color: color-mix(in srgb, var(--market-down) 60%, var(--market-text)); }

.dsh-invest-market-probability {
  position: absolute;
  inset: 0;
  background: var(--market-accent-bg);
  box-shadow: inset 0 -2px var(--market-accent);
  transform-origin: left;
  z-index: -1;
}

.dsh-invest-market-outcome:nth-child(even) .dsh-invest-market-probability {
  background: color-mix(in srgb, var(--market-text-soft) 10%, transparent);
  box-shadow: inset 0 -2px var(--market-muted);
}

.dsh-invest-market-outcome:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

.dsh-invest-market-prediction-actions .dsh-invest-market-text-button,
.dsh-invest-market-outcomes .dsh-invest-market-text-button {
  margin: 0;
  min-height: 30px;
  padding-inline: 12px;
  font-size: 12px;
  color: var(--market-text-soft);
  border-color: transparent;
}

@media (pointer: coarse) {
  .dsh-invest-market-prediction-actions .dsh-invest-market-text-button,
  .dsh-invest-market-outcomes .dsh-invest-market-text-button,
  .dsh-invest-market-prediction-tools .dsh-invest-market-segment,
  .dsh-invest-market-outcome {
    min-height: 42px;
  }
}

.dsh-invest-market-prediction-actions {
  display: flex;
  justify-content: center;
  gap: 12px;
}

@media (hover: hover) {
  .dsh-invest-market-outcome:enabled:hover { background: var(--market-card-hover); }
}

@media (prefers-reduced-motion: no-preference) {
  .dsh-invest-market-prediction-card {
    animation: dsh-invest-prediction-enter 180ms ease-out backwards;
  }
  .dsh-invest-market-prediction-card:nth-child(2) { animation-delay: 35ms; }
  .dsh-invest-market-prediction-card:nth-child(3) { animation-delay: 70ms; }
  .dsh-invest-market-probability { transition: transform 320ms ease-out; }
  .dsh-invest-market-outcome { transition: background-color 140ms ease-out; }
  .dsh-invest-market-outcome:enabled:active { transform: scale(.99); }
}

@keyframes dsh-invest-prediction-enter {
  from { opacity: 0; transform: translateY(4px); }
}

@container (max-width: 850px) {
  .dsh-invest-market-prediction-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-market-prediction-card:last-child:nth-child(odd) { grid-column: 1 / -1; }
}

@container (max-width: 590px) {
  .dsh-invest-market-prediction-grid { grid-template-columns: minmax(0, 1fr); }
}
`;
