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
.dsh-invest-binance-perp :is(button, select):disabled { cursor: default; opacity: .5; }
.dsh-invest-binance-perp option { background: var(--bp-panel); color: var(--bp-text); }
.dsh-invest-binance-perp :focus-visible { outline: 2px solid var(--bp-focus); outline-offset: -2px; }
.dsh-invest-binance-perp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--bp-line);
}
.dsh-invest-binance-perp-symbol { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-invest-binance-perp .dsh-invest-binance-perp-symbol-main {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  text-align: left;
  font-size: 15px;
  font-weight: 650;
}
.dsh-invest-binance-perp-symbol-name,
.dsh-invest-binance-perp-symbol-input {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  appearance: none;
}
.dsh-invest-binance-perp-symbol-code { color: var(--bp-dim); font: 10px var(--bp-mono); }
.dsh-invest-binance-perp-badge {
  flex: none;
  padding: 2px 5px;
  border-radius: 4px;
  color: var(--bp-muted);
  background: var(--bp-card);
  font-size: 10px;
  font-weight: 500;
}
.dsh-invest-binance-perp-chevron { flex: none; width: 13px; height: 13px; pointer-events: none; }
.dsh-invest-binance-perp .dsh-invest-binance-perp-open {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 7px;
  color: var(--bp-muted);
  background: var(--bp-card);
}
.dsh-invest-binance-perp-open svg { width: 16px; height: 16px; }
.dsh-invest-binance-perp-sub { display: grid; justify-items: end; gap: 1px; color: var(--bp-muted); font-size: 10px; text-align: right; }
.dsh-invest-binance-perp-change { font: 600 12px var(--bp-mono); }
.dsh-invest-binance-perp-change[data-tone="up"] { color: var(--dsh-invest-up, var(--bp-green)); }
.dsh-invest-binance-perp-change[data-tone="down"] { color: var(--dsh-invest-down, var(--bp-red)); }
.dsh-invest-binance-perp-change i { color: var(--bp-dim); font-size: 10px; font-style: normal; }
.dsh-invest-binance-perp-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  margin-top: 9px;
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
.dsh-invest-binance-perp-chips { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px; }
.dsh-invest-binance-perp-chip,
.dsh-invest-binance-perp-select {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--bp-line);
  border-radius: 7px;
  padding: 0 8px;
  min-height: 34px;
}
.dsh-invest-binance-perp-chip { font-size: 11px; justify-content: center; min-height: 30px; padding: 0 2px; }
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
.dsh-invest-binance-perp-chip:focus-within,
.dsh-invest-binance-perp-tif:focus-within,
.dsh-invest-binance-perp-select:focus-within,
.dsh-invest-binance-perp-field:focus-within { border-color: var(--bp-focus); }
.dsh-invest-binance-perp-tif select,
.dsh-invest-binance-perp-chip select,
.dsh-invest-binance-perp-type-select { position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%; }
.dsh-invest-binance-perp-select .dsh-invest-binance-perp-type-select { width: calc(100% - 34px); }
.dsh-invest-binance-perp-type-value { font-weight: 600; }
.dsh-invest-binance-perp-select .dsh-invest-binance-perp-type-info {
  position: relative;
  order: 1;
  flex: none;
  display: grid;
  place-items: center;
  color: var(--bp-muted);
  margin: 0 -8px 0 auto;
  width: 34px;
  height: 32px;
  border-left: 1px solid var(--bp-line);
}
.dsh-invest-binance-perp-type-info svg { width: 16px; height: 16px; }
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
  border: 1px solid var(--bp-line);
  border-radius: 8px;
  padding: 5px 9px;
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
.dsh-invest-binance-perp-field small,
.dsh-invest-binance-perp-field select { grid-area: 2 / 2; justify-self: end; font-size: 11px; }
.dsh-invest-binance-perp-field select { max-width: 76px; height: 24px; color: var(--bp-text); }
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
.dsh-invest-binance-perp-percent { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
.dsh-invest-binance-perp-percent button {
  height: 26px;
  font-size: 11px;
  border-radius: 6px;
  background: var(--bp-card);
}
.dsh-invest-binance-perp-percent button[aria-pressed="true"] { color: var(--bp-focus); background: color-mix(in srgb, var(--bp-focus) 10%, transparent); }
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
.dsh-invest-binance-perp-post input { width: 14px; height: 14px; accent-color: var(--bp-focus); }
.dsh-invest-binance-perp-actions-panel { display: grid; gap: 5px; padding-top: 6px; border-top: 1px solid var(--bp-line); }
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
  min-height: 36px;
  padding: 4px;
  border-radius: 8px;
  font-weight: 650;
  color: var(--bp-text);
}
.dsh-invest-binance-perp-actions .dsh-invest-binance-perp-action-long { background: color-mix(in srgb, var(--bp-green) 24%, var(--bp-panel)); color: var(--bp-green); }
.dsh-invest-binance-perp-actions .dsh-invest-binance-perp-action-short { background: color-mix(in srgb, var(--bp-red) 20%, var(--bp-panel)); color: var(--bp-red); }
.dsh-invest-binance-perp-actions button:enabled { color: white; }
.dsh-invest-binance-perp-actions .dsh-invest-binance-perp-action-long:enabled { background: #087c58; }
.dsh-invest-binance-perp-actions .dsh-invest-binance-perp-action-short:enabled { background: #c43850; }
.dsh-invest-binance-perp-book-col { min-width: 0; }
.dsh-invest-binance-perp-book {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0,1fr);
  border: 1px solid var(--bp-line);
  border-radius: 9px;
  overflow: hidden;
  padding: 8px 0;
}
.dsh-invest-binance-perp-book-funding {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 5px;
  padding: 0 8px 7px;
  border-bottom: 1px solid var(--bp-line);
  color: var(--bp-muted);
  font-size: 10px;
}
.dsh-invest-binance-perp-book-funding span { display: grid; gap: 2px; }
.dsh-invest-binance-perp-book-funding span:last-child { text-align: right; }
.dsh-invest-binance-perp-book-funding b { color: var(--bp-text); font-size: 11px; font-weight: 500; }
.dsh-invest-binance-perp-book-head { display: flex; align-items: baseline; justify-content: space-between; gap: 4px; padding: 6px 8px 4px; color: var(--bp-muted); font-size: 10px; }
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
  padding: 0 8px;
  font-family: var(--bp-mono);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-binance-perp-book-row > span { position: relative; z-index: 1; }
.dsh-invest-binance-perp-book-depth { position: absolute; right: 0; top: 0; bottom: 0; z-index: 0; transition: width .3s ease; }
.dsh-invest-binance-perp-book-depth[data-side="ask"] { background: color-mix(in srgb, var(--bp-red) 12%, transparent); }
.dsh-invest-binance-perp-book-depth[data-side="bid"] { background: color-mix(in srgb, var(--bp-green) 12%, transparent); }
.dsh-invest-binance-perp-book-price[data-side="ask"] { color: var(--bp-red); }
.dsh-invest-binance-perp-book-price[data-side="bid"] { color: var(--bp-green); }
.dsh-invest-binance-perp-book-qty { color: var(--bp-text); }
.dsh-invest-binance-perp-book-mid { display: grid; justify-items: center; gap: 2px; padding: 6px 2px; border-block: 1px solid var(--bp-line); }
.dsh-invest-binance-perp-book-mid b { font-family: var(--bp-mono); font-size: 17px; font-weight: 700; letter-spacing: -.03em; line-height: 1.1; }
.dsh-invest-binance-perp-book-mid b[data-tone="up"] { color: var(--dsh-invest-up, var(--bp-green)); }
.dsh-invest-binance-perp-book-mid b[data-tone="down"] { color: var(--dsh-invest-down, var(--bp-red)); }
.dsh-invest-binance-perp-book-mid b[data-tone="flat"] { color: var(--bp-text); }
.dsh-invest-binance-perp-book-mark { color: var(--bp-dim); font-family: var(--bp-mono); font-size: 10px; }
.dsh-invest-binance-perp-book-empty { padding: 18px 0; color: var(--bp-dim); font-size: 11px; text-align: center; }
.dsh-invest-binance-perp-book-ratio { display: flex; align-items: center; gap: 6px; padding: 7px 8px 3px; font-family: var(--bp-mono); font-size: 10.5px; }
.dsh-invest-binance-perp-book-ratio > span[data-side="bid"] { color: var(--bp-green); }
.dsh-invest-binance-perp-book-ratio > span[data-side="ask"] { color: var(--bp-red); }
.dsh-invest-binance-perp-book-ratio-bar { flex: 1 1 auto; display: flex; height: 5px; overflow: hidden; border-radius: 999px; background: var(--bp-line); }
.dsh-invest-binance-perp-book-ratio-bar i { display: block; height: 100%; background: var(--bp-green); transition: width .3s ease; }
.dsh-invest-binance-perp-book-ratio-bar b { display: block; flex: 1; height: 100%; background: var(--bp-red); }
.dsh-invest-binance-perp-book-foot { display: flex; align-items: center; gap: 6px; padding: 4px 8px 0; }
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
@container (max-width: 440px) {
  .dsh-invest-binance-perp-layout { gap: 8px; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }
  .dsh-invest-binance-perp-symbol-code { display: none; }
  .dsh-invest-binance-perp .dsh-invest-binance-perp-form { gap: 6px; }
  .dsh-invest-binance-perp-chips:has(.dsh-invest-binance-perp-chip-leverage) {
    grid-template-columns: minmax(0, 1fr) minmax(40px, .76fr) minmax(0, 1fr);
  }
  .dsh-invest-binance-perp-chip { font-size: 10px; gap: 3px; padding-inline: 1px; }
  .dsh-invest-binance-perp-field .dsh-invest-binance-perp-best { max-width: 62px; overflow-wrap: anywhere; line-height: 1; }
  .dsh-invest-binance-perp-type-value { font-size: 12px; }
  .dsh-invest-binance-perp-field { padding: 4px 7px; }
  .dsh-invest-binance-perp-book-row { min-height: 20px; font-size: 10px; padding: 0 6px; }
  .dsh-invest-binance-perp-book-head { font-size: 9px; padding-inline: 6px; }
  .dsh-invest-binance-perp-book-funding { padding-inline: 6px; gap: 3px; }
  .dsh-invest-binance-perp-book-funding b { font-size: 10px; }
  .dsh-invest-binance-perp-book-mid b { font-size: 15px; }
  .dsh-invest-binance-perp-stats, .dsh-invest-binance-perp-available { font-size: 10.5px; }
}
@container (max-width: 305px) {
  .dsh-invest-binance-perp-layout { grid-template-columns: minmax(0, 1fr); }
  .dsh-invest-binance-perp-head { flex-wrap: wrap; gap: 4px; }
  .dsh-invest-binance-perp-sub { display: flex; gap: 6px; flex-wrap: wrap; }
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
