export const ACTIVITY_CSS = `
.dsh-invest-market-section[data-section="activity"],
.dsh-invest-market-section[data-section="timeline"],
.dsh-invest-market-section[data-section="leaders"] {
  font-variant-numeric: tabular-nums;
  font-size: 13px;
}
.dsh-invest-market-section[data-section="activity"] small,
.dsh-invest-market-section[data-section="timeline"] small,
.dsh-invest-market-section[data-section="leaders"] small,
.dsh-invest-market-activity-caption,
.dsh-invest-market-event time {
  font-size: 11px;
  color: var(--market-text-soft);
  font-weight: 400;
  line-height: 1.45;
}
.dsh-invest-market-section[data-section="activity"] .dsh-invest-market-text-button,
.dsh-invest-market-section[data-section="timeline"] .dsh-invest-market-text-button,
.dsh-invest-market-section[data-section="leaders"] .dsh-invest-market-text-button {
  min-height: 32px;
  padding-inline: 6px;
}
.dsh-invest-market-section :is(.dsh-invest-market-event, .dsh-invest-market-activity-note, .dsh-invest-market-leader, .dsh-invest-market-activity-controls button, .dsh-invest-market-activity-plot button) {
  appearance: none;
  border: 0;
  font: inherit;
  background: transparent;
  color: inherit;
  min-width: 0;
  padding: 0;
  overflow-wrap: anywhere;
}
.dsh-invest-market-activity-list {
  max-height: 320px;
  overflow: auto;
}
.dsh-invest-market-section .dsh-invest-market-event {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto minmax(4em, auto);
  width: 100%;
  min-height: 46px;
  gap: 3px 7px;
  padding-block: 5px;
  align-items: center;
  text-align: right;
}
.dsh-invest-market-section .dsh-invest-market-event:not(:has(time)) {
  grid-template-columns: minmax(0, 1fr) auto auto minmax(5em, auto);
}
.dsh-invest-market-event > span:first-of-type { text-align: left; }
.dsh-invest-market-event small { display: block; }
.dsh-invest-market-section .dsh-invest-market-activity-note {
  display: block;
  text-align: left;
  padding-block: 9px;
  line-height: 1.6;
  width: 100%;
}
.dsh-invest-market-activity-list > * + * { border-top: 1px solid var(--market-border); }
.dsh-invest-market-section :is(.dsh-invest-market-event, .dsh-invest-market-leader, .dsh-invest-market-activity-caption) [data-tone="up"],
.dsh-invest-market-activity-plot [data-tone="up"] { color: var(--market-up); }
.dsh-invest-market-section :is(.dsh-invest-market-event, .dsh-invest-market-leader, .dsh-invest-market-activity-caption) [data-tone="down"],
.dsh-invest-market-activity-plot [data-tone="down"] { color: var(--market-down); }
.dsh-invest-market-activity-caption {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 26px;
  flex-wrap: wrap;
  gap: 6px;
}
.dsh-invest-market-activity-plot {
  height: 106px;
  margin: 41px 2px;
  position: relative;
  background: linear-gradient(to bottom, transparent 49%, var(--market-card));
}
.dsh-invest-market-activity-plot svg { width: 100%; height: 100%; }
.dsh-invest-market-activity-plot > div {
  width: 33.333%;
  height: 100%;
  position: absolute;
  top: 0;
  pointer-events: none;
}
.dsh-invest-market-activity-plot > div > span {
  position: absolute;
  width: 1px;
  background: color-mix(in srgb, currentColor 45%, transparent);
}
.dsh-invest-market-activity-plot > div > span::after {
  content: '';
  position: absolute;
  width: 6px;
  height: 6px;
  left: -3px;
  border-radius: 50%;
  background: currentColor;
}
.dsh-invest-market-activity-plot [data-above="true"] span,
.dsh-invest-market-activity-plot [data-above="false"] span::after { top: 0; }
.dsh-invest-market-activity-plot [data-above="false"] span,
.dsh-invest-market-activity-plot [data-above="true"] span::after { bottom: 0; }
.dsh-invest-market-section .dsh-invest-market-activity-plot button {
  position: absolute;
  pointer-events: auto;
  width: calc(100% - 4px);
  left: 2px;
  height: 40px;
  font-size: 12px;
  line-height: 16px;
  border-radius: 5px;
  background: color-mix(in srgb, currentColor 6%, transparent);
  overflow: hidden;
}
.dsh-invest-market-activity-plot [data-above="true"] button { bottom: 100%; }
.dsh-invest-market-activity-plot [data-above="false"] button { top: 100%; }
.dsh-invest-market-section .dsh-invest-market-activity-plot button[aria-pressed="true"] { box-shadow: inset 0 0 0 1px currentColor; }
.dsh-invest-market-activity-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-block: 5px;
}
.dsh-invest-market-section .dsh-invest-market-activity-controls button {
  padding-inline: 7px;
  min-height: 32px;
  border-radius: 5px;
  font-size: 12px;
  color: var(--market-text-soft);
}
.dsh-invest-market-section .dsh-invest-market-activity-controls button[aria-pressed="true"] {
  color: var(--market-text);
  font-weight: 600;
  background: var(--market-card-hover);
}
.dsh-invest-market-leaders {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.dsh-invest-market-section .dsh-invest-market-leader {
  display: grid;
  grid-template-rows: 1fr auto 1fr;
  align-items: end;
  justify-items: center;
  text-align: center;
  row-gap: 4px;
  padding-block: 6px;
  border-radius: 6px;
}
.dsh-invest-market-leader b { font-size: 17px; font-weight: 600; }
.dsh-invest-market-leader small { align-self: start; }
.dsh-invest-market-section button:is(.dsh-invest-market-leader, .dsh-invest-market-event, .dsh-invest-market-activity-note),
.dsh-invest-market-activity-controls button, .dsh-invest-market-activity-plot button { cursor: pointer; }
@media (hover: hover) {
  .dsh-invest-market-section button:is(.dsh-invest-market-leader, .dsh-invest-market-event, .dsh-invest-market-activity-note):hover,
  .dsh-invest-market-section .dsh-invest-market-activity-controls button:hover,
  .dsh-invest-market-section .dsh-invest-market-activity-plot button:hover { background: var(--market-hover); }
}
@container (max-width: 335px) {
  .dsh-invest-market-section .dsh-invest-market-event:has(time) {
    grid-template-columns: minmax(0, 1fr) auto auto minmax(4em, auto);
    column-gap: 6px;
  }
  .dsh-invest-market-event time { grid-area: 2 / 1 / 3 / 5; text-align: left; }
}
@container (max-width: 280px) {
  .dsh-invest-market-leaders { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (pointer: coarse) {
  .dsh-invest-market-section .dsh-invest-market-activity-controls button,
  .dsh-invest-market-section[data-section="activity"] .dsh-invest-market-text-button,
  .dsh-invest-market-section[data-section="timeline"] .dsh-invest-market-text-button,
  .dsh-invest-market-section[data-section="leaders"] .dsh-invest-market-text-button {
    min-width: 40px;
    min-height: 40px;
  }
}
`;
