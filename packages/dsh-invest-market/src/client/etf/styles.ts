/** 只在 ETF 看板内建立容器，宿主侧栏和整页共用。 */
export const ETF_FLOW_CSS = `
.dsh-invest-market-flow {
  container: etf-flow / inline-size;
  min-width: 0;
  padding: 14px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  border: 1px solid var(--market-sheet-stroke);
  background: var(--market-sheet);
  border-radius: 14px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-flow button, .dsh-invest-market-flow input {
  color: inherit;
  font: inherit;
}
.dsh-invest-market-flow button {
  border: none;
  background: none;
  border-radius: 7px;
  padding: 5px 9px;
  cursor: pointer;
  font-size: 12px;
}
.dsh-invest-market-flow button:disabled { cursor: default; }
.dsh-invest-market-flow button:focus-visible, .dsh-invest-market-flow input:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -2px;
}
.dsh-invest-market-flow [data-tone="up"] { color: color-mix(in srgb, var(--market-up) 78%, var(--market-text)); }
.dsh-invest-market-flow [data-tone="down"] { color: color-mix(in srgb, var(--market-down) 72%, var(--market-text)); }
.dsh-invest-market-flow [data-tone="accent"] { color: var(--market-accent); }
.dsh-invest-market-flow [data-tone="flat"] { color: var(--market-text-soft); }
.dsh-invest-market-flow summary { cursor: pointer; }
.dsh-invest-market-flow .etf-sub, .dsh-invest-market-flow small {
  color: var(--market-text-soft);
  font-size: 12px;
}
.dsh-invest-market-flow .etf-alert { color: var(--market-warn); font-size: 12px; }
.dsh-invest-market-flow .etf-tools, .dsh-invest-market-flow .etf-pages, .dsh-invest-market-flow .etf-choice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.dsh-invest-market-flow .etf-tools > :first-child { margin-inline-end: auto; }
.dsh-invest-market-flow .etf-tools > button, .dsh-invest-market-flow .etf-pages button {
  color: var(--market-text-soft);
  border: 1px solid var(--market-border);
}
.dsh-invest-market-flow .etf-tools .etf-link { color: var(--market-accent); }
.dsh-invest-market-flow .etf-tools button:disabled, .dsh-invest-market-flow .etf-pages button:disabled { opacity: .55; }
.dsh-invest-market-flow .etf-choice {
  border-radius: 9px;
  background: var(--market-card);
  padding: 2px;
  gap: 2px;
  color: var(--market-text-soft);
}
.dsh-invest-market-flow .etf-tools button[aria-pressed="true"] {
  background: var(--market-accent-bg);
  color: var(--market-accent);
  font-weight: 600;
}
.dsh-invest-market-flow input[type=search] {
  flex: 1 1 150px;
  max-width: 260px;
  min-width: 0;
  background: var(--market-card);
  border-radius: 8px;
  border: 1px solid var(--market-border);
  padding: 6px 10px;
}
.dsh-invest-market-flow .etf-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: 12px;
  padding-block: 12px;
  border-block: 1px solid var(--market-border);
}
.dsh-invest-market-flow .etf-metrics > div { display: grid; gap: 3px; }
.dsh-invest-market-flow .etf-metrics > div > span { color: var(--market-text-soft); font-size: 12px; }
.dsh-invest-market-flow .etf-metrics b { font-size: clamp(18px, 4cqi, 26px); font-weight: 600; line-height: 1.3; }
.dsh-invest-market-flow .etf-split { display: flex; height: 5px; align-self: center; border-radius: 4px; overflow: hidden; }
.dsh-invest-market-flow .etf-split i { background: var(--market-up); }
.dsh-invest-market-flow .etf-split i + i { background: var(--market-down); }
.dsh-invest-market-flow .etf-heat {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 138px), 1fr));
  gap: 6px;
}
@container etf-flow (min-width: 860px) {
  .dsh-invest-market-flow .etf-heat[data-count="11"],
  .dsh-invest-market-flow .etf-heat[data-count="12"] { grid-template-columns: repeat(6, minmax(0, 1fr)); }
}
.dsh-invest-market-flow .etf-heat button {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  text-align: left;
  grid-template-rows: 1fr auto;
  align-items: baseline;
  gap: 4px;
  padding: 9px 10px;
  overflow: hidden;
  background: var(--market-card);
  border-radius: 9px;
}
.dsh-invest-market-flow .etf-heat button[aria-pressed=true] { box-shadow: inset 0 0 0 2px currentColor; }
.dsh-invest-market-flow .etf-heat button span, .dsh-invest-market-flow .etf-heat button b {
  grid-column: 1 / -1;
  overflow-wrap: anywhere;
}
.dsh-invest-market-flow .etf-heat button span { color: var(--market-text); font-weight: 500; padding-right: 45px; }
.dsh-invest-market-flow .etf-heat button small { position: absolute; right: 8px; top: 10px; font-size: 10px; }
.dsh-invest-market-flow .etf-heat button b { font-size: 16px; font-weight: 600; }
.dsh-invest-market-flow .etf-heat i { position: absolute; inset: 0; background: currentColor; }
.dsh-invest-market-flow .etf-heat i:last-child { top: auto; height: 3px; transform-origin: left; }
.dsh-invest-market-flow .etf-detail, .dsh-invest-market-flow .etf-trend { display: grid; gap: 8px; min-width: 0; }
.dsh-invest-market-flow .etf-trend { border-block: 1px solid var(--market-border); padding-block: 12px; }
.dsh-invest-market-flow .etf-progress { height: 3px; border-radius: 2px; overflow: hidden; background: var(--market-border); }
.dsh-invest-market-flow .etf-progress i { display: block; height: 100%; background: var(--market-accent); transform-origin: left; }
.dsh-invest-market-flow .etf-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  color: var(--market-text-soft);
  gap: 4px;
  font-size: 12px;
}
.dsh-invest-market-flow .etf-legend > span { margin-right: 4px; }
.dsh-invest-market-flow .etf-legend button { padding: 4px 7px; line-height: 16px; background: var(--market-card); }
.dsh-invest-market-flow .etf-legend button:disabled { opacity: .45; }
.dsh-invest-market-flow .etf-legend button[aria-pressed=false] { color: var(--market-text-soft); }
.dsh-invest-market-flow .etf-legend button[aria-pressed=true] {
  background: color-mix(in srgb, currentColor 9%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 45%, transparent);
  font-weight: 600;
}
.dsh-invest-market-flow .etf-legend i, .dsh-invest-market-flow .etf-ends i, .dsh-invest-market-flow .etf-tip i, .dsh-invest-market-flow .etf-values i {
  display: inline-block;
  width: 12px;
  border-top: 2px solid;
  vertical-align: middle;
  margin-right: 4px;
}
.dsh-invest-market-flow .etf-prices i, .dsh-invest-market-flow i[data-dashed=true] { border-top-style: dashed; }
.dsh-invest-market-flow .etf-chart {
  --end-pad: 154px;
  --axis-pad: 0px;
  position: relative;
  margin: 10px 0 25px;
  color: var(--market-text-soft);
  font-size: 11px;
}
.dsh-invest-market-flow .etf-chart[data-price=true] { --axis-pad: 39px; }
.dsh-invest-market-flow .etf-trend output { font-weight: 600; font-size: 13px; }
.dsh-invest-market-flow .etf-plot {
  position: relative;
  margin: 0 calc(var(--axis-pad) + var(--end-pad)) 0 46px;
  touch-action: pan-y;
  cursor: crosshair;
  user-select: none;
}
.dsh-invest-market-flow .etf-plot:focus-visible { outline: 2px solid var(--market-accent); }
.dsh-invest-market-flow .etf-plot svg { position: absolute; inset: 0; width: 100%; height: 100%; fill: none; }
.dsh-invest-market-flow .etf-plot path { vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
.dsh-invest-market-flow .etf-gridline { position: absolute; width: 100%; border-top: 1px dashed var(--market-border); }
.dsh-invest-market-flow .etf-gridline span { position: absolute; right: calc(100% + 6px); transform: translateY(-50%); }
.dsh-invest-market-flow .etf-scale { position: absolute; left: calc(100% + 5px); transform: translateY(-50%); color: #9672cf; }
.dsh-invest-market-flow .etf-dates { position: absolute; top: calc(100% + 6px); display: flex; justify-content: space-between; width: 100%; white-space: nowrap; }
.dsh-invest-market-flow .etf-level { position: absolute; width: 100%; border-top: 1px dotted; opacity: .6; }
.dsh-invest-market-flow .etf-pinned {
  padding: 8px 10px;
  border: 1px solid var(--market-border);
  border-radius: 9px;
  background: var(--market-card);
  font-size: 12px;
}
.dsh-invest-market-flow .etf-values {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 164px), 1fr));
  gap: 3px 16px;
  margin-top: 5px;
  line-height: 21px;
}
.dsh-invest-market-flow .etf-guide { position: absolute; height: 100%; border-left: 1px dashed var(--market-text-soft); }
.dsh-invest-market-flow .etf-plot i {
  position: absolute;
  width: 6px;
  height: 6px;
  background: currentColor;
  border: 1px solid var(--dsw-alias-bg-base, Canvas);
  border-radius: 50%;
  transform: translate(-50%, -50%);
}
.dsh-invest-market-flow .etf-plot i[data-highlight=true] { box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 24%, transparent); }
.dsh-invest-market-flow .etf-ends { position: absolute; right: 0; top: 0; width: var(--end-pad); height: 100%; }
.dsh-invest-market-flow .etf-ends svg { width: 15px; height: 100%; overflow: visible; }
.dsh-invest-market-flow .etf-ends button {
  position: absolute;
  left: 16px;
  padding: 0 2px;
  min-height: 0;
  line-height: 18px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  transform: translateY(-50%);
}
.dsh-invest-market-flow .etf-tip {
  position: absolute;
  pointer-events: none;
  top: 0;
  padding: 7px 10px;
  border: 1px solid var(--market-border);
  background: var(--dsw-alias-bg-base, Canvas);
  color: var(--market-text);
  border-radius: 8px;
  box-shadow: 0 4px 18px #0002;
  line-height: 17px;
}
.dsh-invest-market-flow .etf-tip[data-side=left] { left: 0; }
.dsh-invest-market-flow .etf-tip[data-side=right] { right: 0; }
.dsh-invest-market-flow .etf-tip div, .dsh-invest-market-flow .etf-values div { display: flex; align-items: center; }
.dsh-invest-market-flow .etf-tip div b, .dsh-invest-market-flow .etf-values div b { margin-left: auto; padding-left: 10px; }
.dsh-invest-market-flow .etf-tip div[data-highlight=true], .dsh-invest-market-flow .etf-values div[data-highlight=true] { background: color-mix(in srgb, currentColor 12%, transparent); }
@container etf-flow (max-width: 495px) {
  .dsh-invest-market-flow .etf-chart { --end-pad: 4px; }
  .dsh-invest-market-flow .etf-tip { font-size: 10px; padding: 6px; }
  .dsh-invest-market-flow .etf-ends { display: none; }
  .dsh-invest-market-flow .etf-dates span:nth-child(2):not(:last-child) { display: none; }
}
.dsh-invest-market-flow .etf-scroll { overflow-x: auto; overscroll-behavior-x: contain; }
.dsh-invest-market-flow table { color: var(--market-text); width: 100%; border-collapse: separate; border-spacing: 0; font-size: 12px; }
.dsh-invest-market-flow th, .dsh-invest-market-flow td {
  text-align: right;
  border-bottom: 1px solid var(--market-border);
  padding: 7px;
  white-space: nowrap;
  font-weight: 500;
}
.dsh-invest-market-flow th:first-child {
  text-align: left;
  position: sticky;
  left: 0;
  padding-left: 0;
  width: 30%;
  min-width: 112px;
  max-width: 200px;
  white-space: normal;
  overflow-wrap: anywhere;
  background: var(--dsw-alias-bg-base, Canvas);
}
.dsh-invest-market-flow th button { text-align: inherit; padding: 0; width: 100%; }
.dsh-invest-market-flow th button .etf-sub, .dsh-invest-market-flow td .etf-sub { display: block; font-size: 11px; font-weight: 400; }
.dsh-invest-market-flow thead th { color: var(--market-text-soft); }
.dsh-invest-market-flow th[aria-sort=ascending], .dsh-invest-market-flow th[aria-sort=descending] { color: var(--market-accent); }
.dsh-invest-market-flow tr[data-open=true] { cursor: pointer; }
.dsh-invest-market-flow .etf-pages { justify-content: center; gap: 16px; }
@media (hover: hover) {
  .dsh-invest-market-flow button:enabled:hover, .dsh-invest-market-flow tr[data-open=true]:hover { background-color: var(--market-hover); }
  .dsh-invest-market-flow .etf-heat button:hover { box-shadow: inset 0 0 0 1px currentColor; }
  .dsh-invest-market-flow tr[data-open=true]:hover th button { color: var(--market-accent); }
}
@media (pointer: coarse) {
  .dsh-invest-market-flow input[type=search] { font-size: 16px; }
  .dsh-invest-market-flow button { min-height: 40px; }
}
@media (prefers-reduced-motion: no-preference) {
  .dsh-invest-market-flow button, .dsh-invest-market-flow .etf-heat i { transition: background-color .16s, box-shadow .16s, opacity .22s, transform .24s ease-out; }
  .dsh-invest-market-flow button:enabled:active { transform: scale(.97); }
  .dsh-invest-market-flow .etf-progress i { transition: transform .4s ease-out; }
  .dsh-invest-market-flow .etf-split i { transition: flex-grow .24s; }
  .dsh-invest-market-flow .etf-heat button, .dsh-invest-market-flow tbody { animation: etf-reveal .22s ease-out; }
  .dsh-invest-market-flow .etf-plot g { transition: opacity .15s; }
  .dsh-invest-market-flow .etf-overlay, .dsh-invest-market-flow .etf-tip { animation: etf-reveal .14s ease-out; }
  .dsh-invest-market-flow .etf-line { animation: etf-trace .55s ease-out; }
  .dsh-invest-market-etf-lane[data-active=true] .dsh-invest-market-etf-rows { animation: etf-reveal .18s ease-out; }
  .dsh-invest-market-etf-breadth > span { transition: flex-grow .25s; }
}
@keyframes etf-reveal { from { opacity: 0; transform: translateY(3px); } }
@keyframes etf-trace { from { stroke-dasharray: 1; stroke-dashoffset: 1; } to { stroke-dasharray: 1; stroke-dashoffset: 0; } }
@container etf-flow (max-width: 510px) {
  .dsh-invest-market-flow .etf-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-market-flow .etf-metrics > div:nth-child(3) {
    grid-column: 1 / -1;
    grid-template-columns: auto auto 1fr;
    align-items: center;
    gap: 10px;
  }
  .dsh-invest-market-flow .etf-heat { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-market-flow .etf-heat button { padding: 7px 8px; }
  .dsh-invest-market-flow .etf-heat button small { top: 8px; }
  .dsh-invest-market-flow input[type=search] { max-width: none; }
}
`;
