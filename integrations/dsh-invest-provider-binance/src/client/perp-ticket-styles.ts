/**
 * Binance 永续票据的样式表。
 *
 * 与 provider 卡片一样按 `Document` 注入一次。风格按币安合约页：浅灰无边框卡片、
 * 大圆角、黑色主文字、灰标签；绿色多头/买盘、红色空头/卖盘。
 *
 * 顶层选择器一律以 `.dsh-invest-binance-perp` 开头，颜色只读宿主令牌并带 fallback。
 * 根节点自己就是容器，仅在极窄面板中把盘口放到表单下方。
 *
 * @module dsh-invest-provider-binance/client/perp-ticket-styles
 */

export const BINANCE_PERP_CSS = `
.dsh-invest-binance-perp {
  --bp-panel: var(--dsw-alias-bg-layer-1, #141922);
  --bp-card: color-mix(in srgb, var(--dsw-alias-label-primary, #e9eef7) 6%, var(--bp-panel));
  --bp-line: var(--dsw-alias-border-l2, #242c37);
  --bp-text: var(--dsw-alias-label-primary, #e9eef7);
  --bp-muted: var(--dsw-alias-label-secondary, #9aa7b8);
  --bp-dim: var(--dsw-alias-label-tertiary, #687587);
  --bp-green: var(--dsw-alias-state-success-primary, #0ecb81);
  --bp-red: var(--dsw-alias-state-error-primary, #f6465d);
  --bp-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --bp-focus: var(--dsw-alias-state-business-primary, #4277de);
  font-variant-numeric: tabular-nums;
  container-type: inline-size;
  min-width: 0;
  color: var(--bp-text);
  font-size: 12.5px;
  line-height: 1.3;
}
.dsh-invest-binance-perp *,
.dsh-invest-binance-perp *::before,
.dsh-invest-binance-perp *::after { box-sizing: border-box; }
.dsh-invest-binance-perp :is(button, select, input) {
  min-width: 0;
  min-height: 0;
  margin: 0;
  padding: 0;
  color: inherit;
  font: inherit;
  border: 0;
  background: transparent;
}
.dsh-invest-binance-perp :is(button, select) { cursor: pointer; }
.dsh-invest-binance-perp-quantity button,
.dsh-invest-binance-perp-percent button { -webkit-tap-highlight-color: transparent; }
.dsh-invest-binance-perp-quantity button:enabled:active,
.dsh-invest-binance-perp-percent button:enabled:active { color: var(--bp-focus); }
.dsh-invest-binance-perp :is(button, select):disabled { cursor: default; opacity: .5; }
.dsh-invest-binance-perp option { background: var(--bp-panel); color: var(--bp-text); }
.dsh-invest-binance-perp :focus-visible { outline: 2px solid var(--bp-focus); outline-offset: -2px; }
.dsh-invest-binance-perp-chevron { flex: none; width: 13px; height: 13px; pointer-events: none; }
.dsh-invest-binance-perp-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
  align-items: start;
  gap: 12px;
}
.dsh-invest-binance-perp[data-book="none"] .dsh-invest-binance-perp-layout { grid-template-columns: minmax(0, 1fr); }
.dsh-invest-binance-perp[data-book="none"] .dsh-invest-binance-perp-book-col { display: none; }
.dsh-invest-binance-perp .dsh-invest-binance-perp-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 7px;
  margin: 0;
  min-width: 0;
}
.dsh-invest-binance-perp-tabs,
.dsh-invest-binance-perp-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
.dsh-invest-binance-perp-tabs { background: var(--bp-card); border-radius: 9px; padding: 3px; gap: 3px; }
.dsh-invest-binance-perp-tabs button {
  display: grid;
  place-items: center;
  height: 30px;
  border-radius: 6px;
  color: var(--bp-muted);
  font-weight: 550;
}
.dsh-invest-binance-perp-tab[aria-pressed="true"] {
  color: var(--bp-text);
  background: var(--bp-panel);
  box-shadow: 0 1px 3px rgba(0,0,0,.10);
}
.dsh-invest-binance-perp-chips {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 5px;
}
.dsh-invest-binance-perp-chip {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 3px;
  background: var(--bp-card);
  border-radius: 7px;
  color: var(--bp-text);
  font-size: 12px;
  font-weight: 500;
}
.dsh-invest-binance-perp-chip:hover { background: color-mix(in srgb, var(--bp-text) 10%, var(--bp-panel)); }
.dsh-invest-binance-perp-chip:has(select:disabled) { color: var(--bp-dim); background: var(--bp-card); }
.dsh-invest-binance-perp-chip:focus-within { box-shadow: inset 0 0 0 2px var(--bp-focus); }
.dsh-invest-binance-perp-select {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: 8px;
  padding: 0 30px;
  background: var(--bp-card);
  text-align: center;
  min-height: 34px;
}
.dsh-invest-binance-perp-chip span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dsh-invest-binance-perp-chip::after,
.dsh-invest-binance-perp-tif::after {
  content: "";
  width: 4px;
  height: 4px;
  flex: none;
  margin-top: -3px;
  border: solid var(--bp-muted);
  border-width: 0 1px 1px 0;
  transform: rotate(45deg);
}
.dsh-invest-binance-perp-tif:focus-within,
.dsh-invest-binance-perp-select:focus-within,
.dsh-invest-binance-perp-quantity:focus-within,
.dsh-invest-binance-perp-field:focus-within { border-color: var(--bp-focus); }
.dsh-invest-binance-perp-tif select,
.dsh-invest-binance-perp-chip select,
.dsh-invest-binance-perp-type-select { position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%; }
.dsh-invest-binance-perp-select .dsh-invest-binance-perp-type-select { left: 32px; width: calc(100% - 32px); }
.dsh-invest-binance-perp-type-value { font-size: 14px; font-weight: 550; }
.dsh-invest-binance-perp-select .dsh-invest-binance-perp-type-info {
  position: absolute;
  left: 0;
  display: grid;
  place-items: center;
  color: var(--bp-muted);
  width: 32px;
  height: 32px;
}
.dsh-invest-binance-perp-select .dsh-invest-binance-perp-chevron { position: absolute; right: 10px; color: var(--bp-muted); }
.dsh-invest-binance-perp-type-info svg { width: 16px; height: 16px; }
.dsh-invest-binance-perp-sheet {
  width: min(100%, 460px);
  max-width: 100%;
  max-height: min(82dvh, 670px);
  border: 0;
  border-radius: 18px;
  background: var(--bp-panel);
  color: var(--bp-text);
  padding: 0;
  overscroll-behavior: contain;
}
.dsh-invest-binance-perp-sheet::backdrop { background: rgb(0 0 0 / .48); }
.dsh-invest-binance-perp-sheet > div { display: grid; gap: 10px; padding: 0 16px max(16px, env(safe-area-inset-bottom)); }
.dsh-invest-binance-perp-sheet header {
  position: sticky;
  top: 0;
  background: var(--bp-panel);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 14px;
  font-size: 18px;
}
.dsh-invest-binance-perp-sheet header button { display: grid; place-items: center; width: 36px; height: 36px; }
.dsh-invest-binance-perp-sheet svg { width: 18px; height: 18px; }
.dsh-invest-binance-perp-sheet :is([data-ticket-type-choice], [data-ticket-source-choice]) {
  display: grid;
  gap: 4px;
  padding: 12px;
  border: 1px solid var(--bp-line);
  border-radius: 12px;
  text-align: start;
  font-size: 15px;
  scroll-margin-top: 60px;
}
.dsh-invest-binance-perp-sheet :is([data-ticket-type-choice], [data-ticket-source-choice])[aria-pressed="true"] {
  border-color: var(--bp-text);
  box-shadow: inset 0 0 0 1px var(--bp-text);
}
.dsh-invest-binance-perp-sheet :is([data-ticket-type-choice], [data-ticket-source-choice]) span { color: var(--bp-muted); font-size: 13px; line-height: 1.45; }
@media (max-width: 520px) {
  .dsh-invest-binance-perp-sheet { margin: auto auto 0; border-radius: 18px 18px 0 0; }
}
.dsh-invest-binance-perp-protect { display: grid; gap: 5px; min-width: 0; }
.dsh-invest-binance-perp-protect > div,
.dsh-invest-binance-perp-protect section > div,
.dsh-invest-binance-perp-protect :is(label, [data-ticket-source]) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  min-height: 28px;
}
.dsh-invest-binance-perp .dsh-invest-binance-perp-protect > label { justify-content: flex-start; cursor: pointer; }
.dsh-invest-binance-perp-protect input[type="checkbox"] { height: 16px; width: 16px; accent-color: var(--bp-text); }
.dsh-invest-binance-perp-protect [data-ticket-source] { padding: 0 4px; }
.dsh-invest-binance-perp-protect svg { width: 13px; height: 13px; }
.dsh-invest-binance-perp-protect :is(small, section span) { font-size: 11px; color: var(--bp-muted); }
.dsh-invest-binance-perp-protect [data-ticket-slippage-bounds] { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 3px; color: var(--bp-text); }
.dsh-invest-binance-perp-protect small[role="status"] { color: var(--bp-red); }
.dsh-invest-binance-perp-protect-price { background: var(--bp-card); border-radius: 8px; padding-inline: 8px; }
.dsh-invest-binance-perp-protect-price input { width: 100%; height: 39px; font-size: 15px; font-weight: 550; }
.dsh-invest-binance-perp-protect-price input::placeholder { font-size: 12px; color: var(--bp-muted); font-weight: 400; }
.dsh-invest-binance-perp-protect-price select { height: 34px; flex: none; border-left: 1px solid var(--bp-line); padding-left: 6px; }
.dsh-invest-binance-perp-type-help,
.dsh-invest-binance-perp-notice,
.dsh-invest-binance-perp-error {
  margin: 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--bp-card);
  color: var(--bp-muted);
  font-size: 11px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.dsh-invest-binance-perp-error { color: var(--bp-red); background: color-mix(in srgb, var(--bp-red) 9%, transparent); }
.dsh-invest-binance-perp-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 1px 4px;
  border: 1px solid transparent;
  background: var(--bp-card);
  border-radius: 8px;
  padding: 4px 9px;
  color: var(--bp-muted);
  font-size: 11px;
}
.dsh-invest-binance-perp-field > span { grid-column: 1; line-height: 18px; }
.dsh-invest-binance-perp-field input {
  grid-row: 2;
  grid-column: 1;
  width: 100%;
  height: 24px;
  color: var(--bp-text);
  font: 550 16px var(--bp-mono);
  outline: none;
}
.dsh-invest-binance-perp-field input:focus-visible { outline: none; }
.dsh-invest-binance-perp-field input::placeholder { color: var(--bp-dim); font-weight: 400; }
.dsh-invest-binance-perp-field small { grid-area: 2 / 2; justify-self: end; font-size: 12px; }
.dsh-invest-binance-perp-field .dsh-invest-binance-perp-best {
  grid-area: 1 / 2;
  justify-self: end;
  height: 22px;
  margin: -2px -4px;
  padding: 0 4px;
  color: var(--bp-focus);
  font-size: 11px;
  font-weight: 550;
}
.dsh-invest-binance-perp-quantity {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) 30px minmax(0, auto);
  align-items: center;
  background: var(--bp-card);
  border-radius: 8px;
  border: 1px solid transparent;
}
.dsh-invest-binance-perp-quantity:not(:has(button)) label { grid-column: 1 / 4; }
.dsh-invest-binance-perp-quantity button { height: 44px; font-size: 20px; color: var(--bp-muted); }
.dsh-invest-binance-perp-quantity label { min-height: 44px; align-content: center; display: grid; text-align: center; color: var(--bp-muted); font-size: 11px; }
.dsh-invest-binance-perp-quantity input {
  width: 100%;
  color: var(--bp-text);
  font-size: 16px;
  font-weight: 550;
  text-align: center;
}
.dsh-invest-binance-perp-quantity input:focus-visible { outline: none; }
.dsh-invest-binance-perp-quantity input::placeholder { font-size: 13px; color: var(--bp-dim); font-weight: 400; }
.dsh-invest-binance-perp-quantity .dsh-invest-binance-perp-unit {
  height: 32px;
  max-width: 76px;
  font-size: 12px;
  font-weight: 550;
  border-left: 1px solid var(--bp-line);
  padding-inline: 6px 2px;
}
.dsh-invest-binance-perp-percent {
  position: relative;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  padding-top: 32px;
}
.dsh-invest-binance-perp-percent input {
  position: absolute;
  top: 7px;
  width: calc(80% + 16px);
  left: calc(10% - 8px);
  height: 26px;
  opacity: 0;
  cursor: pointer;
  touch-action: pan-y;
}
.dsh-invest-binance-perp-track {
  position: absolute;
  top: 20px;
  inset-inline: 10%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 2px;
  background: var(--bp-line);
  pointer-events: none;
}
.dsh-invest-binance-perp-track i:first-child { position: absolute; height: 100%; background: var(--bp-text); }
.dsh-invest-binance-perp-track i[data-filled], .dsh-invest-binance-perp-track b {
  width: 8px;
  height: 8px;
  margin-inline: -4px;
  background: var(--bp-panel);
  border: 1px solid var(--bp-line);
  transform: rotate(45deg);
  border-radius: 1px;
}
.dsh-invest-binance-perp-track i[data-filled="true"] { background: var(--bp-text); border-color: var(--bp-text); }
.dsh-invest-binance-perp-track b { position: absolute; width: 13px; height: 13px; margin: 0 -6.5px; border: 2px solid var(--bp-text); }
.dsh-invest-binance-perp-track span {
  position: absolute;
  bottom: 11px;
  transform: translateX(-50%);
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--bp-text);
  color: var(--bp-panel);
  font-size: 11px;
  visibility: hidden;
}
.dsh-invest-binance-perp-percent:has(input:is(:active,:focus-visible)) .dsh-invest-binance-perp-track span { visibility: visible; }
.dsh-invest-binance-perp-percent:has(input:disabled) .dsh-invest-binance-perp-track { opacity: .4; }
.dsh-invest-binance-perp-percent:has(input:focus-visible) .dsh-invest-binance-perp-track b { outline: 2px solid var(--bp-focus); outline-offset: 2px; }
.dsh-invest-binance-perp-percent button { height: 24px; border-radius: 5px; font-size: 11px; color: var(--bp-muted); }
.dsh-invest-binance-perp-percent button[aria-pressed="true"] { color: var(--bp-text); background: var(--bp-card); font-weight: 600; }
.dsh-invest-binance-perp-rules,
.dsh-invest-binance-perp-tif-row,
.dsh-invest-binance-perp-available {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 3px 6px;
  color: var(--bp-muted);
  font-size: 11px;
}
.dsh-invest-binance-perp-rules { font-size: 10px; }
.dsh-invest-binance-perp-tif {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid transparent;
  width: 62px;
  height: 29px;
  border-radius: 6px;
  padding: 0 4px;
  background: var(--bp-card);
  color: var(--bp-text);
}
.dsh-invest-binance-perp .dsh-invest-binance-perp-tif select:disabled,
.dsh-invest-binance-perp .dsh-invest-binance-perp-chip select:disabled { opacity: 0; }
.dsh-invest-binance-perp-tif:has(select:disabled) { color: var(--bp-dim); }
.dsh-invest-binance-perp-post { display: flex; align-items: center; gap: 5px; cursor: pointer; min-height: 28px; }
.dsh-invest-binance-perp-post input { width: 16px; height: 16px; accent-color: var(--bp-text); }
.dsh-invest-binance-perp-actions-panel { display: grid; gap: 5px; }
.dsh-invest-binance-perp-available button { display: flex; align-items: center; gap: 3px; min-height: 22px; }
.dsh-invest-binance-perp-available svg { width: 13px; height: 13px; }
.dsh-invest-binance-perp-stats {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: baseline;
  gap: 5px;
  font-size: 11px;
  color: var(--bp-muted);
}
.dsh-invest-binance-perp-available b,
.dsh-invest-binance-perp-stats b { font-weight: 500; color: var(--bp-text); text-align: right; overflow-wrap: anywhere; }
.dsh-invest-binance-perp-actions { margin-top: 3px; }
.dsh-invest-binance-perp-actions button {
  display: grid;
  align-content: center;
  min-height: 42px;
  font-size: 14px;
  padding: 4px;
  border-radius: 8px;
  font-weight: 650;
  color: var(--bp-text);
}
.dsh-invest-binance-perp-actions small { font-weight: 500; font-size: 11px; overflow-wrap: anywhere; }
.dsh-invest-binance-perp-actions button:disabled {
  opacity: 1;
  color: var(--bp-muted);
  background: color-mix(in srgb, var(--bp-green) 10%, var(--bp-panel));
}
.dsh-invest-binance-perp-actions .dsh-invest-binance-perp-action-short:disabled {
  background: color-mix(in srgb, var(--bp-red) 10%, var(--bp-panel));
}
.dsh-invest-binance-perp-actions button:enabled { color: white; }
.dsh-invest-binance-perp-actions .dsh-invest-binance-perp-action-long:enabled { background: #087c58; }
.dsh-invest-binance-perp-actions .dsh-invest-binance-perp-action-short:enabled { background: #c43850; }
.dsh-invest-binance-perp-book-col { min-width: 0; }
.dsh-invest-binance-perp-book {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0,1fr);
}
.dsh-invest-binance-perp-book-funding {
  display: grid;
  gap: 2px;
  text-align: end;
  color: var(--bp-muted);
  font-size: 11px;
}
.dsh-invest-binance-perp-book-funding b { color: var(--bp-text); font-size: 12px; font-weight: 500; }
.dsh-invest-binance-perp-book-head { display: flex; justify-content: space-between; gap: 4px; padding: 7px 0; color: var(--bp-muted); font-size: 11px; }
.dsh-invest-binance-perp-book-head small { display: block; font-size: inherit; }
.dsh-invest-binance-perp-book-head span:last-child { text-align: right; }
.dsh-invest-binance-perp-book-asks,
.dsh-invest-binance-perp-book-bids { display: grid; }
.dsh-invest-binance-perp-book-row {
  position: relative;
  z-index: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 21px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-binance-perp-book-row > span { position: relative; z-index: 1; }
.dsh-invest-binance-perp-book-depth { position: absolute; right: 0; top: 0; bottom: 0; z-index: 0; transition: width .3s ease; }
.dsh-invest-binance-perp-book-depth[data-side="ask"] { background: color-mix(in srgb, var(--bp-red) 12%, transparent); }
.dsh-invest-binance-perp-book-depth[data-side="bid"] { background: color-mix(in srgb, var(--bp-green) 12%, transparent); }
.dsh-invest-binance-perp-book-price[data-side="ask"] { color: var(--bp-red); }
.dsh-invest-binance-perp-book-price[data-side="bid"] { color: var(--bp-green); }
.dsh-invest-binance-perp-book-qty { color: var(--bp-text); }
.dsh-invest-binance-perp-book-mid { display: grid; justify-items: center; gap: 3px; padding: 9px 0; }
.dsh-invest-binance-perp-book-mid b { font-size: clamp(16px, 5.6cqi, 21px); font-weight: 700; letter-spacing: -.03em; line-height: 1.1; }
.dsh-invest-binance-perp-book-mid b[data-tone="up"] { color: var(--dsh-invest-up, var(--bp-green)); }
.dsh-invest-binance-perp-book-mid b[data-tone="down"] { color: var(--dsh-invest-down, var(--bp-red)); }
.dsh-invest-binance-perp-book-mid b[data-tone="flat"] { color: var(--bp-text); }
.dsh-invest-binance-perp-book-mark { color: var(--bp-muted); font-size: 11px; }
.dsh-invest-binance-perp-book-empty { padding: 18px 0; color: var(--bp-dim); font-size: 11px; text-align: center; }
.dsh-invest-binance-perp-book-ratio { display: flex; align-items: center; gap: 6px; padding: 7px 0 3px; font-family: var(--bp-mono); font-size: 10.5px; }
.dsh-invest-binance-perp-book-ratio > span[data-side="bid"] { color: var(--bp-green); }
.dsh-invest-binance-perp-book-ratio > span[data-side="ask"] { color: var(--bp-red); }
.dsh-invest-binance-perp-book-ratio-bar { flex: 1 1 auto; display: flex; height: 5px; overflow: hidden; border-radius: 999px; background: var(--bp-line); }
.dsh-invest-binance-perp-book-ratio-bar i { display: block; height: 100%; background: var(--bp-green); transition: width .3s ease; }
.dsh-invest-binance-perp-book-ratio-bar b { display: block; flex: 1; height: 100%; background: var(--bp-red); }
.dsh-invest-binance-perp-book-foot { display: flex; align-items: center; gap: 6px; padding: 4px 0 0; }
.dsh-invest-binance-perp-book-step { flex: 1 1 auto; min-width: 0; }
.dsh-invest-binance-perp-book-step select {
  width: 100%;
  height: 26px;
  padding: 1px 12px 0 4px;
  line-height: 1;
  border: 0;
  border-radius: 6px;
  background: var(--bp-card) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23687587' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 8px center / 11px;
  color: var(--bp-text);
  font-family: var(--bp-mono);
  font-size: 11.5px;
  appearance: none;
}
.dsh-invest-binance-perp-book-step option { background: var(--bp-panel); color: var(--bp-text); }
.dsh-invest-binance-perp-book-foot .dsh-invest-binance-perp-book-depth-toggle {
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
  background: var(--bp-card);
}
.dsh-invest-binance-perp-book-depth-toggle i,
.dsh-invest-binance-perp-book-depth-toggle b { display: block; border-radius: 1px; }
.dsh-invest-binance-perp-book-depth-toggle i[data-side="ask"] { background: var(--bp-red); }
.dsh-invest-binance-perp-book-depth-toggle b[data-side="bid"] { background: var(--bp-green); }
.dsh-invest-binance-perp-book-depth-toggle[aria-pressed="false"] i,
.dsh-invest-binance-perp-book-depth-toggle[aria-pressed="false"] b { opacity: .35; }
@container (max-width: 480px) {
  .dsh-invest-binance-perp-layout { gap: 12px; }
  .dsh-invest-binance-perp .dsh-invest-binance-perp-form { gap: 4px; }
  .dsh-invest-binance-perp-chip { gap: 4px; padding-inline: 2px; }
  .dsh-invest-binance-perp-field .dsh-invest-binance-perp-best { max-width: 62px; overflow-wrap: anywhere; line-height: 1; }
  .dsh-invest-binance-perp-field { padding: 3px 8px; }
  .dsh-invest-binance-perp-quantity[data-long="true"] { grid-template-columns: 28px minmax(0, 1fr) auto 28px; }
  .dsh-invest-binance-perp-quantity[data-long="true"] label { display: contents; }
  .dsh-invest-binance-perp-quantity[data-long="true"] label span { grid-area: 1 / 2; }
  .dsh-invest-binance-perp-quantity[data-long="true"] input { grid-area: 2 / 2 / 3 / 4; height: 22px; }
  .dsh-invest-binance-perp-quantity[data-long="true"] button { grid-row: 1 / 3; }
  .dsh-invest-binance-perp-quantity[data-long="true"] [data-ticket-increase] { grid-column: 4; }
  .dsh-invest-binance-perp-quantity[data-long="true"] .dsh-invest-binance-perp-unit { grid-area: 1 / 3; height: 22px; border: 0; }
  .dsh-invest-binance-perp-actions-panel { gap: 4px; }
  .dsh-invest-binance-perp-actions { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .dsh-invest-binance-perp-book-row { min-height: 20px; gap: 3px; }
  .dsh-invest-binance-perp-quantity .dsh-invest-binance-perp-unit { max-width: 58px; }
}
@container (max-width: 350px) {
  .dsh-invest-binance-perp-layout { gap: 8px; grid-template-columns: minmax(0, 1.38fr) minmax(0, 1fr); }
  .dsh-invest-binance-perp-chip { font-size: 11px; gap: 3px; }
  .dsh-invest-binance-perp-chip::after { display: none; }
  .dsh-invest-binance-perp-book-row { font-size: 11px; }
  .dsh-invest-binance-perp-book-funding b { font-size: 10.5px; letter-spacing: -.025em; }
  .dsh-invest-binance-perp-quantity input { font-size: 14px; }
  .dsh-invest-binance-perp-quantity { grid-template-columns: 26px minmax(0, 1fr) 26px auto; }
  .dsh-invest-binance-perp-quantity .dsh-invest-binance-perp-unit { font-size: 11px; padding-inline: 3px 0; }
}
@container (max-width: 275px) {
  .dsh-invest-binance-perp-layout { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-invest-binance-perp-book-depth,
  .dsh-invest-binance-perp-book-ratio-bar i { transition: none; }
}
`;

const injected = new WeakSet<Document>();

/** 每个 `Document` 只注入一次；返回的 disposer 允许测试/热重挂再注入。 */
export function ensureBinancePerpStyles(doc: Document = document): () => void {
  if (injected.has(doc)) return () => undefined;
  injected.add(doc);
  const style = doc.createElement('style');
  style.setAttribute('data-dsh-invest-provider', 'binance-perp-ticket');
  style.textContent = BINANCE_PERP_CSS;
  doc.head.appendChild(style);
  return () => {
    style.remove();
    injected.delete(doc);
  };
}
