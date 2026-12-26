export const PREDICTION_CSS = `
.dsh-invest-market-topic-shelf {
  order: -1;
  min-width: 0;
  container: topics / inline-size;
  color: var(--market-text);
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-topic-shelf .dsh-invest-market-depth-title { margin-bottom: 9px; }
.dsh-invest-market-topic-shelf [role=status] { font-size: 12px; color: var(--market-text-soft); }
.dsh-invest-market-topic-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.dsh-invest-market-topic-grid button {
  --tint: color-mix(in srgb, var(--topic) 16%, var(--market-card));
  position: relative;
  isolation: isolate;
  overflow: hidden;
  display: grid;
  justify-items: start;
  align-content: center;
  gap: 4px;
  border: 1px solid color-mix(in srgb, var(--topic) 25%, transparent);
  border-radius: 13px;
  background: linear-gradient(112deg, var(--tint) 30%, color-mix(in srgb, var(--topic) 37%, var(--market-card)));
  color: var(--market-text);
  padding: 10px 6px 10px 12px;
  min-height: 78px;
  text-align: start;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.dsh-invest-market-topic-grid strong { font-size: 21px; font-weight: 600; line-height: 1.1; }
.dsh-invest-market-topic-grid svg {
  pointer-events: none;
  position: absolute;
  z-index: -1;
  bottom: 0;
  right: 0;
  width: min(56%, 104px);
  height: auto;
  max-height: 100%;
  color: var(--topic);
}
.dsh-invest-market-topic-grid [aria-pressed=true] {
  --tint: color-mix(in srgb, var(--topic) 27%, var(--market-card));
  border-color: var(--topic);
  box-shadow: inset 0 0 0 1.5px var(--topic);
}
.dsh-invest-market-topic-grid button:focus-visible { outline: 2px solid var(--market-accent); outline-offset: 2px; }
.dsh-invest-market-topic-tag {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 5px;
  font-size: 11px;
  color: var(--market-text-soft);
  margin-bottom: -5px;
}
.dsh-invest-market-topic-tag::before {
  content: '';
  width: 9px;
  height: 9px;
  background: var(--topic);
  border-radius: 3px;
}
.dsh-invest-market-page [data-topic="all"] { --topic: #8185ea; }
.dsh-invest-market-page [data-topic="sports"] { --topic: #28ae83; }
.dsh-invest-market-page [data-topic="world"] { --topic: #469edd; }
.dsh-invest-market-page [data-topic="politics"] { --topic: #ec8066; }
.dsh-invest-market-page [data-topic="finance"] { --topic: #229fac; }
.dsh-invest-market-page [data-topic="science"] { --topic: #9664dc; }
.dsh-invest-market-page [data-topic="culture"] { --topic: #db6099; }
.dsh-invest-market-page [data-topic="crypto"] { --topic: #ef9e22; }
.dsh-invest-market-page [data-topic="weather"] { --topic: #55b8cb; }
.dsh-invest-market-page [data-topic="other"] { --topic: #8897ab; }
@container (min-width: 1300px) {
  .dsh-invest-market-topic-shelf { flex: 0 0 100%; }
}
@container topics (max-width: 599px) {
  .dsh-invest-market-topic-grid button:where(:last-child:nth-child(odd)) { grid-column: 1 / -1; }
}
@container topics (min-width: 340px) and (max-width: 599px) {
  .dsh-invest-market-topic-grid:has(> :nth-child(9):last-child) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .dsh-invest-market-topic-grid:has(> :nth-child(9):last-child) button {
    grid-column: auto;
    padding-inline-start: 9px;
    min-height: 72px;
    align-content: space-between;
  }
  .dsh-invest-market-topic-grid:has(> :nth-child(9):last-child) svg { width: 54%; }
}
@container topics (min-width: 600px) and (max-width: 1159px) {
  .dsh-invest-market-topic-grid:has(> :nth-child(3n):last-child) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@container topics (min-width: 600px) {
  .dsh-invest-market-topic-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .dsh-invest-market-topic-grid button { min-height: 88px; }
}
@container topics (min-width: 1160px) {
  .dsh-invest-market-topic-grid { grid-template-columns: repeat(auto-fit, minmax(138px, 1fr)); }
}
@container topics (min-width: 1160px) and (max-width: 1451px) {
  .dsh-invest-market-topic-grid:has(> :nth-child(10)) { grid-template-columns: repeat(5, minmax(0, 1fr)); }
}
@container topics (min-width: 1160px) and (max-width: 1305px) {
  .dsh-invest-market-topic-grid:has(> :nth-child(9):last-child) { grid-template-columns: repeat(9, minmax(0, 1fr)); }
}
@media (hover: hover) {
  .dsh-invest-market-topic-grid button:hover { border-color: var(--topic); }
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .dsh-invest-market-topic-grid svg { transition: transform .22s ease-out; }
  .dsh-invest-market-topic-grid button:hover svg { transform: translate(-3px,-2px) rotate(-4deg); }
}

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
