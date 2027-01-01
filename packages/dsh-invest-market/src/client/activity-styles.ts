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
.dsh-invest-market-leader-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(142px, 100%), 1fr));
  gap: 7px;
}
.dsh-invest-market-section button.dsh-invest-market-leader {
  --direction: var(--market-muted);
  display: grid;
  grid-template-rows: 1fr auto auto auto;
  align-items: center;
  gap: 5px;
  text-align: left;
  padding: 10px 11px;
  border-radius: 9px;
  background: linear-gradient(115deg, color-mix(in srgb, var(--direction) 10%, transparent), color-mix(in srgb, var(--direction) 3%, transparent));
}
.dsh-invest-market-section .dsh-invest-market-leader[data-tone=up] { --direction: var(--market-up); }
.dsh-invest-market-section .dsh-invest-market-leader[data-tone=down] { --direction: var(--market-down); }
.dsh-invest-market-leader > span:first-child { display: flex; align-items: center; gap: 6px; font-weight: 550; }
.dsh-invest-market-leader > span:first-child i {
  line-height: 17px;
  font-style: normal;
  font-size: 11px;
  background: color-mix(in srgb, var(--direction) 14%, transparent);
  color: var(--direction);
  border-radius: 4px;
  min-width: 17px;
  text-align: center;
}
.dsh-invest-market-leader b { font-size: 19px; font-weight: 600; letter-spacing: -.02em; }
.dsh-invest-market-leader-bar { background: var(--market-border); height: 3px; border-radius: 3px; }
.dsh-invest-market-leader-bar i { display: block; height: 100%; border-radius: inherit; background: var(--direction); }
.dsh-invest-market-leader small { display: flex; flex-wrap: wrap; gap: 2px 4px; justify-content: space-between; }
.dsh-invest-market-board-pick {
  padding: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border: 0;
  background: transparent;
  text-align: left;
  min-height: 36px;
}
.dsh-invest-market-board-modal.dsh-invest-market-board-modal { width: min(380px, 100%); }
.dsh-invest-market-board-detail { font-variant-numeric: tabular-nums; color: var(--market-text); }
.dsh-invest-market-board-summary, .dsh-invest-market-board-detail dl > div {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: center;
  padding-block: 10px;
}
.dsh-invest-market-board-summary strong { display: block; font-size: 26px; }
.dsh-invest-market-board-detail .dsh-invest-market-board-pick { color: var(--market-accent); }
.dsh-invest-market-board-summary small { font-size: 12px; color: var(--market-text-soft); }
.dsh-invest-market-board-detail dl { margin: 0; }
.dsh-invest-market-board-detail dl > div { border-top: 1px solid var(--market-border); }
.dsh-invest-market-board-detail dd { margin: 0; text-align: right; }
.dsh-invest-market-board-summary > span, .dsh-invest-market-board-detail dt { font-size: 12px; color: var(--market-text-soft); }
.dsh-invest-market-board-detail [data-tone=up] { color: var(--market-up); }
.dsh-invest-market-board-detail [data-tone=down] { color: var(--market-down); }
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
