export const INSIGHT_CSS = `
.dsh-invest-market-reasons {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
  align-items: start;
  gap: 14px 22px;
  padding: 14px;
  border: 1px solid var(--market-border);
  border-radius: 12px;
  background: linear-gradient(125deg, var(--market-accent-bg), transparent 65%);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
}
.dsh-invest-market-reasons > div { min-width: 0; overflow-wrap: anywhere; }
.dsh-invest-market-reasons strong { display: block; font-size: 13px; margin-bottom: 6px; }
.dsh-invest-market-reasons button {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border-radius: 5px;
  padding: 4px;
}
.dsh-invest-market-reasons button:not(:disabled):hover { background: var(--market-hover); }
.dsh-invest-market-reasons button[aria-pressed='true'] {
  background: var(--market-accent-bg);
  box-shadow: inset 0 0 0 1px var(--market-accent);
}
.dsh-invest-market-reasons button:disabled { cursor: default; color: var(--market-text-soft); }
.dsh-invest-market-reasons small button,
.dsh-invest-market-reason-filter button { color: var(--market-accent); }
.dsh-invest-market-theme-bar {
  display: grid;
  grid-template-columns: 40% minmax(0, 1fr) 3ch;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  width: 100%;
  text-align: right;
}
.dsh-invest-market-theme-bar span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: left; }
.dsh-invest-market-reason-bins { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 2px; }
.dsh-invest-market-reason-bins button { padding-inline: 0; font-size: 11px; }
.dsh-invest-market-reason-bins svg { display: block; margin-block: 5px; border-bottom: 1px solid var(--market-divider); }
.dsh-invest-market-reasons b[data-direction='up'] { color: var(--market-up); }
.dsh-invest-market-reasons b[data-direction='down'] { color: var(--market-down); }
.dsh-invest-market-turnover-curve {
  display: grid;
  width: 100%;
  text-align: left;
  grid-template-columns: minmax(0, 1fr) 44%;
  gap: 12px;
  align-items: center;
}
.dsh-invest-market-turnover-curve svg { height: 88px; width: 100%; overflow: visible; }
.dsh-invest-market-turnover-curve b { display: block; font-size: 21px; font-weight: 500; }
.dsh-invest-market-reason-filter {
  grid-column: 1 / -1;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  border-top: 1px solid var(--market-border);
  padding-top: 8px;
}
.dsh-invest-market-reason-filter button { flex-shrink: 0; }
@media (pointer: coarse) {
  .dsh-invest-market-reasons button { min-height: 44px; }
}

.dsh-invest-market-insight,
.dsh-invest-market-interest {
  grid-column: 1 / -1;
  display: grid;
  min-width: 0;
  gap: 12px;
  align-items: center;
  padding: 14px;
  background: linear-gradient(115deg, var(--market-accent-bg), transparent 75%), var(--market-card);
  border: 1px solid var(--market-border);
  border-radius: 14px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 1.45;
  color: var(--market-text-soft);
}
.dsh-invest-market-readout { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px 12px; }
.dsh-invest-market-readout > span:first-child { flex-basis: 100%; }
.dsh-invest-market-readout b {
  color: var(--market-text);
  font-size: 21px;
  line-height: 1.25;
  font-weight: 500;
  letter-spacing: -.02em;
}
.dsh-invest-market-readout .dsh-invest-market-diff { color: var(--market-text); }
.dsh-invest-market-research dd[data-direction='up'],
.dsh-invest-market-readout b[data-direction='up'] { color: var(--market-up); }
.dsh-invest-market-research dd[data-direction='down'],
.dsh-invest-market-readout b[data-direction='down'] { color: var(--market-down); }
.dsh-invest-market-periods { display: flex; min-width: 0; align-items: flex-start; }
.dsh-invest-market-periods button { overflow-wrap: anywhere; }
.dsh-invest-market-periods button {
  min-width: 0;
  flex: 1;
  position: relative;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 11px;
  padding: 4px 0;
  cursor: pointer;
  border-radius: 6px;
}
.dsh-invest-market-periods button:nth-last-child(-n+2) { flex: 1.85; }
.dsh-invest-market-periods button:disabled { opacity: .6; cursor: default; }
.dsh-invest-market-periods button[aria-pressed='true'],
.dsh-invest-market-buckets button[aria-pressed='true'] {
  background: var(--market-accent-bg);
  color: var(--market-text);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--market-accent) 55%, transparent);
}
.dsh-invest-market-bars { display: block; height: 76px; margin-bottom: 6px; position: relative; }
.dsh-invest-market-bars::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  border-top: 1px solid var(--market-divider);
}
.dsh-invest-market-bars i {
  position: absolute;
  right: 52%;
  width: min(26%, 16px);
  border-radius: 2px;
  background: var(--market-accent);
}
.dsh-invest-market-bars i:nth-child(2) { left: 52%; background: var(--market-muted); }
.dsh-invest-market-research[data-research='returns'] .dsh-invest-market-readout > span::before {
  content: '';
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background: var(--market-muted);
  margin-right: 5px;
}
.dsh-invest-market-research[data-research='returns'] .dsh-invest-market-readout > span:first-child::before { background: var(--market-accent); }
.dsh-invest-market-research[data-research='returns'] .dsh-invest-market-readout > span.dsh-invest-market-diff::before { display: none; }
.dsh-invest-market-series,
.dsh-invest-market-interest-totals > div {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 8px;
  min-width: 0;
}
.dsh-invest-market-series .dsh-invest-market-chart { height: 76px; }
.dsh-invest-market-candles { width: 100%; height: 132px; display: block; }
.dsh-invest-market-candles [data-direction='up'] { color: var(--market-up); }
.dsh-invest-market-candles [data-direction='down'] { color: var(--market-down); }
@media (hover: hover) {
  .dsh-invest-market-candles g:hover { color: var(--market-accent); }
}
.dsh-invest-market-leaders { display: grid; gap: 6px; }
.dsh-invest-market-comparison { margin: 0; min-width: 0; font-variant-numeric: tabular-nums; }
.dsh-invest-market-leaders.dsh-invest-market-comparison > div { grid-template-columns: auto minmax(0, 1fr); }
.dsh-invest-market-comparison dt { text-align: left; }
.dsh-invest-market-comparison dd {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(74px, auto);
  align-items: center; gap: 8px; margin: 0; overflow-wrap: anywhere;
}
.dsh-invest-market-comparison dd > span { border-radius: 5px; background: var(--market-border); }
.dsh-invest-market-leaders > div {
  display: grid;
  grid-template-columns: minmax(80px, 1fr) 2fr 58px;
  align-items: center;
  gap: 8px;
  text-align: right;
}
.dsh-invest-market-leaders span:first-child { text-align: left; color: var(--market-text); overflow-wrap: anywhere; }
.dsh-invest-market-leaders span:nth-child(2) { border-radius: 5px; background: var(--market-border); }
.dsh-invest-market-leaders i { display: block; background: var(--market-accent); height: 7px; border-radius: 5px; }
.dsh-invest-market-interest { margin: 8px 0; gap: 7px; }
.dsh-invest-market-interest-totals b { font-weight: 500; color: var(--market-text); font-size: 15px; }
.dsh-invest-market-interest-totals > .dsh-invest-market-scale { align-items: stretch; }
.dsh-invest-market-interest-totals > .dsh-invest-market-scale,
.dsh-invest-market-scale { display: flex; gap: 0; height: 10px; border-radius: 8px; overflow: hidden; background: var(--market-border); }
.dsh-invest-market-scale i,
.dsh-invest-market-buckets button::before { background: var(--market-accent); }
.dsh-invest-market-scale i:nth-child(2),
.dsh-invest-market-buckets button:nth-child(2)::before { background: #9775dc; }
.dsh-invest-market-scale i:nth-child(3),
.dsh-invest-market-buckets button:nth-child(3)::before { background: #33a7a0; }
.dsh-invest-market-scale i:nth-child(4),
.dsh-invest-market-buckets button:nth-child(4)::before { background: var(--market-warn); }
.dsh-invest-market-scale i:nth-child(5),
.dsh-invest-market-buckets button:nth-child(5)::before { background: #db87ad; }
.dsh-invest-market-scale i:nth-child(7),
.dsh-invest-market-buckets button:nth-child(7)::before { background: #a79869; }
.dsh-invest-market-scale i:nth-child(8),
.dsh-invest-market-buckets button:nth-child(8)::before { background: #7785b5; }
.dsh-invest-market-scale i:nth-child(6),
.dsh-invest-market-buckets button:nth-child(6)::before { background: #89b0c3; }
.dsh-invest-market-buckets [data-direction='up'],
.dsh-invest-market-buckets [data-direction='up']::before { --bucket-color: var(--market-up); }
.dsh-invest-market-buckets [data-direction='down'],
.dsh-invest-market-buckets [data-direction='down']::before { --bucket-color: var(--market-down); }
.dsh-invest-market-buckets [data-direction='flat'] { --bucket-color: var(--market-warn); }
.dsh-invest-market-buckets [data-direction='missing'] { --bucket-color: var(--market-muted); }
.dsh-invest-market-buckets .dsh-invest-market-scale i[data-direction],
.dsh-invest-market-buckets button[data-direction]::before { background: var(--bucket-color); }
.dsh-invest-market-buckets [role='group'] { display: flex; gap: 3px; flex-wrap: wrap; margin-top: 7px; }
.dsh-invest-market-buckets button {
  background: transparent;
  color: inherit;
  border: none;
  font: inherit;
  padding: 6px 8px;
  cursor: pointer;
  border-radius: 8px;
}
.dsh-invest-market-buckets button:not(:last-child)::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 50%;
}
.dsh-invest-market-buckets b { font-weight: 500; color: var(--market-text); }
.dsh-invest-market-research[data-research='returns'] .dsh-invest-market-reading > div:last-child:nth-child(odd) {
  grid-column: 1 / -1;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  border-top: 1px solid var(--market-border);
  padding-top: 4px;
  gap: 4px;
}
.dsh-invest-market-research[data-research='returns'] .dsh-invest-market-reading > div:only-child { border: none; padding-top: 0; }
.dsh-invest-market-research[data-research='returns'] .dsh-invest-market-reading dd { font-size: 13px; }
.dsh-invest-market-research .dsh-invest-market-research-line small { text-wrap: pretty; }
.dsh-invest-market-research .dsh-invest-market-research-code { overflow-wrap: anywhere; }
.dsh-invest-market-interest-totals { display: grid; gap: 6px; min-width: 0; overflow-wrap: anywhere; }
.dsh-invest-market-mirror > div {
  display: grid;
  grid-template-columns: 52px 1fr 58px 1fr 52px;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.dsh-invest-market-mirror svg { min-width: 0; }
.dsh-invest-market-mirror span:last-child { text-align: right; }
.dsh-invest-market-mirror b { color: var(--market-text); font-weight: 500; text-align: center; font-size: 12px; }
.dsh-invest-market-timeline {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 9px;
  font-size: 11px;
  color: var(--market-text-soft);
}
.dsh-invest-market-timeline svg { color: var(--market-accent); width: 42%; max-width: 140px; flex-shrink: 0; }
.dsh-invest-market-timeline[data-near='true'] svg { color: var(--market-warn); }
.dsh-invest-market-allocation { display: flex; align-items: center; gap: 12px; }
.dsh-invest-market-allocation svg { width: 36%; max-width: 108px; flex-shrink: 0; }
.dsh-invest-market-allocation dl { flex: 1; margin: 0; font-size: 12px; }
.dsh-invest-market-allocation dl div { display: flex; justify-content: space-between; gap: 6px; padding-block: 3px; }
.dsh-invest-market-allocation dt { color: var(--market-text-soft); overflow-wrap: anywhere; }
.dsh-invest-market-allocation dd { margin: 0; font-variant-numeric: tabular-nums; }
.dsh-invest-market-allocation i { display: inline-block; width: 7px; height: 7px; border-radius: 2px; margin-right: 6px; }
@container (min-width: 700px) {
  .dsh-invest-market-interest { grid-template-columns: minmax(240px, 36%) minmax(0, 1fr); gap: 24px; }
  .dsh-invest-market-insight { grid-template-columns: minmax(190px, 28%) minmax(0, 1fr); gap: 22px; padding: 16px 20px; }
  .dsh-invest-market-readout b { flex-basis: 100%; font-size: 24px; }
  .dsh-invest-market-periods button { font-size: 12px; }
  .dsh-invest-market-bars { height: 95px; }
}
@media (pointer: coarse) {
  .dsh-invest-market-buckets button { min-height: 40px; }
}
@media (hover: hover) {
  .dsh-invest-market-insight button:not(:disabled):hover { background: var(--market-card-hover); }
}
`;
