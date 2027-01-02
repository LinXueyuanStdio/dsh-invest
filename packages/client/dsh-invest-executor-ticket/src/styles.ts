export const TICKET_CSS = `
.dsh-invest-ticket { container-type: inline-size; }
.dsh-invest-ticket,
.dsh-invest-ticket-header {
  --tk-bg: var(--dsw-alias-bg-layer-1, #141922);
  --tk-bg-2: var(--dsw-alias-bg-layer-2, #191f29);
  --tk-line: var(--dsw-alias-border-l2, #242c37);
  --tk-line-2: var(--dsw-alias-border-l3, #303947);
  --tk-text: var(--dsw-alias-label-primary, #e9eef7);
  --tk-muted: var(--dsw-alias-label-secondary, #9aa7b8);
  --tk-dim: var(--dsw-alias-label-tertiary, #687587);
  --tk-up: var(--dsh-invest-up, #f6465d);
  --tk-down: var(--dsh-invest-down, #0ecb81);
  --tk-error: var(--dsw-alias-state-error-primary, #f6465d);
  --tk-amber: var(--dsw-alias-state-warn-primary, #f0b90b);
  --tk-blue: var(--dsw-alias-state-business-primary, #5b9cff);
  --tk-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  min-width: 0;
  color: var(--tk-text);
  font-size: 12px;
}
.dsh-invest-ticket button,
.dsh-invest-ticket input,
.dsh-invest-ticket select { font: inherit; color: inherit; box-sizing: border-box; }
.dsh-invest-ticket button { cursor: pointer; }
.dsh-invest-ticket-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(190px, 218px);
  align-items: stretch;
  gap: 12px;
  min-width: 0;
}
.dsh-invest-ticket[data-book="empty"] .dsh-invest-ticket-layout,
.dsh-invest-ticket[data-book="none"] .dsh-invest-ticket-layout { grid-template-columns: minmax(0, 1fr); }
.dsh-invest-ticket-form {
  /* 盘口高于表单时，剩余高度留在末尾，不能均摊给各行。 */
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 6px;
  min-width: 0;
  margin: 0;
}
.dsh-invest-ticket-form > * { min-width: 0; }
.dsh-invest-ticket-header {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.dsh-invest-ticket-header[data-waiting] .dsh-invest-ticket-ticker { visibility: hidden; }
.dsh-invest-ticket-switching {
  position: absolute;
  inset-inline-end: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--tk-muted);
  font-size: 11px;
  white-space: nowrap;
}
.dsh-invest-ticket-switching::before {
  content: '';
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid var(--tk-line-2);
  border-top-color: var(--tk-blue);
}
.dsh-invest-ticket-header[data-waiting] + div > form > *,
.dsh-invest-ticket-header[data-waiting] + div > :not(form) {
  position: relative;
  visibility: hidden;
}
.dsh-invest-ticket-header[data-waiting] + div > form > *::after,
.dsh-invest-ticket-header[data-waiting] + div > :not(form)::after {
  content: '';
  position: absolute;
  inset: 1px 0;
  visibility: visible;
  border-radius: 7px;
  background: color-mix(in srgb, var(--dsw-alias-label-tertiary, #687587) 11%, transparent);
}
.dsh-invest-ticket-header[data-waiting] + div > :not(form)::after {
  background: repeating-linear-gradient(transparent 0 5px, color-mix(in srgb, var(--dsw-alias-label-tertiary, #687587) 11%, transparent) 5px 17px, transparent 17px 24px);
}
@media (prefers-reduced-motion: no-preference) {
  .dsh-invest-ticket-switching::before { animation: dsh-invest-ticket-spin .8s linear infinite; }
}
@keyframes dsh-invest-ticket-spin {
  to { transform: rotate(360deg); }
}
.dsh-invest-ticket-symbol {
  display: flex;
  flex: 1 1 0;
  max-width: 340px;
  min-width: 0;
  align-items: center;
  gap: 6px;
}
.dsh-invest-ticket-header .dsh-invest-ticket-symbol-open,
.dsh-invest-ticket-header .dsh-invest-ticket-symbol-trigger {
  box-sizing: border-box;
  display: flex;
  margin: 0;
  padding: 0;
  min-width: 0;
  min-height: 0;
  height: 36px;
  align-items: center;
  border: 1px solid var(--tk-line);
  border-radius: 7px;
  background: var(--tk-bg);
  color: var(--tk-text);
  cursor: pointer;
}
.dsh-invest-ticket-header .dsh-invest-ticket-symbol-open {
  width: 36px;
  flex: none;
  justify-content: center;
}
.dsh-invest-ticket-symbol-open svg { width: 16px; height: 16px; }
.dsh-invest-ticket-symbol-open:disabled { opacity: .5; cursor: default; }
.dsh-invest-ticket-header .dsh-invest-ticket-symbol-trigger {
  position: relative;
  padding-inline: 8px;
  flex: 1 1 0;
  gap: 5px;
  text-align: left;
}
.dsh-invest-ticket-symbol-trigger select {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.dsh-invest-ticket-symbol-trigger:focus-within,
.dsh-invest-ticket-symbol-open:focus-visible { outline: 2px solid var(--tk-blue); outline-offset: 1px; }
.dsh-invest-ticket-header .dsh-invest-ticket-symbol-trigger:disabled { opacity: .65; cursor: progress; }
.dsh-invest-ticket-symbol-trigger:hover .dsh-invest-ticket-symbol-chevron,
.dsh-invest-ticket-header .dsh-invest-ticket-symbol-open:hover:not(:disabled) { color: var(--tk-blue); }
.dsh-invest-ticket-symbol-picked {
  display: flex;
  flex: 1;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  line-height: 1.2;
}
.dsh-invest-ticket-symbol-name,
.dsh-invest-ticket-symbol-code {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-ticket-symbol-name { font-size: 14px; font-weight: 600; }
.dsh-invest-ticket-symbol-code { font: 11px/1.2 var(--tk-mono); color: var(--tk-muted); }
.dsh-invest-ticket-symbol-input {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--tk-text);
  font-family: var(--tk-mono);
  font-size: 12.5px;
  font-weight: 650;
  appearance: none;
}
.dsh-invest-ticket-symbol-input option { background: var(--tk-bg); color: var(--tk-text); }
.dsh-invest-ticket-symbol-input::placeholder { color: var(--tk-dim); font-weight: 400; }
.dsh-invest-ticket-symbol-chevron { flex: 0 0 auto; width: 11px; height: 11px; color: var(--tk-dim); }
.dsh-invest-ticket-product { display: flex; align-items: center; gap: 4px 6px; flex-wrap: wrap; color: var(--tk-muted); font-size: 9.5px; line-height: 1.4; }
.dsh-invest-ticket-price[data-limit-field] { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; row-gap: 2px; }
.dsh-invest-ticket-product-band { grid-column: 1 / -1; color: var(--tk-muted); font-size: 10px; font-variant-numeric: tabular-nums; line-height: 1.4; }
.dsh-invest-ticket-price-limits {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
  margin-top: 2px;
}
.dsh-invest-ticket-price-limits button {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  align-content: center;
  justify-content: space-evenly;
  gap: 0 3px;
  padding: 3px;
  min-width: 0;
  min-height: 28px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: color-mix(in srgb, currentColor 7%, transparent);
  font-size: 10px;
  line-height: 1.25;
}
.dsh-invest-ticket-price-limits [data-ticket-limit="up"] { color: var(--tk-up); }
.dsh-invest-ticket-price-limits [data-ticket-limit="down"] { color: var(--tk-down); }
.dsh-invest-ticket-price-limits button span { white-space: nowrap; color: var(--tk-muted); }
.dsh-invest-ticket-price-limits button b { font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
.dsh-invest-ticket-price-limits button:enabled:hover,
.dsh-invest-ticket-price-limits button:enabled:active { border-color: currentColor; }
.dsh-invest-ticket-price-limits button:focus-visible { outline: 2px solid var(--tk-blue); }
.dsh-invest-ticket-price-limits button:disabled { cursor: not-allowed; opacity: .5; }
.dsh-invest-ticket-product-badge {
  padding: 1px 5px;
  border: 1px solid var(--tk-line);
  border-radius: 4px;
  background: var(--tk-bg);
  color: var(--tk-muted);
  font-size: 8px;
}
.dsh-invest-ticket-type {
  display: flex;
  gap: 2px;
  margin: 0;
  border-bottom: 1px solid var(--tk-line);
  flex-wrap: nowrap;
  height: 30px;
  box-sizing: border-box;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.dsh-invest-ticket-type::-webkit-scrollbar { display: none; }
.dsh-invest-ticket-type .dsh-invest-ticket-type-option {
  min-height: 0;
  min-width: 0;
  flex: 0 0 auto;
  white-space: nowrap;
  height: 100%;
  padding: 0 9px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--tk-dim);
  font-size: 11.5px;
}
.dsh-invest-ticket-type .dsh-invest-ticket-type-option:hover { color: var(--tk-text); }
.dsh-invest-ticket-type .dsh-invest-ticket-type-option[aria-pressed="true"] { color: var(--tk-text); border-bottom-color: var(--tk-text); }
.dsh-invest-ticket-type[data-many] { display: grid; grid-template-columns: auto auto minmax(0, 1fr); }
.dsh-invest-ticket-type[data-many] .dsh-invest-ticket-more:last-child:nth-child(2) { grid-column: 2 / -1; }
.dsh-invest-ticket-type[data-many] .dsh-invest-ticket-type-option { padding: 0 5px; }
.dsh-invest-ticket-type .dsh-invest-ticket-more {
  min-width: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--tk-muted);
  font-size: 11px;
  cursor: pointer;
}
.dsh-invest-ticket-more[data-active="true"] { color: var(--tk-text); border-bottom-color: currentColor; }
.dsh-invest-ticket-more option { color: var(--tk-text); background: var(--tk-bg); }
.dsh-invest-ticket-side {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--tk-line);
  border-radius: 9px;
  background: var(--tk-bg-2);
}
.dsh-invest-ticket-side button { display: grid; place-items: center; min-width: 0; min-height: 0; height: 30px; margin: 0; padding: 0; line-height: 1; border: 0; border-radius: 7px; background: transparent; color: var(--tk-dim); font-size: 11.5px; font-weight: 650; }
.dsh-invest-ticket-side-buy[aria-pressed="true"] { background: color-mix(in srgb, var(--tk-up) 13%, transparent); color: var(--tk-up); }
.dsh-invest-ticket-side-sell[aria-pressed="true"] { background: color-mix(in srgb, var(--tk-down) 13%, transparent); color: var(--tk-down); }
.dsh-invest-ticket-size {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
  padding: 6px 10px 5px;
  border: 1px solid var(--tk-line);
  border-radius: 9px;
  background: var(--tk-bg-2);
}
.dsh-invest-ticket-size-top { display: flex; align-items: center; gap: 7px; }
.dsh-invest-ticket-size-label { color: var(--tk-dim); font-size: 10px; }
.dsh-invest-ticket-size-input { min-width: 0; display: flex; align-items: center; gap: 6px; }
.dsh-invest-ticket-size-input input {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
  padding: 1px 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--tk-text);
  font-family: var(--tk-mono);
  font-size: 24px;
  font-weight: 500;
  letter-spacing: -.03em;
}
.dsh-invest-ticket-size-input input::placeholder { color: var(--tk-dim); }
.dsh-invest-ticket-size-top [data-ticket-unit] { margin-left: auto; color: var(--tk-dim); font-size: 10px; white-space: nowrap; }
.dsh-invest-ticket .dsh-invest-ticket-size-step {
  min-width: 0;
  min-height: 0;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--tk-line);
  border-radius: 6px;
  background: var(--tk-bg);
  color: var(--tk-muted);
  font-size: 14px;
  line-height: 1;
}
.dsh-invest-ticket-size-step:hover:not(:disabled) { border-color: var(--tk-line-2); color: var(--tk-text); }
.dsh-invest-ticket-size-step:disabled { opacity: .4; cursor: not-allowed; }
.dsh-invest-ticket-size-sub { min-width: 0; overflow-wrap: anywhere; display: flex; flex-wrap: wrap; gap: 2px 8px; color: var(--tk-dim); font-family: var(--tk-mono); font-size: 9px; }
.dsh-invest-ticket-quick { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin-top: 4px; }
.dsh-invest-ticket-quick > span { grid-column: 1 / -1; color: var(--tk-dim); font-size: 10px; }
.dsh-invest-ticket-quick button {
  min-width: 0;
  min-height: 0;
  height: 26px;
  padding: 0 2px;
  border: 1px solid var(--tk-line);
  border-radius: 6px;
  background: var(--tk-bg);
  color: var(--tk-muted);
  font-family: var(--tk-mono);
  font-size: 9.5px;
  white-space: nowrap;
}
.dsh-invest-ticket-quick button:disabled { opacity: .45; cursor: default; }
.dsh-invest-ticket-quick button:enabled:hover { border-color: var(--tk-line-2); color: var(--tk-text); }
.dsh-invest-ticket-hint { margin: 0; color: var(--tk-muted); font-size: 10.5px; line-height: 1.4; }
.dsh-invest-ticket-price {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 10px;
  border: 1px solid var(--tk-line);
  border-radius: 9px;
  background: var(--tk-bg-2);
}
.dsh-invest-ticket-price:focus-within { border-color: var(--tk-line-2); }
.dsh-invest-ticket-price-label { flex: 0 0 auto; color: var(--tk-dim); font-size: 10px; }
.dsh-invest-ticket-price input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--tk-text);
  font-family: var(--tk-mono);
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -.02em;
  text-align: right;
}
.dsh-invest-ticket-price-unit { flex: 0 0 auto; color: var(--tk-dim); font-size: 10px; }
.dsh-invest-ticket-tpsl {
  border: 1px solid var(--tk-line);
  border-radius: 9px;
  background: var(--tk-bg-2);
  overflow: hidden;
}
.dsh-invest-ticket-tpsl-head {
  width: 100%;
  min-height: 30px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 9px;
  border: 0;
  background: transparent;
  text-align: left;
}
.dsh-invest-ticket-tpsl-head:disabled { cursor: not-allowed; opacity: .7; }
.dsh-invest-ticket-tpsl-title { color: var(--tk-muted); font-size: 10.5px; }
.dsh-invest-ticket-tpsl-state { margin-left: auto; color: var(--tk-dim); font-size: 9.5px; }
.dsh-invest-ticket-switch {
  position: relative;
  width: 28px;
  height: 16px;
  flex: 0 0 auto;
  border-radius: 999px;
  background: var(--tk-line-2);
  transition: background .15s ease;
}
.dsh-invest-ticket-switch i {
  position: absolute;
  left: 2px;
  top: 2px;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: var(--tk-bg);
  transition: left .15s ease, background .15s ease;
}
.dsh-invest-ticket-tpsl-head[aria-checked="true"] .dsh-invest-ticket-switch { background: color-mix(in srgb, var(--tk-blue) 50%, var(--tk-line-2)); }
.dsh-invest-ticket-tpsl-head[aria-checked="true"] .dsh-invest-ticket-switch i { left: 14px; background: var(--tk-blue); }
.dsh-invest-ticket-tpsl-panel { padding: 7px 9px 8px; border-top: 1px solid var(--tk-line); }
.dsh-invest-ticket-tpsl-note { color: var(--tk-dim); font-size: 8.5px; }
.dsh-invest-ticket-tpsl-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 5px; }
.dsh-invest-ticket-tpsl-field {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--tk-line);
  border-radius: 7px;
  background: var(--tk-bg);
}
.dsh-invest-ticket-tpsl-field > span:first-child { flex: 0 0 auto; color: var(--tk-dim); font-size: 9px; }
.dsh-invest-ticket-tpsl-field input {
  width: 100%;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--tk-text);
  font-family: var(--tk-mono);
  font-size: 10.5px;
  text-align: right;
}
.dsh-invest-ticket-tpsl-unit { flex: 0 0 auto; color: var(--tk-dim); font-size: 8.5px; }
.dsh-invest-ticket-option {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 30px;
  padding: 4px 9px;
  border: 1px solid var(--tk-line);
  border-radius: 9px;
  background: var(--tk-bg-2);
  text-align: left;
}
.dsh-invest-ticket-option:hover { border-color: var(--tk-line-2); }
.dsh-invest-ticket-option-title { color: var(--tk-muted); font-size: 10.5px; }
.dsh-invest-ticket-option-title small { display: block; text-align: start; font-size: 10px; }
.dsh-invest-ticket-switches .dsh-invest-ticket-option:disabled { opacity: .6; cursor: not-allowed; }
.dsh-invest-ticket-switches .dsh-invest-ticket-option[aria-invalid="true"] .dsh-invest-ticket-option-title { color: var(--tk-error); }
.dsh-invest-ticket-option .dsh-invest-ticket-switch { margin-left: auto; }
.dsh-invest-ticket-option[aria-checked="true"] .dsh-invest-ticket-switch { background: color-mix(in srgb, var(--tk-blue) 50%, var(--tk-line-2)); }
.dsh-invest-ticket-option[aria-checked="true"] .dsh-invest-ticket-switch i { left: 14px; background: var(--tk-blue); }
.dsh-invest-ticket-footer {
  display: grid;
  gap: 5px;
  padding: 6px 0 1px;
  border-top: 1px solid var(--tk-line);
  background: var(--tk-bg);
}
.dsh-invest-ticket-summary {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 10px;
  padding: 0;
}
.dsh-invest-ticket-summary-key { color: var(--tk-dim); font-size: 10px; }
.dsh-invest-ticket-summary-value {
  color: var(--tk-muted);
  font-family: var(--tk-mono);
  font-size: 10px;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-ticket-error {
  margin: 0;
  padding: 4px 7px;
  border: 1px solid color-mix(in srgb, var(--tk-error) 30%, var(--tk-line));
  border-radius: 6px;
  background: color-mix(in srgb, var(--tk-error) 7%, transparent);
  color: var(--tk-error);
  font-size: 10.5px;
}
.dsh-invest-ticket .dsh-invest-ticket-submit {
  height: 40px;
  margin-top: 0;
  border: 0;
  border-radius: 9px;
  background: var(--tk-up);
  color: #10151b;
  font-size: 13.5px;
  font-weight: 650;
  letter-spacing: .01em;
}
.dsh-invest-ticket[data-side="sell"] .dsh-invest-ticket-submit { background: var(--tk-down); }
.dsh-invest-ticket-submit:hover { filter: brightness(1.05); }
.dsh-invest-ticket-submit:disabled { opacity: .45; cursor: not-allowed; filter: none; }
.dsh-invest-ticket-book {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 160px;
  border: 1px solid var(--tk-line);
  border-radius: 9px;
  background: var(--tk-bg-2);
  overflow: hidden;
}
.dsh-invest-ticket-book-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 9px;
  border-bottom: 1px solid var(--tk-line);
  background: color-mix(in srgb, var(--tk-bg) 55%, transparent);
}
.dsh-invest-ticket-book-head b { color: var(--tk-text); font-size: 11px; font-weight: 600; letter-spacing: .01em; }
.dsh-invest-ticket-book-head span { min-width: 0; max-width: 64%; overflow: hidden; color: var(--tk-dim); font-family: var(--tk-mono); font-size: 9px; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-ticket-ob-cols { display: flex; justify-content: space-between; padding: 4px 9px 2px; color: var(--tk-dim); font-size: 8.5px; font-variant-numeric: tabular-nums; }
.dsh-invest-ticket-ob-asks,
.dsh-invest-ticket-ob-bids { display: flex; flex-direction: column; flex: 1; gap: 0; padding: 0; }
.dsh-invest-ticket-ob-row {
  position: relative;
  z-index: 0;
  flex: 1 1 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 20px;
  padding: 0 9px;
  font-family: var(--tk-mono);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-ticket-ob-row > span { position: relative; z-index: 1; }
.dsh-invest-ticket-ob-pick {
  position: relative;
  z-index: 1;
  flex: 1 0 auto;
  align-self: stretch;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  touch-action: manipulation;
}
.dsh-invest-ticket-ob-current .dsh-invest-ticket-ob-pick,
.dsh-invest-ticket-contract .dsh-invest-ticket-ob-pick,
.dsh-invest-ticket-crypto-book-mid .dsh-invest-ticket-ob-pick {
  flex: none;
  font: inherit;
  color: inherit;
  text-align: center;
}
.dsh-invest-ticket-ob-pick:hover > *,
.dsh-invest-ticket-ob-pick:focus-visible > * { text-decoration: underline; text-underline-offset: 2px; }
.dsh-invest-ticket-ob-pick:active { background: color-mix(in srgb, currentColor 8%, transparent); }
.dsh-invest-ticket-ob-depth {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 0;
  will-change: width;
  transition: width .36s cubic-bezier(.22,.8,.24,1), background-color .24s ease;
}
.dsh-invest-ticket-ob-depth-ask { background: color-mix(in srgb, var(--tk-down) 13%, transparent); }
.dsh-invest-ticket-ob-depth-bid { background: color-mix(in srgb, var(--tk-up) 12%, transparent); }
.dsh-invest-ticket-ob-asks .dsh-invest-ticket-ob-price { color: var(--tk-down); }
.dsh-invest-ticket-ob-bids .dsh-invest-ticket-ob-price { color: var(--tk-up); }
.dsh-invest-ticket-ob-qty { color: var(--tk-muted); }
.dsh-invest-ticket-ob-price,
.dsh-invest-ticket-ob-qty,
.dsh-invest-ticket-ob-mid-price,
.dsh-invest-ticket-ob-mid-spread { border-radius: 2px; }
.dsh-invest-ticket-ob-price[data-tick],
.dsh-invest-ticket-ob-qty[data-tick],
.dsh-invest-ticket-ob-mid-price[data-tick],
.dsh-invest-ticket-ob-mid-spread[data-tick] { animation: dsh-invest-ticket-ob-tick .24s ease; }
.dsh-invest-ticket-ob-mid {
  display: grid;
  justify-items: center;
  gap: 2px;
  padding: 6px 4px;
  border-block: 1px solid var(--tk-line);
  background: var(--tk-bg);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dsh-invest-ticket-ob-current { display: flex; align-items: baseline; gap: 5px; }
.dsh-invest-ticket-ob-current small { color: var(--tk-muted); font-size: 10px; white-space: nowrap; }
.dsh-invest-ticket-ob-current[data-tone="up"] { color: var(--tk-up); }
.dsh-invest-ticket-ob-current[data-tone="down"] { color: var(--tk-down); }
.dsh-invest-ticket-ob-mid-price { font: 650 17px/1.2 var(--tk-mono); }
.dsh-invest-ticket-ob-mid-spread { color: var(--tk-muted); font-size: 10px; }
.dsh-invest-ticket-ob-foot {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-items: center;
  gap: 4px 8px;
  padding: 5px 9px 7px;
  border-top: 1px solid var(--tk-line);
  color: var(--tk-dim);
  font-family: var(--tk-mono);
  font-size: 8.5px;
}
.dsh-invest-ticket-ob-foot span:last-of-type { text-align: right; }
.dsh-invest-ticket-ob-foot-bar { grid-column: 1 / -1; display: flex; height: 3px; overflow: hidden; border-radius: 999px; background: var(--tk-line); }
.dsh-invest-ticket-ob-foot-bar i { display: block; height: 100%; background: color-mix(in srgb, var(--tk-up) 70%, var(--tk-line)); transition: width .36s cubic-bezier(.22,.8,.24,1); }
.dsh-invest-ticket-ob-foot-bar b { display: block; flex: 1; height: 100%; background: color-mix(in srgb, var(--tk-down) 62%, var(--tk-line)); }
.dsh-invest-ticket-book-empty { flex: 1; display: grid; place-content: center; gap: 4px; padding: 18px 12px; text-align: center; }
.dsh-invest-ticket-book-empty b { color: var(--tk-muted); font-size: 10.5px; font-weight: 600; }
.dsh-invest-ticket-book-empty span { color: var(--tk-dim); font-size: 9px; line-height: 1.5; }
.dsh-invest-ticket-market-rail { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dsh-invest-ticket-ticker {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid var(--tk-line);
  border-radius: 9px;
  background: var(--tk-bg-2);
}
.dsh-invest-ticket-ticker-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 6px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dsh-invest-ticket-ticker-head span { color: var(--tk-dim); font-size: 9px; }
.dsh-invest-ticket-ticker-head [data-ticket-ticker-last] { font-family: var(--tk-mono); font-size: 15px; font-weight: 650; }
.dsh-invest-ticket-ticker-head [data-tone] { margin-left: auto; font-family: var(--tk-mono); font-size: 10px; font-weight: 600; }
.dsh-invest-ticket-ticker-head [data-tone="up"] { color: var(--tk-up); }
.dsh-invest-ticket-ticker-head [data-tone="down"] { color: var(--tk-down); }
.dsh-invest-ticket-ticker-head [data-tone="flat"] { color: var(--tk-dim); }
.dsh-invest-ticket-header .dsh-invest-ticket-ticker {
  flex: none;
  max-width: 55%;
  gap: 2px;
  padding: 0;
  text-align: right;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.dsh-invest-ticket-header .dsh-invest-ticket-ticker-head,
.dsh-invest-ticket-header .dsh-invest-ticket-product { justify-content: flex-end; gap: 4px; flex-wrap: nowrap; white-space: nowrap; }
.dsh-invest-ticket-header .dsh-invest-ticket-product { font-size: 10px; }
.dsh-invest-ticket-header .dsh-invest-ticket-product-badge { font-size: 9px; padding: 0 4px; }
.dsh-invest-ticket-header .dsh-invest-ticket-ticker-head [data-tone] { margin-left: 0; font-size: 12px; font-weight: 500; }
.dsh-invest-ticket-header .dsh-invest-ticket-ticker-head [data-ticket-ticker-last] { font-size: 14px; font-weight: 500; }
.dsh-invest-ticket-choice,
.dsh-invest-ticket-contract,
.dsh-invest-ticket-outcome {
  display: grid;
  gap: 5px;
  padding: 6px 8px;
  border: 1px solid var(--tk-line);
  border-radius: 8px;
  background: var(--tk-bg-2);
  font-size: 11px;
  color: var(--tk-muted);
}
.dsh-invest-ticket-choice { display: flex; align-items: center; flex-wrap: wrap; padding-block: 2px; gap: 0 5px; }
.dsh-invest-ticket-choice :is(select, input) {
  flex: 1 1 max-content;
  min-width: 0;
  height: 30px;
  border: 0;
  padding: 0;
  background: var(--tk-bg-2);
  color: var(--tk-text);
  text-align: end;
  cursor: pointer;
}
.dsh-invest-ticket-contract > label,
.dsh-invest-ticket-contract > div:not(.dsh-invest-ticket-segments),
.dsh-invest-ticket-outcome > div:first-child {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 5px;
  min-width: 0;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dsh-invest-ticket-contract > label { flex-wrap: nowrap; }
.dsh-invest-ticket-contract small { color: var(--tk-dim); white-space: nowrap; }
.dsh-invest-ticket-contract input {
  width: 0;
  flex: 1;
  min-width: 28px;
  padding: 2px 0;
  border: none;
  color: var(--tk-text);
  background: transparent;
  text-align: right;
  font: 600 15px var(--tk-mono);
}
.dsh-invest-ticket-contract b { color: var(--tk-text); font-weight: 500; }
.dsh-invest-ticket-segments {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 3px;
}
.dsh-invest-ticket-segments button {
  min-width: 0;
  padding: 0;
  min-height: 28px;
  background: var(--tk-bg);
  color: var(--tk-muted);
  border: 1px solid var(--tk-line);
  border-radius: 5px;
  font-size: 11px;
}
.dsh-invest-ticket-segments[data-ticket-session] button { min-height: 32px; padding: 3px; overflow-wrap: anywhere; }
.dsh-invest-ticket-segments button[aria-pressed="true"] {
  color: var(--tk-blue);
  border-color: color-mix(in srgb, var(--tk-blue) 45%, transparent);
  background: color-mix(in srgb, var(--tk-blue) 10%, transparent);
}
.dsh-invest-ticket-switches { display: flex; flex-wrap: wrap; gap: 4px; }
.dsh-invest-ticket-switches .dsh-invest-ticket-option {
  flex: 1 1 auto;
  gap: 4px;
  padding: 4px 6px;
  min-height: 32px;
}
.dsh-invest-ticket-switches .dsh-invest-ticket-option[aria-checked="true"] { border-color: color-mix(in srgb, var(--tk-blue) 45%, var(--tk-line)); }
.dsh-invest-ticket-legs {
  display: grid;
  gap: 5px;
  padding: 3px 0 3px 8px;
  border-inline-start: 2px solid var(--tk-line-2);
}
.dsh-invest-ticket-legs strong { font-size: 11px; font-weight: 500; color: var(--tk-muted); }
.dsh-invest-ticket-legs [data-leg="takeProfitPrice"] .dsh-invest-ticket-price-label { color: var(--tk-up); }
.dsh-invest-ticket-legs [data-leg="stopLossPrice"] .dsh-invest-ticket-price-label,
.dsh-invest-ticket-legs [data-leg="stopLossLimitPrice"] .dsh-invest-ticket-price-label { color: var(--tk-down); }
.dsh-invest-ticket-legs input::placeholder { font: 11px system-ui; color: var(--tk-dim); }
.dsh-invest-ticket-notes { color: var(--tk-muted); font-size: 11px; }
.dsh-invest-ticket-notes summary { cursor: pointer; line-height: 30px; }
.dsh-invest-ticket-notes p { margin: 0 0 5px; overflow-wrap: anywhere; }
.dsh-invest-ticket-outcome b { color: var(--tk-text); font-size: 14px; }
.dsh-invest-ticket-outcome small { line-height: 1.45; font-size: 10.5px; }
.dsh-invest-ticket-probability { height: 4px; border-radius: 3px; background: var(--tk-line-2); overflow: hidden; }
.dsh-invest-ticket-probability i { display: block; height: 100%; background: var(--tk-blue); }
.dsh-invest-ticket[data-prediction] .dsh-invest-ticket-symbol-trigger { height: auto; min-height: 36px; padding-block: 5px; }
.dsh-invest-ticket[data-prediction] .dsh-invest-ticket-symbol-picked { display: grid; grid-template-columns: minmax(0,1fr); gap: 2px; }
.dsh-invest-ticket[data-prediction] .dsh-invest-ticket-symbol-name { white-space: normal; overflow-wrap: anywhere; font-size: 12px; text-align: start; }
.dsh-invest-ticket[data-prediction] .dsh-invest-ticket-symbol-code { text-align: start; color: var(--tk-blue); }
.dsh-invest-ticket-form { container-type: inline-size; }
.dsh-invest-ticket[data-ticket-kind="perp"] .dsh-invest-ticket-symbol-name {
  font-size: 12px;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: start;
}
.dsh-invest-ticket[data-ticket-kind="perp"] .dsh-invest-ticket-symbol-trigger { height: auto; min-height: 36px; padding-block: 4px; }
.dsh-invest-ticket-size .dsh-invest-ticket-segments { margin-bottom: 4px; }
.dsh-invest-ticket-type[data-many] .dsh-invest-ticket-more { text-align: end; }
.dsh-invest-ticket-type .dsh-invest-ticket-more[data-active="true"] { text-align: center; }

@container (max-width: 230px) {
  .dsh-invest-ticket-legs .dsh-invest-ticket-price,
  .dsh-invest-ticket-price[data-conditional] {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 3px;
  }
  .dsh-invest-ticket-legs .dsh-invest-ticket-price-label,
  .dsh-invest-ticket-price[data-conditional] .dsh-invest-ticket-price-label { grid-column: 1 / -1; }
  .dsh-invest-ticket-switches .dsh-invest-ticket-option { padding-inline: 4px; gap: 3px; }
  .dsh-invest-ticket-choice { flex-direction: column; align-items: stretch; padding-top: 5px; }
  .dsh-invest-ticket-choice :is(select, input) { text-align: start; width: 100%; flex: none; }
  .dsh-invest-ticket-summary { grid-template-columns: minmax(0, auto) minmax(0, 1fr); gap: 3px 5px; }
  .dsh-invest-ticket-summary-value { white-space: normal; overflow-wrap: anywhere; }
}
@container (max-width: 520px) {
  .dsh-invest-ticket-symbol-picked { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1px; }
  .dsh-invest-ticket-symbol-code { font-size: 10px; }
  .dsh-invest-ticket-header .dsh-invest-ticket-ticker { flex: 1 1 0; }
  .dsh-invest-ticket-header .dsh-invest-ticket-product { font-size: 9.5px; }
}
.dsh-invest-ticket [data-ob-empty] { color: var(--tk-dim); }
.dsh-invest-ticket [data-ob-loading] { color: var(--tk-dim); }
@container (max-width: 448px) {
  .dsh-invest-ticket-layout { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
  .dsh-invest-ticket-book { min-height: 0; }
  .dsh-invest-ticket-form { gap: 5px; }
  .dsh-invest-ticket-size { padding: 6px; }
  .dsh-invest-ticket-size-input { gap: 4px; }
  .dsh-invest-ticket-size-input input { width: 0; font-size: 16px; text-align: center; line-height: 1.3; }
  .dsh-invest-ticket .dsh-invest-ticket-size-step { position: relative; width: 30px; height: 30px; font-size: 19px; }
  .dsh-invest-ticket-size-step::after { content: ""; position: absolute; inset: -5px -3px; }
  .dsh-invest-ticket[data-ticket-kind="perp"] .dsh-invest-ticket-price,
  .dsh-invest-ticket[data-ticket-kind="spot"] .dsh-invest-ticket-price {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px 4px;
  }
  .dsh-invest-ticket-price-label { overflow-wrap: anywhere; }
  .dsh-invest-ticket[data-ticket-kind="perp"] .dsh-invest-ticket-price-label,
  .dsh-invest-ticket[data-ticket-kind="spot"] .dsh-invest-ticket-price-label { grid-column: 1 / -1; }
  .dsh-invest-ticket-price input { width: 100%; padding: 0; }
  .dsh-invest-ticket-price { min-height: 36px; box-sizing: border-box; padding: 4px 6px; gap: 4px; }
}
@container (max-width: 380px) {
  .dsh-invest-ticket[data-prediction] .dsh-invest-ticket-header { flex-wrap: wrap; gap: 4px; }
  .dsh-invest-ticket[data-prediction] .dsh-invest-ticket-symbol { flex-basis: 100%; max-width: none; }
  .dsh-invest-ticket[data-prediction] .dsh-invest-ticket-header .dsh-invest-ticket-ticker {
    display: flex; flex-basis: 100%; max-width: none; flex-direction: row; justify-content: space-between; align-items: center;
    flex-wrap: wrap; padding-block: 3px;
  }
  .dsh-invest-ticket-header .dsh-invest-ticket-ticker-head [data-ticket-ticker-last] { font-size: 13px; }
  .dsh-invest-ticket-header .dsh-invest-ticket-ticker-head [data-tone] { font-size: 11px; }
  .dsh-invest-ticket-header .dsh-invest-ticket-ticker-head span { overflow: hidden; text-overflow: ellipsis; }
  .dsh-invest-ticket-ob-mid-price { font-size: 16px; }
  .dsh-invest-ticket-header .dsh-invest-ticket-product-badge { padding-inline: 2px; }
  .dsh-invest-ticket-header .dsh-invest-ticket-symbol-trigger { padding-inline: 5px; }
  .dsh-invest-ticket-tpsl-fields { grid-template-columns: 1fr; }
  .dsh-invest-ticket-book-head b { white-space: nowrap; }
  .dsh-invest-ticket-book-head span { font-size: 8px; }
}
.dsh-invest-ticket-depth-toggle { display: none; }
@container (max-width: 320px) {
  .dsh-invest-ticket-layout { grid-template-columns: minmax(0, 1fr); }
  .dsh-invest-ticket-layout .dsh-invest-ticket-depth-toggle {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-radius: 6px;
    padding: 0 8px;
    height: 32px;
    font-size: 11px;
    border: 1px solid var(--tk-line);
    background: var(--tk-bg-2);
    color: var(--tk-muted);
  }
  .dsh-invest-ticket-depth-toggle[aria-expanded="true"] svg { transform: rotate(180deg); }
  .dsh-invest-ticket-depth-toggle[aria-expanded="false"] ~ .dsh-invest-ticket-market-rail { display: none; }
  .dsh-invest-ticket-market-rail { grid-row: 2; }
}
@keyframes dsh-invest-ticket-ob-tick {
  from { background-color: color-mix(in srgb, var(--tk-text) 12%, transparent); }
  to { background-color: transparent; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-invest-ticket-ob-depth,
  .dsh-invest-ticket-ob-foot-bar i { transition: none; }
  .dsh-invest-ticket-ob-price,
  .dsh-invest-ticket-ob-qty,
  .dsh-invest-ticket-ob-mid-price,
  .dsh-invest-ticket-ob-mid-spread { animation: none; }
}
.dsh-invest-ticket-amend-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 7px 9px;
  border: 1px solid color-mix(in srgb, var(--tk-blue) 35%, var(--tk-line));
  border-radius: 10px;
  background: color-mix(in srgb, var(--tk-blue) 8%, var(--tk-bg-2));
}
.dsh-invest-ticket-amend-title { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 7px; min-width: 0; }
.dsh-invest-ticket-amend-kicker { color: var(--tk-blue); font-size: 10px; font-weight: 700; letter-spacing: .03em; }
.dsh-invest-ticket-amend-title strong { font-size: 13px; font-weight: 600; }
.dsh-invest-ticket-amend-lock { color: var(--tk-muted); font-size: 10px; }
.dsh-invest-ticket-amend-id { color: var(--tk-dim); font-family: var(--tk-mono); font-size: 9px; }
.dsh-invest-ticket-amend-cancel {
  margin-left: auto;
  flex: 0 0 auto;
  padding: 3px 7px;
  border: 1px solid var(--tk-line);
  border-radius: 7px;
  background: transparent;
  color: var(--tk-muted);
  font-size: 10px;
}
.dsh-invest-ticket-amend-cancel:hover { border-color: var(--tk-line-2); color: var(--tk-text); }
.dsh-invest-ticket-amend-was { color: var(--tk-dim); font-size: 9.5px; font-weight: 400; }
.dsh-invest-ticket-amend-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 3px 10px;
  padding: 5px 8px;
  border-left: 2px solid color-mix(in srgb, var(--tk-blue) 55%, var(--tk-line));
  border-radius: 0 6px 6px 0;
  background: color-mix(in srgb, var(--tk-blue) 6%, transparent);
  color: var(--tk-text);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-ticket-amend-summary-title { color: var(--tk-dim); font-size: 9px; letter-spacing: .03em; }
.dsh-invest-ticket-amend-hint { color: var(--tk-dim); font-size: 10px; }
.dsh-invest-ticket[data-ticket-amend="true"] .dsh-invest-ticket-submit { background: var(--tk-blue); color: #fff; }

.dsh-invest-ticket-crypto-book {
  --book-panel: var(--dsw-alias-bg-layer-1, #141922);
  --book-card: color-mix(in srgb, var(--dsw-alias-label-primary, #e9eef7) 6%, var(--book-panel));
  --book-line: var(--dsw-alias-border-l2, #242c37);
  --book-text: var(--dsw-alias-label-primary, #e9eef7);
  --book-muted: var(--dsw-alias-label-secondary, #9aa7b8);
  --book-dim: var(--dsw-alias-label-tertiary, #687587);
  --book-up: var(--dsh-detail-up, var(--dsh-invest-up, #f6465d));
  --book-down: var(--dsh-detail-down, var(--dsh-invest-down, #0ecb81));
  --book-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  line-height: 1.3;
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0,1fr);
}
.dsh-invest-ticket-crypto-book * { box-sizing: border-box; }
.dsh-invest-ticket-crypto-book button,
.dsh-invest-ticket-crypto-book select { cursor: pointer; }
.dsh-invest-ticket-crypto-book-funding {
  display: grid;
  gap: 2px;
  text-align: end;
  color: var(--book-muted);
  font-size: 11px;
}
.dsh-invest-ticket-crypto-book-funding b { color: var(--book-text); font-size: 12px; font-weight: 500; }
.dsh-invest-ticket-crypto-book-head { display: flex; justify-content: space-between; gap: 4px; padding: 7px 6px; color: var(--book-muted); font-size: 11px; }
.dsh-invest-ticket-crypto-book-head small { display: block; font-size: inherit; }
.dsh-invest-ticket-crypto-book-head span:last-child { text-align: right; }
.dsh-invest-ticket-crypto-book-asks,
.dsh-invest-ticket-crypto-book-bids { display: grid; }
.dsh-invest-ticket-crypto-book-row {
  position: relative;
  z-index: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 21px;
  padding-inline: 6px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-ticket-crypto-book-row > span { position: relative; z-index: 1; }
.dsh-invest-ticket-crypto-book-depth { position: absolute; right: 0; top: 0; bottom: 0; z-index: 0; transition: width .3s ease; }
.dsh-invest-ticket-crypto-book-depth[data-side="ask"] { background: color-mix(in srgb, var(--book-down) 12%, transparent); }
.dsh-invest-ticket-crypto-book-depth[data-side="bid"] { background: color-mix(in srgb, var(--book-up) 12%, transparent); }
.dsh-invest-ticket-crypto-book-price[data-side="ask"] { color: var(--book-down); }
.dsh-invest-ticket-crypto-book-price[data-side="bid"] { color: var(--book-up); }
.dsh-invest-ticket-crypto-book-qty { color: var(--book-text); }
.dsh-invest-ticket-crypto-book-mid { display: grid; justify-items: center; gap: 3px; padding: 9px 0; }
.dsh-invest-ticket-crypto-book-mid:has(.dsh-invest-ticket-ob-pick) { padding: 4px 0; }
.dsh-invest-ticket-crypto-book-mid .dsh-invest-ticket-ob-pick { width: 100%; min-height: 24px; }
.dsh-invest-ticket-crypto-book-mid b { font-size: clamp(16px, 5.6cqi, 21px); font-weight: 700; letter-spacing: -.03em; line-height: 1.1; }
.dsh-invest-ticket-crypto-book-mid b[data-tone="up"] { color: var(--book-up); }
.dsh-invest-ticket-crypto-book-mid b[data-tone="down"] { color: var(--book-down); }
.dsh-invest-ticket-crypto-book-mid b[data-tone="flat"] { color: var(--book-text); }
.dsh-invest-ticket-crypto-book-mark { color: var(--book-muted); font-size: 11px; }
.dsh-invest-ticket-crypto-book-empty { padding: 18px 0; color: var(--book-dim); font-size: 11px; text-align: center; }
.dsh-invest-ticket-crypto-book-ratio { display: flex; align-items: center; gap: 6px; padding: 7px 0 3px; font-family: var(--book-mono); font-size: 10.5px; }
.dsh-invest-ticket-crypto-book-ratio > span[data-side="bid"] { color: var(--book-up); }
.dsh-invest-ticket-crypto-book-ratio > span[data-side="ask"] { color: var(--book-down); }
.dsh-invest-ticket-crypto-book-ratio-bar { flex: 1 1 auto; display: flex; height: 5px; overflow: hidden; border-radius: 999px; background: var(--book-line); }
.dsh-invest-ticket-crypto-book-ratio-bar i { display: block; height: 100%; background: var(--book-up); transition: width .3s ease; }
.dsh-invest-ticket-crypto-book-ratio-bar b { display: block; flex: 1; height: 100%; background: var(--book-down); }
.dsh-invest-ticket-crypto-book-foot { display: flex; align-items: center; gap: 6px; padding: 4px 0 0; }
.dsh-invest-ticket-crypto-book-step { flex: 1 1 auto; min-width: 0; }
.dsh-invest-ticket-crypto-book .dsh-invest-ticket-crypto-book-step select {
  width: 100%;
  height: 26px;
  padding: 1px 12px 0 4px;
  line-height: 1;
  border: 0;
  border-radius: 6px;
  background: var(--book-card) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23687587' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 8px center / 11px;
  color: var(--book-text);
  font-family: var(--book-mono);
  font-size: 11.5px;
  appearance: none;
}
.dsh-invest-ticket-crypto-book-step option { background: var(--book-panel); color: var(--book-text); }
.dsh-invest-ticket-crypto-book-foot .dsh-invest-ticket-crypto-book-depth-toggle {
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr;
  gap: 2px;
  padding: 6px;
  border: 0;
  border-radius: 8px;
  background: var(--book-card);
}
.dsh-invest-ticket-crypto-book-depth-toggle i,
.dsh-invest-ticket-crypto-book-depth-toggle b { display: block; border-radius: 1px; }
.dsh-invest-ticket-crypto-book-depth-toggle i[data-side="ask"] { background: var(--book-down); }
.dsh-invest-ticket-crypto-book-depth-toggle b[data-side="bid"] { background: var(--book-up); }
.dsh-invest-ticket-crypto-book-depth-toggle[aria-pressed="false"] i,
.dsh-invest-ticket-crypto-book-depth-toggle[aria-pressed="false"] b { opacity: .35; }
@container (max-width: 480px) {
  .dsh-invest-ticket-crypto-book-row { min-height: 20px; gap: 3px; }
}
@container (max-width: 350px) {
  .dsh-invest-ticket-crypto-book-row { font-size: 11px; }
  .dsh-invest-ticket-crypto-book-funding b { font-size: 10.5px; letter-spacing: -.025em; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-invest-ticket-crypto-book-depth,
  .dsh-invest-ticket-crypto-book-ratio-bar i { transition: none; }
}
`;

const injected = new WeakSet<Document>();

export function ensureTicketStyles(doc: Document = document): () => void {
  if (injected.has(doc)) return () => undefined;
  injected.add(doc);
  const style = doc.createElement('style');
  style.setAttribute('data-dsh-invest-executor', 'ticket');
  style.textContent = TICKET_CSS;
  doc.head.appendChild(style);
  return () => { style.remove(); injected.delete(doc); };
}
