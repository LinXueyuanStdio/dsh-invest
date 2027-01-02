export const LENS_CSS = `
.dsh-invest-market-lens {
  container: market-lens / inline-size;
  grid-column: 1 / -1;
  min-width: 0;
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
.dsh-invest-market-lens[data-market="gold"] { --art-color: #c38b24; }
.dsh-invest-market-feature {
  --illustration: var(--art-color, var(--market-accent));
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 16px;
  min-height: 36px;
  background: linear-gradient(100deg, color-mix(in srgb, var(--illustration) 5%, transparent),
    color-mix(in srgb, var(--illustration) 13%, transparent));
  padding: 2px min(20%, 90px) 2px 10px;
  border-radius: 8px;
}
.dsh-invest-market-feature b { font-size: 14px; font-weight: 500; color: var(--market-text); }
.dsh-invest-market-art {
  position: absolute;
  right: 4px;
  bottom: 0;
  width: min(20%, 82px);
  height: 100%;
  color: var(--illustration);
  opacity: .7;
  pointer-events: none;
  z-index: -1;
}
.dsh-invest-market-lane,
.dsh-invest-market-lens-toggle {
  font: inherit;
  font-size: 12px;
  color: var(--market-accent);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 6px;
  padding: 2px 6px;
  min-height: 30px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.dsh-invest-market-feature .dsh-invest-market-lens-toggle { margin-inline-start: auto; }
.dsh-invest-market-lane {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 12px;
  color: var(--market-text-soft);
  text-align: start;
  padding-inline: 2px;
}
.dsh-invest-market-lane b { font-weight: 500; }
.dsh-invest-market-lane [data-tone="up"] { color: var(--market-up); }
.dsh-invest-market-lane [data-tone="down"] { color: var(--market-down); }
.dsh-invest-market-lane > span:last-child { margin-inline-start: auto; color: var(--market-accent); }
.dsh-invest-market-lane:disabled > span:last-child { display: none; }
.dsh-invest-market-lane:disabled,
.dsh-invest-market-lens-toggle:disabled { cursor: default; opacity: .6; }
.dsh-invest-market-lane:focus-visible,
.dsh-invest-market-lens-toggle:focus-visible { outline: 2px solid var(--market-accent); outline-offset: -2px; }
@media (hover: hover) {
  .dsh-invest-market-lane:enabled:hover,
  .dsh-invest-market-lens-toggle:enabled:hover { background: var(--market-hover); }
}
@media (pointer: coarse) {
  .dsh-invest-market-lane,
  .dsh-invest-market-lens-toggle { min-height: 40px; }
}
.dsh-invest-market-lane[aria-pressed=true],
.dsh-invest-market-lens-toggle[aria-pressed=true] {
  background: var(--market-accent-bg);
  color: var(--market-accent);
}
.dsh-invest-market-index-range {
  display: flex;
  gap: 2px 6px;
  flex-wrap: wrap;
  justify-content: space-around;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: var(--market-text-soft);
}
.dsh-invest-market-index-range > span { white-space: nowrap; }
.dsh-invest-market-quote-position { grid-column: 1 / -1; color: var(--market-text-soft); font-size: 11px; }
.dsh-invest-market-rank-summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 10px;
  padding-block: 4px;
}
.dsh-invest-market-plot { display: grid; grid-template-columns: 1fr 1fr; align-items: center; gap: 8px; margin-top: 4px; }
.dsh-invest-market-plot > svg { width: 100%; height: 84px; }
.dsh-invest-market-plot > div { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; }
.dsh-invest-market-plot button { background: var(--market-card); color: var(--market-text-soft); padding-inline: 2px; }
.dsh-invest-market-plot button b { color: var(--market-text); font-size: 14px; }
@container market-lens (max-width: 320px) {
  .dsh-invest-market-plot { grid-template-columns: minmax(0, 1fr); }
}
@container market-lens (max-width: 440px) {
  .dsh-invest-market-feature { padding-inline: 6px; gap: 0 8px; }
  .dsh-invest-market-art { display: none; }
}
.dsh-invest-market-bands { display: flex; overflow-x: auto; gap: 4px; padding-block: 4px; }
.dsh-invest-market-bands > * {
  flex: 1 0 72px;
  min-width: 0;
  box-sizing: border-box;
  text-align: center;
  padding: 4px;
  color: var(--market-text-soft);
  font-size: 11px;
}
.dsh-invest-market-bands b { display: block; font-size: 14px; color: var(--market-text); }
.dsh-invest-market-bands [data-peak=true] { color: var(--market-accent); }
.dsh-invest-market-valuation-row dd { flex-wrap: wrap; }
.dsh-invest-market-percentile { position: relative; }
.dsh-invest-market-five-year { position: absolute; inset: 0; width: 100%; height: 100%; }
`;
