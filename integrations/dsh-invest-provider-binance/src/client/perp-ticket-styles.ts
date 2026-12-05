/**
 * Binance 永续票据的样式表。
 *
 * 与 provider 卡片一样按 `Document` 注入一次：provider 的 client bundle 里没有
 * 构建期 CSS 出口，而这张表单的字段数量已经不适合继续用内联样式堆。
 *
 * 顶层选择器一律以 `.dsh-invest-binance-perp` 开头，颜色只读宿主令牌并带 fallback。
 * 响应式用 `@container`：根节点自己就是容器，窄 dock 里订单簿落到表单下面。
 *
 * @module dsh-invest-provider-binance/client/perp-ticket-styles
 */

export const BINANCE_PERP_CSS = `
.dsh-invest-binance-perp {
  --bp-bg: var(--dsw-alias-bg-layer-1, #141922);
  --bp-bg-2: var(--dsw-alias-bg-layer-2, #191f29);
  --bp-bg-3: var(--dsw-alias-bg-layer-3, #1f2632);
  --bp-line: var(--dsw-alias-border-l2, #242c37);
  --bp-line-2: var(--dsw-alias-border-l3, #303947);
  --bp-text: var(--dsw-alias-label-primary, #e9eef7);
  --bp-muted: var(--dsw-alias-label-secondary, #9aa7b8);
  --bp-dim: var(--dsw-alias-label-tertiary, #687587);
  --bp-green: var(--dsw-alias-state-success-primary, #0ecb81);
  --bp-red: var(--dsw-alias-state-error-primary, #f6465d);
  --bp-amber: var(--dsw-alias-state-warn-primary, #f0b90b);
  --bp-blue: var(--dsw-alias-state-business-primary, #5b9cff);
  --bp-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  /* 共享 OrderBook 的变量定义在 dsh-invest-ticket 上；这张票据的根是另一个类，
     不补一份的话盘口涨跌色会拿到无效的 var(--tk-red) 而退回黑色。 */
  --tk-bg: var(--bp-bg);
  --tk-bg-2: var(--bp-bg-2);
  --tk-bg-3: var(--bp-bg-3);
  --tk-line: var(--bp-line);
  --tk-line-2: var(--bp-line-2);
  --tk-text: var(--bp-text);
  --tk-muted: var(--bp-muted);
  --tk-dim: var(--bp-dim);
  --tk-green: var(--bp-green);
  --tk-red: var(--bp-red);
  --tk-amber: var(--bp-amber);
  --tk-blue: var(--bp-blue);
  --tk-mono: var(--bp-mono);
  container-type: inline-size;
  min-width: 0;
  color: var(--bp-text);
  font-size: 12px;
}
.dsh-invest-binance-perp *,
.dsh-invest-binance-perp *::before,
.dsh-invest-binance-perp *::after { box-sizing: border-box; }
.dsh-invest-binance-perp button,
.dsh-invest-binance-perp input,
.dsh-invest-binance-perp select { font: inherit; color: inherit; }
.dsh-invest-binance-perp button { cursor: pointer; }
.dsh-invest-binance-perp-head { display: grid; gap: 6px; min-width: 0; }
.dsh-invest-binance-perp-symbol { display: flex; align-items: stretch; gap: 6px; min-width: 0; }
.dsh-invest-binance-perp-symbol-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 9px;
  border: 1px solid var(--bp-line);
  border-radius: 9px;
  background: var(--bp-bg-2);
  color: var(--bp-text);
  text-align: left;
}
.dsh-invest-binance-perp-symbol-main:hover:not(:disabled) { border-color: var(--bp-line-2); }
.dsh-invest-binance-perp-symbol-main:disabled { cursor: progress; opacity: .7; }
.dsh-invest-binance-perp-mark {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: color-mix(in srgb, var(--bp-amber) 14%, var(--bp-bg-3));
  color: var(--bp-amber);
  font-size: 9px;
  font-weight: 700;
}
.dsh-invest-binance-perp-symbol-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--bp-text);
  font-family: var(--bp-mono);
  font-size: 13.5px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-binance-perp-badge {
  flex: 0 0 auto;
  padding: 1px 5px;
  border: 1px solid var(--bp-line);
  border-radius: 4px;
  background: var(--bp-bg);
  color: var(--bp-muted);
  font-size: 8px;
  line-height: 1.5;
}
.dsh-invest-binance-perp-symbol-chevron { flex: 0 0 auto; width: 11px; height: 11px; color: var(--bp-dim); }
.dsh-invest-binance-perp-symbol-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 30px;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--bp-text);
  font-family: var(--bp-mono);
  font-size: 13px;
  font-weight: 650;
  appearance: none;
}
.dsh-invest-binance-perp-symbol-input option { background: var(--bp-bg); color: var(--bp-text); }
.dsh-invest-binance-perp-open {
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--bp-line);
  border-radius: 9px;
  background: var(--bp-bg-2);
  color: var(--bp-dim);
}
.dsh-invest-binance-perp-open:hover:not(:disabled) { border-color: var(--bp-line-2); color: var(--bp-text); }
.dsh-invest-binance-perp-open:disabled { opacity: .5; cursor: default; }
.dsh-invest-binance-perp-open svg { width: 13px; height: 13px; }
.dsh-invest-binance-perp-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; color: var(--bp-dim); font-size: 9px; line-height: 1.4; }
.dsh-invest-binance-perp-meta b { color: var(--bp-muted); font-weight: 500; }
.dsh-invest-binance-perp-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(150px, 1fr);
  align-items: stretch;
  gap: 10px;
  min-width: 0;
}
.dsh-invest-binance-perp[data-book="none"] .dsh-invest-binance-perp-layout { grid-template-columns: minmax(0, 1fr); }
.dsh-invest-binance-perp-form { display: grid; align-content: start; gap: 5px; min-width: 0; }
.dsh-invest-binance-perp-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--bp-line);
  border-radius: 9px;
  background: var(--bp-bg-2);
}
.dsh-invest-binance-perp-tab {
  height: 27px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--bp-dim);
  font-size: 11.5px;
  font-weight: 600;
}
.dsh-invest-binance-perp-tab:hover { color: var(--bp-text); }
.dsh-invest-binance-perp-tab[aria-pressed="true"] { background: var(--bp-bg-3); color: var(--bp-text); }
.dsh-invest-binance-perp-chips { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.dsh-invest-binance-perp-chip {
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--bp-line);
  border-radius: 6px;
  background: var(--bp-bg-2);
  color: var(--bp-muted);
  font-family: var(--bp-mono);
  font-size: 10px;
}
.dsh-invest-binance-perp-select {
  position: relative;
  display: flex;
  align-items: center;
  height: 34px;
  border: 1px solid var(--bp-line);
  border-radius: 9px;
  background: var(--bp-bg-2);
}
.dsh-invest-binance-perp-select:focus-within { border-color: var(--bp-line-2); }
.dsh-invest-binance-perp-select select {
  width: 100%;
  height: 100%;
  padding: 0 28px 0 10px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--bp-text);
  font-size: 12px;
  font-weight: 550;
  appearance: none;
}
.dsh-invest-binance-perp-select select option { background: var(--bp-bg); color: var(--bp-text); }
.dsh-invest-binance-perp-select-chevron { position: absolute; right: 9px; width: 11px; height: 11px; color: var(--bp-dim); pointer-events: none; }
.dsh-invest-binance-perp-field {
  display: grid;
  gap: 1px;
  padding: 4px 9px 5px;
  border: 1px solid var(--bp-line);
  border-radius: 9px;
  background: var(--bp-bg-2);
}
.dsh-invest-binance-perp-field:focus-within { border-color: var(--bp-line-2); }
.dsh-invest-binance-perp-field-label { color: var(--bp-dim); font-size: 9.5px; }
.dsh-invest-binance-perp-field-label-row { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; min-width: 0; }
.dsh-invest-binance-perp-field-label-row > span:first-child { flex: 0 0 auto; }
.dsh-invest-binance-perp-last { overflow: hidden; color: var(--bp-dim); font-family: var(--bp-mono); font-size: 8.5px; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-binance-perp-field-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-invest-binance-perp-input {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--bp-text);
  font-family: var(--bp-mono);
  font-size: 18px;
  font-weight: 500;
  letter-spacing: -.02em;
  text-align: right;
}
.dsh-invest-binance-perp-input::placeholder { color: var(--bp-dim); font-size: 14px; }
.dsh-invest-binance-perp-unit { color: var(--bp-dim); font-size: 9.5px; }
.dsh-invest-binance-perp-best {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--bp-line);
  border-radius: 6px;
  background: var(--bp-bg);
  color: var(--bp-muted);
  font-size: 9.5px;
  white-space: nowrap;
}
.dsh-invest-binance-perp-best:hover:not(:disabled) { border-color: var(--bp-line-2); color: var(--bp-text); }
.dsh-invest-binance-perp-best:disabled { opacity: .45; cursor: default; }
.dsh-invest-binance-perp-unit-select {
  flex: 0 0 auto;
  height: 26px;
  padding: 0 20px 0 7px;
  border: 1px solid var(--bp-line);
  border-radius: 6px;
  background: var(--bp-bg) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23687587' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 5px center / 9px;
  color: var(--bp-muted);
  font-family: var(--bp-mono);
  font-size: 10px;
  appearance: none;
}
.dsh-invest-binance-perp-unit-select option { background: var(--bp-bg); color: var(--bp-text); }
.dsh-invest-binance-perp-slider { display: grid; gap: 0; padding: 1px 2px 0; }
.dsh-invest-binance-perp-slider input {
  width: 100%;
  height: 16px;
  margin: 0;
  background: transparent;
  appearance: none;
  cursor: pointer;
}
.dsh-invest-binance-perp-slider input::-webkit-slider-runnable-track { height: 3px; border-radius: 999px; background: var(--bp-line-2); }
.dsh-invest-binance-perp-slider input::-moz-range-track { height: 3px; border-radius: 999px; background: var(--bp-line-2); }
.dsh-invest-binance-perp-slider input::-webkit-slider-thumb {
  width: 11px;
  height: 11px;
  margin-top: -4px;
  border: 1px solid var(--bp-bg);
  border-radius: 999px;
  background: var(--bp-text);
  appearance: none;
}
.dsh-invest-binance-perp-slider input::-moz-range-thumb { width: 11px; height: 11px; border: 1px solid var(--bp-bg); border-radius: 999px; background: var(--bp-text); }
.dsh-invest-binance-perp-slider-marks { display: flex; justify-content: space-between; color: var(--bp-dim); font-family: var(--bp-mono); font-size: 8px; }
.dsh-invest-binance-perp-hint { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; min-width: 0; color: var(--bp-dim); font-family: var(--bp-mono); font-size: 9px; }
.dsh-invest-binance-perp-hint b { color: var(--bp-muted); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-binance-perp-available { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 0 2px; color: var(--bp-dim); font-size: 10px; }
.dsh-invest-binance-perp-available b { color: var(--bp-muted); font-family: var(--bp-mono); font-size: 10.5px; font-weight: 500; }
.dsh-invest-binance-perp-available b[data-empty] { color: var(--bp-dim); }
.dsh-invest-binance-perp-check { display: flex; align-items: center; gap: 6px; padding: 1px 2px; color: var(--bp-muted); font-size: 10.5px; cursor: pointer; user-select: none; }
.dsh-invest-binance-perp-check input { width: 13px; height: 13px; margin: 0; accent-color: var(--bp-amber); cursor: pointer; }
.dsh-invest-binance-perp-tpsl { display: grid; gap: 5px; }
.dsh-invest-binance-perp-tpsl-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.dsh-invest-binance-perp-tpsl-field {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  padding: 5px 8px;
  border: 1px solid var(--bp-line);
  border-radius: 7px;
  background: var(--bp-bg-2);
}
.dsh-invest-binance-perp-tpsl-field > span:first-child { flex: 0 0 auto; color: var(--bp-dim); font-size: 9px; }
.dsh-invest-binance-perp-tpsl-field input {
  width: 100%;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--bp-text);
  font-family: var(--bp-mono);
  font-size: 10.5px;
  text-align: right;
}
.dsh-invest-binance-perp-tpsl-unit { flex: 0 0 auto; color: var(--bp-dim); font-size: 8.5px; }
.dsh-invest-binance-perp-options { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; min-width: 0; }
.dsh-invest-binance-perp-tif { display: flex; align-items: center; gap: 5px; margin-left: auto; color: var(--bp-dim); font-size: 9.5px; }
.dsh-invest-binance-perp-tif select {
  height: 24px;
  padding: 0 18px 0 6px;
  border: 1px solid var(--bp-line);
  border-radius: 6px;
  background: var(--bp-bg-2) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23687587' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 4px center / 9px;
  color: var(--bp-muted);
  font-family: var(--bp-mono);
  font-size: 9.5px;
  appearance: none;
}
.dsh-invest-binance-perp-tif select option { background: var(--bp-bg); color: var(--bp-text); }
.dsh-invest-binance-perp-switch {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--bp-dim);
  font-size: 9.5px;
  cursor: pointer;
  user-select: none;
}
.dsh-invest-binance-perp-switch input { width: 12px; height: 12px; margin: 0; accent-color: var(--bp-green); cursor: pointer; }
.dsh-invest-binance-perp-footer {
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: grid;
  gap: 4px;
  padding: 5px 0 1px;
  border-top: 1px solid var(--bp-line);
  background: var(--bp-bg);
}
.dsh-invest-binance-perp-summary {
  display: grid;
  grid-template-columns: auto 1fr auto 1fr;
  gap: 2px 8px;
  padding: 1px 2px;
  color: var(--bp-dim);
  font-size: 9.5px;
}
.dsh-invest-binance-perp-summary b { color: var(--bp-muted); font-family: var(--bp-mono); font-weight: 500; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-binance-perp-actions { display: grid; grid-template-columns: 1fr; gap: 6px; }
.dsh-invest-binance-perp-action {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 40px;
  border: 0;
  border-radius: 9px;
  font-size: 14px;
  font-weight: 650;
  line-height: 1;
}
.dsh-invest-binance-perp-action small { font-size: 9.5px; font-weight: 500; opacity: .78; }
.dsh-invest-binance-perp-action-long { background: var(--bp-green); color: #04130d; }
.dsh-invest-binance-perp-action-short { background: var(--bp-red); color: #22060b; }
.dsh-invest-binance-perp-action:hover:not(:disabled) { filter: brightness(1.04); }
.dsh-invest-binance-perp-action:disabled { opacity: .5; cursor: not-allowed; filter: none; }
.dsh-invest-binance-perp-error {
  margin: 0;
  padding: 4px 7px;
  border: 1px solid color-mix(in srgb, var(--bp-red) 30%, var(--bp-line));
  border-radius: 6px;
  background: color-mix(in srgb, var(--bp-red) 7%, transparent);
  color: var(--bp-red);
  font-size: 10.5px;
}
.dsh-invest-binance-perp-book { min-width: 0; }
@container (max-width: 500px) {
  .dsh-invest-binance-perp-summary { grid-template-columns: auto 1fr; }
  .dsh-invest-binance-perp-book .dsh-invest-ticket-ob-mid-spread { display: none; }
}
@container (max-width: 370px) {
  .dsh-invest-binance-perp-layout { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .dsh-invest-binance-perp-tpsl-fields { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-invest-binance-perp-action { transition: none; }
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
