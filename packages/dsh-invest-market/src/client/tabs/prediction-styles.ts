export const PREDICTION_CSS = `
.dsh-invest-market-topic-shelf {
  order: -1;
  min-width: 0;
  color: var(--market-text);
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-topic-shelf .dsh-invest-market-depth-title { margin-bottom: 9px; }
.dsh-invest-market-topic-shelf [role=status] { font-size: 12px; color: var(--market-text-soft); }
.dsh-invest-market-topic-grid {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(54px, max-content);
  gap: 6px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scroll-snap-type: x proximity;
  scrollbar-width: thin;
}
.dsh-invest-market-topic-grid button {
  --tint: color-mix(in srgb, var(--topic) 13%, var(--market-card));
  display: grid;
  place-content: center;
  place-items: center;
  gap: 1px;
  scroll-snap-align: start;
  padding: 2px 3px 3px;
  border: 1px solid color-mix(in srgb, var(--topic) 25%, transparent);
  border-radius: 10px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--topic) 29%, var(--market-card)), var(--tint) 80%);
  color: var(--market-text);
  font: inherit;
  font-size: 12px;
  line-height: 1.3;
  font-weight: 500;
  cursor: pointer;
}
.dsh-invest-market-topic-grid svg {
  width: 43px;
  height: 36px;
  color: var(--topic);
}
.dsh-invest-market-topic-grid [aria-pressed=true] {
  --tint: color-mix(in srgb, var(--topic) 27%, var(--market-card));
  border-color: var(--topic);
  box-shadow: inset 0 0 0 1.5px var(--topic);
}
.dsh-invest-market-topic-grid button:focus-visible { outline: 2px solid var(--market-accent); outline-offset: -3px; }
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
@container (min-width: 1380px) {
  .dsh-invest-market-topic-shelf {
    display: grid;
    grid-template-columns: fit-content(245px) minmax(0, 1fr);
    align-items: center;
    gap: 14px;
  }
  .dsh-invest-market-topic-shelf .dsh-invest-market-depth-title {
    flex-direction: column;
    align-items: flex-start;
    margin-bottom: 0;
  }
}
@media (hover: hover) {
  .dsh-invest-market-topic-grid button:hover { border-color: var(--topic); }
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .dsh-invest-market-topic-grid svg { transition: transform .22s ease-out; }
  .dsh-invest-market-topic-grid button:hover svg { transform: translateY(-1px) rotate(-4deg); }
}

.dsh-invest-market-venue {
  padding: 14px;
  width: 100%;
  max-width: 1320px;
  box-sizing: border-box;
  margin-inline: auto;
}
.dsh-invest-market-pulse-grid {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 290px), 1fr));
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-pulse-grid:empty { display: none; }
.dsh-invest-market-pulse-grid .dsh-invest-market-section {
  padding: 12px;
  border: 1px solid var(--market-border);
  border-radius: 10px;
  background: var(--market-card);
}
.dsh-invest-market-pulse-grid .dsh-invest-market-section-head { flex-wrap: wrap; }
.dsh-invest-market-pulse-grid .dsh-invest-market-section-title { font-size: 13px; }
.dsh-invest-market-pulse-grid .dsh-invest-market-section > small {
  font-size: 12px;
  line-height: 1.4;
  color: var(--market-text-soft);
}
.dsh-invest-market-metric {
  display: grid;
  gap: 3px;
  padding-block: 6px;
  font-size: 12px;
  color: var(--market-text-soft);
}
.dsh-invest-market-metric strong {
  color: var(--market-text);
  font-size: 26px;
  line-height: 1.1;
  font-weight: 600;
}
.dsh-invest-market-balance {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  font-size: 12px;
  gap: 5px 10px;
}
.dsh-invest-market-balance b { font-size: 13px; }
.dsh-invest-market-ratio {
  display: flex;
  background: var(--market-sheet);
  border-radius: 4px;
  height: 7px;
  overflow: hidden;
}
.dsh-invest-market-ratio i { background: currentColor; }
.dsh-invest-market-pulse-grid [data-side="rise"] { color: color-mix(in srgb, var(--market-up) 80%, var(--market-text)); }
.dsh-invest-market-pulse-grid [data-side="fall"] { color: color-mix(in srgb, var(--market-down) 75%, var(--market-text)); }
.dsh-invest-market-pulse-grid [data-side="flat"] { color: var(--market-text-soft); }
.dsh-invest-market-topic-volume {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 145px), 1fr));
  gap: 6px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-topic-volume button {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  border: 1px solid var(--market-border);
  border-radius: 7px;
  background: var(--market-card);
  padding: 7px;
  font: inherit;
  font-size: 12px;
  color: inherit;
  cursor: pointer;
  text-align: start;
}
.dsh-invest-market-topic-volume button[aria-pressed=true] { border-color: var(--topic); }
.dsh-invest-market-topic-volume b { text-align: end; }
.dsh-invest-market-topic-volume span { grid-column: 1 / -1; grid-row: 2; background: var(--market-sheet); }
.dsh-invest-market-topic-volume i {
  display: block;
  background: var(--topic);
  height: 5px;
  border-radius: 2px;
}
.dsh-invest-market-page .dsh-invest-market-chip[data-venue] {
  min-height: 32px;
  padding-inline: 8px;
  font-size: 12px;
  color: var(--market-accent);
}
.dsh-invest-market-preview { display: grid; }
.dsh-invest-market-preview .dsh-invest-market-outcome {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  padding: 8px 2px;
  border-radius: 0;
  overflow-wrap: anywhere;
  gap: 3px 8px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-preview .dsh-invest-market-outcome + button { border-top: 1px solid var(--market-border); }
.dsh-invest-market-preview .dsh-invest-market-outcome > span:first-child {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.4;
}
.dsh-invest-market-preview .dsh-invest-market-topic-tag { margin: 0; }
.dsh-invest-market-preview small { text-align: end; }
.dsh-invest-market-topic-volume button:focus-visible { outline: 2px solid var(--market-accent); }
@media (hover: hover) {
  .dsh-invest-market-topic-volume button:hover { background: var(--market-card-hover); }
}
@media (pointer: coarse) {
  .dsh-invest-market-page .dsh-invest-market-chip[data-venue] { min-height: 42px; }
}
@container (min-width: 602px) and (max-width: 891px) {
  .dsh-invest-market-pulse-grid [data-section="prediction-moves"] { grid-column: 1 / -1; order: 1; }
  .dsh-invest-market-pulse-grid .dsh-invest-market-preview { grid-template-columns: repeat(3, minmax(0,1fr)); gap: 12px; }
  .dsh-invest-market-pulse-grid .dsh-invest-market-preview .dsh-invest-market-outcome + button { border: none; }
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
