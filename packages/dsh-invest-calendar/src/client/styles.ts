export const css: string = `
.dsh-invest-calendar {
  --cal-ink: var(--dsw-alias-label-primary, #222831);
  --cal-soft: var(--dsw-alias-label-secondary, #626975);
  --cal-rule: var(--dsw-alias-border-l1, rgba(128,128,128,.2));
  --cal-tint: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.1));
  --cal-accent: var(--dsw-alias-state-business-primary, #2563eb);
  --cal-selected: color-mix(in srgb, var(--cal-accent) 12%, transparent);
  box-sizing: border-box;
  width: 100%;
  max-width: 920px;
  margin-inline: auto;
  padding: 8px 12px 24px;
  color: var(--cal-ink);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
  container: calendar / inline-size;
}
.dsh-invest-cal-sources {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 2px 18px;
  margin-block: 2px 6px;
}
.dsh-invest-cal-sources button[aria-haspopup=menu] { padding-inline: 0; margin-block: 0; }
.dsh-invest-calendar button {
  box-sizing: border-box;
  border: 0;
  background: transparent;
  border-radius: 7px;
  color: inherit;
  font: inherit;
  cursor: pointer;
  min-height: 32px;
  padding: 4px 10px;
}
.dsh-invest-calendar :is(input,button):focus-visible {
  outline: 2px solid var(--cal-accent);
  outline-offset: -2px;
}
.dsh-invest-cal-scope, .dsh-invest-cal-tools, .dsh-invest-cal-note,
.dsh-invest-cal-name, .dsh-invest-cal-facts, .dsh-invest-cal-group h3 {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 10px;
}
.dsh-invest-cal-scope, .dsh-invest-cal-tools, .dsh-invest-cal-note {
  align-items: center;
}
.dsh-invest-cal-scope span, .dsh-invest-cal-group h3 span,
.dsh-invest-cal-name span, .dsh-invest-cal-facts, .dsh-invest-cal-note {
  color: var(--cal-soft);
  font-size: 12px;
  font-weight: 400;
}
.dsh-invest-cal-period {
  display: grid;
  grid-template-columns: 34px minmax(0,auto) 34px 1fr;
  align-items: center;
  gap: 4px;
}
.dsh-invest-cal-period button { display: inline-flex; justify-content: center; align-items: center; padding: 4px; }
.dsh-invest-cal-period .dsh-invest-cal-toggle { gap: 10px; font-size: 16px; font-weight: 600; }
.dsh-invest-cal-arrow {
  width: 7px;
  height: 7px;
  flex: none;
  border-top: 1.6px solid currentColor;
  border-right: 1.6px solid currentColor;
  transform: rotate(-135deg);
}
.dsh-invest-cal-toggle .dsh-invest-cal-arrow { transform: rotate(135deg); margin-top: -4px; }
.dsh-invest-cal-toggle[aria-expanded=true] .dsh-invest-cal-arrow { transform: rotate(-45deg); margin-top: 4px; }
.dsh-invest-cal-toggle + button .dsh-invest-cal-arrow { transform: rotate(45deg); }
.dsh-invest-cal-period .dsh-invest-cal-today {
  justify-self: end;
  border: 1px solid var(--cal-rule);
  padding-inline: 9px;
  white-space: nowrap;
}
.dsh-invest-cal-scope { gap: 4px; padding-bottom: 8px; margin: 6px 0 10px; border-bottom: 1px solid var(--cal-rule); }
.dsh-invest-cal-scope span { margin-inline-end: auto; }
.dsh-invest-cal-scope button { font-size: 12px; }
.dsh-invest-cal-month {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  text-align: center;
  gap: 3px;
  margin: 12px 0;
}
.dsh-invest-cal-month span { color: var(--cal-soft); font-size: 12px; padding-block: 3px; }
.dsh-invest-cal-month button { padding: 3px; min-height: 36px; }
.dsh-invest-cal-month [data-outside] { color: var(--cal-soft); opacity: .65; }
.dsh-invest-cal-month [aria-current=date] { color: var(--cal-accent); box-shadow: inset 0 0 0 1px currentColor; }
@container calendar (max-width: 420px) {
  .dsh-invest-cal-period { grid-template-columns: 32px 1fr 32px auto; gap: 1px; }
  .dsh-invest-cal-period .dsh-invest-cal-toggle { font-size: 14px; gap: 7px; }
  .dsh-invest-cal-scope button { padding-inline: 6px; }
}
.dsh-invest-cal-days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0,1fr));
  gap: 4px;
  margin: 6px 0;
}
.dsh-invest-cal-days button {
  display: flex;
  align-items: center;
  flex-direction: column;
  color: var(--cal-soft);
  border-radius: 10px;
  padding: 6px 0;
  font-size: 12px;
}
.dsh-invest-cal-days strong { font-size: 18px; font-weight: 550; color: var(--cal-ink); }
.dsh-invest-cal-days small { font-size: 11px; }
.dsh-invest-cal-days [aria-current=date] strong,
.dsh-invest-cal-days [aria-pressed=true] strong, .dsh-invest-cal-note button { color: var(--cal-accent); }
.dsh-invest-calendar [aria-pressed=true] {
  color: var(--cal-accent);
  background: var(--cal-selected);
  font-weight: 550;
}
.dsh-invest-cal-tools { justify-content: space-between; gap: 8px; margin-bottom: 14px; }
.dsh-invest-cal-tools [role=group] { display: flex; flex-wrap: wrap; gap: 2px; }
.dsh-invest-cal-tools input {
  width: 225px;
  height: 34px;
  border: 1px solid var(--cal-rule);
  background: transparent;
  border-radius: 8px;
  padding-inline: 10px;
  color: inherit;
  font: inherit;
  box-sizing: border-box;
}
.dsh-invest-cal-tools input::placeholder { color: var(--cal-soft); }
.dsh-invest-cal-note { min-height: 28px; }
.dsh-invest-cal-group h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  background: color-mix(in srgb, var(--cal-ink) 5%, transparent);
  padding: 6px 10px;
  border-radius: 6px;
  justify-content: space-between;
}
.dsh-invest-cal-group ul { list-style: none; padding: 0; margin: 0 0 12px; }
.dsh-invest-cal-group li + li { border-top: 1px solid var(--cal-rule); }
.dsh-invest-cal-batch summary { cursor: pointer; padding: 11px 10px; font-weight: 550; }
.dsh-invest-cal-batch div {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(90px, 1fr));
  gap: 6px;
  padding: 0 10px 12px;
  color: var(--cal-soft);
  overflow-wrap: anywhere;
}
.dsh-invest-cal-group .dsh-invest-cal-row {
  display: grid;
  grid-template-columns: 92px minmax(0,1fr);
  box-sizing: border-box;
  width: 100%;
  text-align: start;
  padding: 12px 10px;
  gap: 10px;
  overflow-wrap: anywhere;
}
.dsh-invest-cal-kind {
  color: var(--cal-soft);
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 6px;
  align-content: start;
  font-size: 12px;
  padding-top: 1px;
}
.dsh-invest-cal-kind time { color: var(--cal-ink); font-weight: 550; }
.dsh-invest-cal-group [data-kind=ipo] .dsh-invest-cal-kind { color: var(--cal-accent); }
.dsh-invest-cal-group [data-kind=lockup] .dsh-invest-cal-kind {
  color: color-mix(in srgb, var(--cal-ink) 38%, #9867d5);
}
.dsh-invest-cal-info { display: grid; gap: 3px; }
.dsh-invest-cal-name strong { font-size: 14px; font-weight: 550; }
.dsh-invest-cal-name em {
  color: var(--dsw-alias-state-warn-label, #b06617);
  font-size: 12px;
  font-style: normal;
}
.dsh-invest-cal-facts { gap: 2px 14px; }
@container calendar (max-width: 550px) {
  .dsh-invest-cal-group .dsh-invest-cal-row { grid-template-columns: 64px minmax(0,1fr); padding-inline: 6px; }
  .dsh-invest-cal-tools input { width: 100%; }
  .dsh-invest-cal-tools [role=group] { width: 100%; }
  .dsh-invest-cal-tools button { flex: 1; white-space: nowrap; padding-inline: 5px; }
}
@media (hover: hover) {
  .dsh-invest-calendar button:not([aria-pressed=true]):hover { background: var(--cal-tint); }
}
@media (pointer: coarse) {
  .dsh-invest-cal-tools input { font-size: 16px; min-height: 40px; }
  .dsh-invest-calendar button { min-height: 40px; }
}
`;
