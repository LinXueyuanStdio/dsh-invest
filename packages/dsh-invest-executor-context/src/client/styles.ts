/**
 * 「交易动态 + 动作」的作用域样式。
 *
 * 全部顶层选择器以 `.dsh-invest-executor-context` 开头:插件与宿主共享同一个
 * document,裸选择器会污染整个 DSH。响应式一律用容器查询——右侧栏会折叠、会拖拽,
 * 视口宽度在拖拽过程中一动也不动。
 *
 * @module dsh-invest-executor-context/client/styles
 */

const STYLE_ID = 'dsh-invest-executor-context';

export const DYNAMICS_CSS = `
.dsh-invest-executor-context {
  --ctx-line: var(--dsw-alias-border-l2, #e3e8ef);
  --ctx-line-soft: color-mix(in srgb, var(--dsw-alias-border-l2, #e3e8ef) 55%, transparent);
  --ctx-bg: var(--dsw-alias-bg-layer-1, #ffffff);
  --ctx-bg-2: var(--dsw-alias-bg-layer-2, #f6f8fb);
  --ctx-text: var(--dsw-alias-label-primary, #101827);
  --ctx-muted: var(--dsw-alias-label-secondary, #5d6b7e);
  --ctx-dim: var(--dsw-alias-label-tertiary, #8794a6);
  --ctx-ok: var(--dsw-alias-state-success-primary, #079b62);
  --ctx-bad: var(--dsw-alias-state-error-primary, #d92d4a);
  /* 盈亏的涨跌色跟随宿主设置；ok/bad 仍是状态语义。 */
  --ctx-up: var(--dsh-invest-up, var(--dsw-alias-state-error-primary, #d92d4a));
  --ctx-down: var(--dsh-invest-down, var(--dsw-alias-state-success-primary, #079b62));
  --ctx-warn: var(--dsw-alias-state-warn-primary, #b7791f);
  --ctx-info: var(--dsw-alias-state-business-primary, #2f6fed);
  --ctx-seg-1: #5b8def;
  --ctx-seg-2: #1fa971;
  --ctx-seg-3: #e0a13c;
  --ctx-seg-4: #9a7cf0;
  --ctx-seg-5: #d95c7a;
  --ctx-seg-6: #3aa6b9;
  container-type: inline-size;
  container-name: dsh-invest-act-root;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px 18px;
  color: var(--ctx-text);
  font-size: 13px;
  line-height: 1.45;
  min-width: 0;
}
.dsh-invest-executor-context *,
.dsh-invest-executor-context *::before,
.dsh-invest-executor-context *::after { box-sizing: border-box; }

/* ── 状态条 ───────────────────────────────────────────────────────── */
.dsh-invest-executor-context-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 16px;
  flex-wrap: wrap;
}
.dsh-invest-executor-context-headline {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.dsh-invest-executor-context-live {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex: none;
  background: var(--ctx-dim);
}
.dsh-invest-executor-context-live[data-tone="ok"] {
  background: var(--ctx-ok);
  box-shadow: 0 0 0 0 color-mix(in srgb, var(--ctx-ok) 45%, transparent);
  animation: dsh-invest-executor-context-pulse 2.4s ease-out infinite;
}
.dsh-invest-executor-context-live[data-tone="warn"] { background: var(--ctx-warn); }
.dsh-invest-executor-context-live[data-tone="bad"] { background: var(--ctx-bad); }
.dsh-invest-executor-context-title {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
  letter-spacing: 0.01em;
  white-space: nowrap;
}
.dsh-invest-executor-context-status {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--ctx-line);
  background: var(--ctx-bg-2);
  color: var(--ctx-muted);
  font-size: 11px;
  white-space: nowrap;
}
.dsh-invest-executor-context-status[data-tone="ok"] { color: var(--ctx-ok); border-color: color-mix(in srgb, var(--ctx-ok) 35%, var(--ctx-line)); }
.dsh-invest-executor-context-status[data-tone="warn"] { color: var(--ctx-warn); border-color: color-mix(in srgb, var(--ctx-warn) 35%, var(--ctx-line)); }
.dsh-invest-executor-context-status[data-tone="bad"] { color: var(--ctx-bad); border-color: color-mix(in srgb, var(--ctx-bad) 35%, var(--ctx-line)); }
.dsh-invest-executor-context-meta {
  display: flex;
  align-items: center;
  gap: 4px 10px;
  flex-wrap: wrap;
  color: var(--ctx-muted);
  font-size: 11px;
}
.dsh-invest-executor-context-meta-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.dsh-invest-executor-context-meta-item + .dsh-invest-executor-context-meta-item::before {
  content: "";
  width: 1px;
  height: 9px;
  background: var(--ctx-line);
  margin-right: 6px;
}
.dsh-invest-executor-context-meta-item[data-tone="warn"] { color: var(--ctx-warn); }
.dsh-invest-executor-context-meta-item[data-tone="bad"] { color: var(--ctx-bad); }
.dsh-invest-executor-context-executors {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.dsh-invest-executor-context-executor {
  width: 6px;
  height: 6px;
  border-radius: 2px;
  background: var(--ctx-ok);
}
.dsh-invest-executor-context-executor[data-health="degraded"] { background: var(--ctx-warn); }

/* ── KPI ──────────────────────────────────────────────────────────── */
.dsh-invest-executor-context-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.dsh-invest-executor-context-kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 9px 11px;
  border: 1px solid var(--ctx-line);
  border-radius: 9px;
  background: var(--ctx-bg);
}
.dsh-invest-executor-context-kpi-label {
  color: var(--ctx-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-invest-executor-context-kpi-value {
  font-size: 19px;
  font-weight: 650;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-invest-executor-context-kpi[data-tone="up"] .dsh-invest-executor-context-kpi-value { color: var(--ctx-up); }
.dsh-invest-executor-context-kpi[data-tone="down"] .dsh-invest-executor-context-kpi-value { color: var(--ctx-down); }
.dsh-invest-executor-context-kpi[data-tone="warn"] .dsh-invest-executor-context-kpi-value { color: var(--ctx-warn); }
.dsh-invest-executor-context-kpi-sub {
  color: var(--ctx-dim);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 交易详情与账户表共用页面的滚动容器。 */
.dsh-invest-executor-context[data-executor-dynamics] {
  gap: 16px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dsh-invest-executor-context[data-executor-dynamics] h3 { margin: 0; font-size: 13px; font-weight: 500; }
.dsh-invest-executor-context-analysis b, .dsh-invest-executor-context-activity b, .dsh-invest-executor-context-attention b,
.dsh-invest-executor-context-symbol b { font-weight: 500; }
.dsh-invest-executor-context-activity small, .dsh-invest-executor-context-analysis small, .dsh-invest-executor-context-position small, .dsh-invest-executor-context-heading small { font-size: 11px; color: var(--ctx-muted); }
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-heading button,
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-legend button,
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-position button,
.dsh-invest-executor-context[data-executor-dynamics] button[data-position-limit] {
  border: 0;
  border-radius: 6px;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}
.dsh-invest-executor-context[data-executor-dynamics] button:focus-visible { outline: 2px solid var(--ctx-info); outline-offset: 1px; }
.dsh-invest-executor-context-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
}
.dsh-invest-executor-context-heading > span { color: var(--ctx-muted); font-size: 11px; }
.dsh-invest-executor-context-heading > h3 { margin-right: auto; }
.dsh-invest-executor-context-heading small { margin-left: 5px; font-weight: 400; }
.dsh-invest-executor-context-switch {
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--ctx-muted) 8%, transparent);
}
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-heading .dsh-invest-executor-context-switch button {
  min-height: 26px;
  padding: 2px 9px;
  color: var(--ctx-muted);
  font-size: 12px;
}
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-heading .dsh-invest-executor-context-switch button[aria-pressed="true"] {
  color: var(--ctx-text);
  font-weight: 500;
  background: var(--ctx-bg);
  box-shadow: 0 1px 3px var(--ctx-line);
}
.dsh-invest-executor-context-analysis, .dsh-invest-executor-context-activity {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.dsh-invest-executor-context-analysis > section {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--ctx-line);
  border-radius: 12px;
  background: var(--ctx-bg);
}
.dsh-invest-executor-context-empty { margin: auto 0; padding: 18px 0; text-align: center; font-size: 12px; color: var(--ctx-muted); }
.dsh-invest-executor-context-composition {
  flex: 1;
  display: grid;
  grid-template-columns: 138px minmax(0, 1fr);
  gap: 14px;
  align-items: center;
}
.dsh-invest-executor-context-composition .dsh-invest-executor-context-act-donut-seg { stroke-width: 6; animation: none; }
.dsh-invest-executor-context-composition .dsh-invest-executor-context-act-donut-center b { font-size: 18px; }
.dsh-invest-executor-context-composition .dsh-invest-executor-context-act-donut-center span { color: var(--ctx-muted); font-size: 11px; }
.dsh-invest-executor-context-legend { min-width: 0; font-size: 12px; }
.dsh-invest-executor-context-legend > div {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px;
  padding: 5px 6px 9px;
  margin-bottom: 3px;
  border-bottom: 1px solid var(--ctx-line);
  color: var(--ctx-muted);
}
.dsh-invest-executor-context-legend > div b { font-size: 13px; color: var(--ctx-text); }
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-legend button {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto 50px;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 34px;
  padding: 5px 6px;
  text-align: right;
}
.dsh-invest-executor-context-legend button span:first-of-type { text-align: left; }
.dsh-invest-executor-context-legend button span:last-of-type { color: var(--ctx-muted); }
.dsh-invest-executor-context-legend i, .dsh-invest-executor-context-symbol > i { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-legend [data-highlight="true"],
.dsh-invest-executor-context-driver[data-highlight="true"] { background: color-mix(in srgb, var(--ctx-info) 9%, transparent); }
.dsh-invest-executor-context-breadth {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--ctx-line);
  color: var(--ctx-muted);
  font-size: 12px;
}
.dsh-invest-executor-context-breadth b { color: var(--ctx-text); margin-left: 4px; font-size: 13px; }
.dsh-invest-executor-context-driver {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(70px, 1.4fr) minmax(64px, .7fr);
  gap: 10px;
  align-items: center;
  min-height: 34px;
  padding: 2px 4px;
  border-radius: 6px;
  font-size: 12px;
}
.dsh-invest-executor-context-driver small { display: block; }
.dsh-invest-executor-context-driver > span:nth-child(2) {
  position: relative;
  height: 8px;
  background: color-mix(in srgb, var(--ctx-muted) 8%, transparent);
  border-radius: 3px;
}
.dsh-invest-executor-context-driver > span:nth-child(2)::after {
  content: "";
  position: absolute;
  left: 50%;
  top: -4px;
  bottom: -4px;
  width: 1px;
  background: var(--ctx-muted);
}
.dsh-invest-executor-context-driver i { position: absolute; left: 50%; height: 100%; background: var(--ctx-up); border-radius: 0 3px 3px 0; }
.dsh-invest-executor-context-driver[data-tone="down"] i { left: auto; right: 50%; background: var(--ctx-down); border-radius: 3px 0 0 3px; }
.dsh-invest-executor-context-driver b { text-align: right; font-size: 13px; }
.dsh-invest-executor-context-driver[data-tone="up"] b,
.dsh-invest-executor-context-pos-pnl[data-tone="up"] { color: var(--ctx-up); }
.dsh-invest-executor-context-driver[data-tone="down"] b,
.dsh-invest-executor-context-pos-pnl[data-tone="down"] { color: var(--ctx-down); }
.dsh-invest-executor-context-holdings > .dsh-invest-executor-context-heading { margin-bottom: 8px; }
.dsh-invest-executor-context-holdings ul { list-style: none; padding: 0; margin: 0; }
.dsh-invest-executor-context-holdings li { border-bottom: 1px solid var(--ctx-line); }
.dsh-invest-executor-context-position {
  display: grid;
  grid-template-columns: minmax(0, 2.65fr) minmax(0, 1fr) minmax(0, 1.65fr) repeat(2, minmax(0, 1.1fr)) 60px;
  gap: 8px;
  align-items: center;
  text-align: right;
  font-size: 13px;
  padding: 12px 10px;
}
.dsh-invest-executor-context-position[data-position-head] {
  color: var(--ctx-muted);
  padding-block: 8px;
  font-size: 11px;
  border-block: 1px solid var(--ctx-line);
}
.dsh-invest-executor-context-position > :first-child { text-align: left; }
.dsh-invest-executor-context-position small { display: block; margin-top: 2px; }
.dsh-invest-executor-context-position .dsh-invest-executor-context-margin {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  text-align: left;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-position [data-field] > small:first-child { display: none; }
.dsh-invest-executor-context-symbol { display: flex; gap: 8px; align-items: start; }
.dsh-invest-executor-context-symbol i { margin-top: 8px; }
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-symbol button { text-align: left; min-height: 24px; font-weight: 500; }
.dsh-invest-executor-context-symbol button:focus-visible, .dsh-invest-executor-context-symbol button:hover { text-decoration: underline; text-underline-offset: 3px; }
.dsh-invest-executor-context-pos-pnl { font-weight: 500; }
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-position button[data-position-details],
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-heading button[data-clear-position-filter] {
  min-height: 28px;
  padding: 3px 6px;
  border: 1px solid var(--ctx-line);
  color: var(--ctx-muted);
  font-size: 12px;
}
.dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-heading button[data-clear-position-filter] { color: var(--ctx-info); }
.dsh-invest-executor-context[data-executor-dynamics] button[data-position-limit] { width: 100%; min-height: 36px; color: var(--ctx-muted); font-size: 12px; }
.dsh-invest-executor-context-position button[data-position-details] { white-space: nowrap; }
.dsh-invest-executor-context-position button[data-position-details] svg { display: none; }
.dsh-invest-executor-context-holdings li > :nth-child(2) { margin-bottom: 12px; }
.dsh-invest-executor-context-activity > section { min-width: 0; }
.dsh-invest-executor-context-activity h3 { padding-bottom: 8px; }
.dsh-invest-executor-context-activity section > div, .dsh-invest-executor-context-attention > div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) minmax(64px, .7fr);
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-top: 1px solid var(--ctx-line);
  font-size: 12px;
}
.dsh-invest-executor-context-activity section > div > :last-child, .dsh-invest-executor-context-attention time { text-align: right; color: var(--ctx-muted); }
.dsh-invest-executor-context-activity span small { display: block; }
.dsh-invest-executor-context-activity time { font-size: 11px; }
.dsh-invest-executor-context-attention { padding-inline: 12px; border-left: 3px solid var(--ctx-warn); background: color-mix(in srgb, var(--ctx-warn) 7%, transparent); }
.dsh-invest-executor-context-attention > div { grid-template-columns: auto minmax(0, 1fr) auto; border: 0; }
.dsh-invest-executor-context-runtime { color: var(--ctx-muted); font-size: 12px; }
.dsh-invest-executor-context-runtime summary { cursor: pointer; padding-block: 4px; }
.dsh-invest-executor-context-runtime span { display: block; margin-block: 4px; }
@container dsh-invest-act-root (min-width: 870px) {
  .dsh-invest-executor-context-analysis, .dsh-invest-executor-context-activity { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-executor-context-analysis > :only-child, .dsh-invest-executor-context-activity > :only-child { grid-column: 1 / -1; }
}
@container (max-width: 380px) {
  .dsh-invest-executor-context-composition { grid-template-columns: 1fr; gap: 4px; }
  .dsh-invest-executor-context-composition .dsh-invest-executor-context-act-donut { justify-self: center; }
  .dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-legend button { min-height: 40px; }
  .dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-heading .dsh-invest-executor-context-switch button { min-height: 30px; }
}
@container dsh-invest-act-root (max-width: 560px) {
  .dsh-invest-executor-context-position[data-position-head] { display: none; }
  .dsh-invest-executor-context-position {
    grid-template-columns: minmax(0, .8fr) minmax(0, 1.12fr) minmax(0, .94fr) auto;
    padding: 9px 0;
    gap: 6px 4px;
    line-height: 1.35;
    overflow-wrap: anywhere;
    border-top: 1px solid var(--ctx-line);
  }
  .dsh-invest-executor-context-holdings li { border-bottom: 0; }
  .dsh-invest-executor-context-symbol { grid-column: 1 / 3; gap: 6px; }
  .dsh-invest-executor-context-symbol i { margin-top: 6px; }
  .dsh-invest-executor-context-symbol > div { min-width: 0; }
  .dsh-invest-executor-context-symbol :is(button, b) { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 5px; }
  .dsh-invest-executor-context-symbol :is(button, b) small { margin: 0; font-weight: 400; }
  .dsh-invest-executor-context-position [data-field] { min-width: 0; align-self: start; }
  .dsh-invest-executor-context-position [data-field] > small:first-child { display: block; margin: 0 0 2px; }
  .dsh-invest-executor-context-position [data-field="pnl"] {
    grid-column: 3;
    grid-row: 1;
    align-self: center;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    column-gap: 4px;
  }
  .dsh-invest-executor-context-position [data-field="pnl"] > small:first-child { margin: 2px 0 0; }
  .dsh-invest-executor-context-pos-pnl { order: -1; flex-basis: 100%; font-size: 14px; }
  .dsh-invest-executor-context-position [data-field="qty"] { grid-row: 2; grid-column: 1; text-align: left; }
  .dsh-invest-executor-context-position [data-field="mark"] { grid-row: 2; grid-column: 2; }
  .dsh-invest-executor-context-position [data-field="value"] { grid-row: 2; grid-column: 3 / -1; }
  .dsh-invest-executor-context-position [data-field="more"] { grid-column: 4; grid-row: 1; align-self: center; }
  .dsh-invest-executor-context[data-executor-dynamics] .dsh-invest-executor-context-position button[data-position-details] {
    display: grid;
    position: relative;
    place-items: center;
    box-sizing: border-box;
    width: 34px;
    height: 34px;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 0;
  }
  .dsh-invest-executor-context-position button[data-position-details]::before { content: ""; position: absolute; inset: -3px; }
  .dsh-invest-executor-context-position button[data-position-details] span { display: none; }
  .dsh-invest-executor-context-position button[data-position-details] svg { display: block; }
  .dsh-invest-executor-context-position button[data-position-details][aria-expanded="true"] svg { transform: rotate(180deg); }
  .dsh-invest-executor-context-attention > div { grid-template-columns: 1fr auto; }
  .dsh-invest-executor-context-attention > div > span:first-of-type { grid-column: 1 / -1; grid-row: 2; }
}

@keyframes dsh-invest-executor-context-pulse {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ctx-ok) 45%, transparent); }
  70% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--ctx-ok) 0%, transparent); }
  100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ctx-ok) 0%, transparent); }
}

@container dsh-invest-act-root (max-width: 720px) {
  .dsh-invest-executor-context-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container dsh-invest-act-root (max-width: 520px) {
  .dsh-invest-executor-context { padding: 10px 12px 14px; }
  .dsh-invest-executor-context-title { font-size: 13px; }
  .dsh-invest-executor-context-kpi-value { font-size: 15px; }
  .dsh-invest-executor-context-kpi { padding: 8px 9px; }
}

/* ── 卡片仪表盘 ─────────────────────────────────────────────────── */
.dsh-invest-executor-context-act-dashboard {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 1640px;
  align-self: center;
}
.dsh-invest-executor-context-act-mast, .dsh-invest-executor-context-act-primary, .dsh-invest-executor-context-act-insights, .dsh-invest-executor-context-act-monitor:not([hidden]), .dsh-invest-executor-context-act-directory:not([hidden]) {
  display: grid;
  align-content: start;
  align-items: start;
  gap: 12px;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
.dsh-invest-executor-context-act-toolbar, .dsh-invest-executor-context-act-scope, .dsh-invest-executor-context-act-callers, .dsh-invest-executor-context-act-switch, .dsh-invest-executor-context-act-strategy-toggle, .dsh-invest-executor-context-act-link {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 8px;
}
.dsh-invest-executor-context-act-toolbar { justify-content: space-between; flex-wrap: wrap; }
.dsh-invest-executor-context-act-switch { background: var(--ctx-bg-2); border-radius: 9px; padding: 3px; gap: 2px; }
.dsh-invest-executor-context-act-switch button, .dsh-invest-executor-context-act-callers button, .dsh-invest-executor-context-act-strategy-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 0;
  background: transparent;
  font: inherit;
  color: var(--act-dim);
  cursor: pointer;
  white-space: nowrap;
  border-radius: 6px;
  padding: 6px 12px;
}
.dsh-invest-executor-context-act-switch button[aria-pressed="true"] {
  background: var(--ctx-bg);
  color: var(--ctx-text);
  box-shadow: 0 1px 4px color-mix(in srgb, var(--ctx-text) 13%, transparent);
  font-weight: 600;
}
.dsh-invest-executor-context-act-switch button[aria-pressed="true"] svg { color: var(--ctx-info); }
.dsh-invest-executor-context-act-scope { flex-wrap: wrap; color: var(--act-dim); font-size: 12px; gap: 6px 12px; }
.dsh-invest-executor-context-act-link { flex: none; }
.dsh-invest-executor-context-act-link::before {
  content: "";
  width: 7px;
  height: 7px;
  border-radius: 100%;
  background: var(--ctx-dim);
}
.dsh-invest-executor-context-act-link[data-status="linked"]::before { background: var(--ctx-ok); }
.dsh-invest-executor-context-act-link[data-status="broken"]::before { background: var(--ctx-bad); }
.dsh-invest-executor-context-act-callers {
  flex-wrap: wrap;
  max-height: 94px;
  overflow-y: auto;
  scrollbar-width: thin;
  gap: 4px;
  max-width: 100%;
}
.dsh-invest-executor-context-act-callers button {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--act-mono);
  font-size: 11.5px;
}
.dsh-invest-executor-context-act-callers button { flex: none; max-width: 100%; padding: 4px 9px; font-size: 11px; }
.dsh-invest-executor-context-act-callers button[aria-pressed="true"] { background: var(--act-tint); color: var(--ctx-info); }
.dsh-invest-executor-context-act-strategy-toggle { margin-left: auto; padding: 4px 7px; }
.dsh-invest-executor-context-act-strategy-toggle:hover, .dsh-invest-executor-context-act-callers button:hover, .dsh-invest-executor-context-act-switch button:hover { color: var(--ctx-text); }
.dsh-invest-executor-context-act-strategies {
  list-style: none;
  margin: 0;
  padding: 4px 12px;
  background: var(--ctx-bg-2);
  border-radius: 8px;
}
.dsh-invest-executor-context-act-strategies li {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) minmax(0, 2fr) auto;
  align-items: center;
  gap: 6px 12px;
  font-size: 12px;
  padding: 7px 0;
  overflow-wrap: anywhere;
}
.dsh-invest-executor-context-act-strategies li + li { border-top: 1px solid var(--ctx-line); }
.dsh-invest-executor-context-act-strategies li span { color: var(--act-dim); }
.dsh-invest-executor-context-act-dashboard button:focus-visible { outline: 2px solid var(--ctx-info); outline-offset: -2px; }
.dsh-invest-executor-context-act-pages {
  padding: 6px 12px 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  color: var(--act-dim);
  font-size: 12px;
}
.dsh-invest-executor-context-act-pages span { margin-right: auto; }
.dsh-invest-executor-context-act-pages > div { display: flex; gap: 6px; }
.dsh-invest-executor-context-act-pages button {
  background: var(--ctx-bg);
  border: 1px solid var(--ctx-line);
  border-radius: 6px;
  padding: 4px 8px;
  color: var(--ctx-info);
  font: inherit;
  cursor: pointer;
}
.dsh-invest-executor-context-act-pages button:hover { background: var(--act-tint); }
.dsh-invest-executor-context-act-log {
  min-width: 0;
  scroll-margin-block: 10px;
}
@container dsh-invest-act-root (min-width: 670px) {
  .dsh-invest-executor-context-act-insights { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container dsh-invest-act-root (min-width: 850px) {
  .dsh-invest-executor-context-act-directory:not([hidden]) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-executor-context-act-monitor:not([hidden]):has(.dsh-invest-executor-context-act-primary) { grid-template-columns: minmax(0, 1fr) clamp(310px, 33%, 450px); }
  .dsh-invest-executor-context-act-primary + .dsh-invest-executor-context-act-insights { grid-template-columns: minmax(0, 1fr); }
}
@container dsh-invest-act-root (max-width: 520px) {
  .dsh-invest-executor-context-act-toolbar { gap: 8px; }
  .dsh-invest-executor-context-act-mast-actions { flex: auto; }
  .dsh-invest-executor-context-act-mast-actions .dsh-invest-executor-context-act-filters { margin-right: auto; }
  .dsh-invest-executor-context-act-switch button { padding-inline: 9px; font-size: 12px; }
  .dsh-invest-executor-context-act-strategies li { grid-template-columns: 1fr auto; }
  .dsh-invest-executor-context-act-callers { order: 2; flex-basis: 100%; }
}
.dsh-invest-executor-context-act-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  grid-column: 2;
  grid-row: 1;
  justify-self: end;
  align-self: start;
  border: 1px solid var(--act-rule-strong);
  border-radius: 2px;
  background: transparent;
  color: var(--ctx-text);
  font: inherit;
  font-size: 11.5px;
  padding: 6px 12px;
  cursor: pointer;
}
.dsh-invest-executor-context-act-card {
  container: dsh-invest-act-card / inline-size;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--ctx-line);
  border-radius: 10px;
  background: var(--ctx-bg);
  max-height: 560px;
}
.dsh-invest-executor-context-act-card-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 12px 14px 8px;
}
.dsh-invest-executor-context-act-card-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  background: var(--act-tint);
  color: var(--ctx-info);
}
.dsh-invest-executor-context-act-card-title {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-family: var(--act-sans);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@container dsh-invest-act-card (max-width: 430px) {
  .dsh-invest-executor-context-act-card-head { flex-wrap: wrap; }
  .dsh-invest-executor-context-act-card-title { flex: 1 1 auto; }
  .dsh-invest-executor-context-act-card-tail {
    width: 100%;
    margin-left: 0;
    justify-content: space-between;
  }
  .dsh-invest-executor-context-act-card-actions { margin-left: auto; }
}
@container dsh-invest-act-card (max-width: 360px) {
  .dsh-invest-executor-context-act-card-head { gap: 7px; }
  .dsh-invest-executor-context-act-card-meta { font-size: 10px; }
  .dsh-invest-executor-context-act-card-actions .dsh-invest-executor-context-act-filters { gap: 7px; }
}
.dsh-invest-executor-context-act-card-tail {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 10px;
  min-width: 0;
  margin-left: auto;
}
.dsh-invest-executor-context-act-card-meta {
  color: var(--act-dim);
  font-size: 11.5px;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-card-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dsh-invest-executor-context-act-card-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px 12px 12px;
  overflow-y: auto;
  scrollbar-width: thin;
}
.dsh-invest-executor-context-act-card-compose .dsh-invest-executor-context-act-groups,
.dsh-invest-executor-context-act-card-compose .dsh-invest-executor-context-act-group { gap: 10px; }
.dsh-invest-executor-context-act-card-compose .dsh-invest-executor-context-act-detail { margin-top: 4px; }
.dsh-invest-executor-context-act-stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.dsh-invest-executor-context-act-stat-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.dsh-invest-executor-context-act-stat-block-wide { grid-column: 1 / -1; }
.dsh-invest-executor-context-act-latency-chart {
  display: block;
  width: 100%;
  height: 110px;
}
.dsh-invest-executor-context-act-latency-grid { stroke: var(--ctx-line-soft); stroke-width: 0.6; }
.dsh-invest-executor-context-act-latency-area { fill: var(--act-good); opacity: 0.12; }
.dsh-invest-executor-context-act-latency-line {
  fill: none;
  stroke: var(--act-good);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.dsh-invest-executor-context-act-latency-dot { fill: var(--ctx-bg); stroke: var(--act-good); stroke-width: 1.4; }
.dsh-invest-executor-context-act-latency-foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-act-stat-title {
  color: var(--act-dim);
  font-size: 10.5px;
}
.dsh-invest-executor-context-act-class-list {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 9px;
  color: var(--act-dim);
  font-size: 10px;
}
.dsh-invest-executor-context-act-spark {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 30px;
}
.dsh-invest-executor-context-act-spark i {
  flex: 1;
  min-width: 2px;
  border-radius: 1px 1px 0 0;
  background: var(--act-good);
  opacity: 0.85;
}
.dsh-invest-executor-context-act-events {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}
.dsh-invest-executor-context-act-event {
  display: grid;
  grid-template-columns: 16px 46px minmax(0, 1fr);
  gap: 5px 7px;
  align-items: baseline;
  border-top: 1px solid var(--ctx-line-soft);
  padding: 6px 0;
}
.dsh-invest-executor-context-act-event:first-child { border-top: 0; }
.dsh-invest-executor-context-act-event-icon {
  display: flex;
  color: var(--act-dim);
  padding-top: 1px;
}
.dsh-invest-executor-context-act-event time {
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10px;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-event-title {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dsh-invest-executor-context-act-event-title strong {
  font-size: 11.5px;
  font-weight: 500;
}
.dsh-invest-executor-context-act-event-title span {
  overflow: hidden;
  color: var(--act-dim);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-card-debug .dsh-invest-executor-context-act-log-meta {
  border-bottom: 1px solid var(--ctx-line-soft);
  padding-top: 0;
}
@container dsh-invest-act-root (max-width: 1000px) {
  .dsh-invest-executor-context-act-detail { grid-template-columns: minmax(0, 1fr); }
}
@container dsh-invest-act-root (max-width: 720px) {
  .dsh-invest-executor-context-act-stat-grid { grid-template-columns: minmax(0, 1fr); }
}
@container dsh-invest-act-root (max-width: 520px) {
  .dsh-invest-executor-context-act-card-head { padding: 9px 10px 8px; }
  .dsh-invest-executor-context-act-card-body { padding: 9px 10px 11px; }
}

.dsh-invest-executor-context-act-pie-stack {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.dsh-invest-executor-context-act-pie-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  position: relative;
}
.dsh-invest-executor-context-act-pie-title {
  color: var(--act-dim);
  font-size: 10.5px;
}
.dsh-invest-executor-context-act-pie-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.dsh-invest-executor-context-act-donut {
  position: relative;
  flex: none;
}
.dsh-invest-executor-context-act-donut svg { display: block; }
.dsh-invest-executor-context-act-donut-track {
  fill: none;
  stroke: var(--ctx-bg-2);
  stroke-width: 4;
}
.dsh-invest-executor-context-act-donut-seg {
  fill: none;
  stroke-width: 4;
  animation: dsh-invest-act-donut-in 0.45s cubic-bezier(0.4, 0, 0.2, 1) calc(var(--act-i, 0) * 45ms) backwards;
}
.dsh-invest-executor-context-act-donut-seg[data-dim="true"] { opacity: 0.26; }
.dsh-invest-executor-context-act-donut-seg[data-on="true"] { opacity: 1; }
.dsh-invest-executor-context-act-donut-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 0 6px;
  text-align: center;
  pointer-events: none;
}
.dsh-invest-executor-context-act-donut-center b {
  max-width: 100%;
  overflow: hidden;
  font-family: var(--act-mono);
  font-size: 14px;
  font-weight: 500;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-donut-center span {
  color: var(--act-dim);
  font-size: 9.5px;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-slices {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dsh-invest-executor-context-act-slice {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto auto;
  gap: 1px 6px;
  align-items: baseline;
  border-radius: 5px;
  padding: 1px 4px;
  min-width: 0;
  animation: dsh-invest-act-row-in 0.24s ease-out backwards;
}
.dsh-invest-executor-context-act-slice[data-on="true"] { background: var(--ctx-bg-2); }
.dsh-invest-executor-context-act-slice[data-dim="true"] { opacity: 0.55; }
.dsh-invest-executor-context-act-slice-dot {
  width: 7px;
  height: 7px;
  border-radius: 2px;
}
.dsh-invest-executor-context-act-slice-label {
  min-width: 0;
  overflow: hidden;
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-slice-pct {
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-act-slice-value {
  font-family: var(--act-mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-slice-sub {
  grid-column: 2 / -1;
  overflow: hidden;
  color: var(--act-dim);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-slice:focus-visible {
  outline: 2px solid var(--act-warn);
  outline-offset: 1px;
}

.dsh-invest-executor-context-act-vpad {
  margin: 0;
  padding: 0;
  list-style: none;
}
.dsh-invest-executor-context-act-mast-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}
.dsh-invest-executor-context-act-card-tail .dsh-invest-executor-context-act-filters { gap: 10px; }
.dsh-invest-executor-context-act-chip {
  border: 1px solid var(--ctx-line-soft);
  border-radius: 999px;
  background: var(--ctx-bg-2);
  color: var(--ctx-text);
  font: inherit;
  font-size: 10.5px;
  padding: 2px 7px;
  cursor: pointer;
  white-space: nowrap;
  max-width: 100%;
  text-overflow: ellipsis;
  overflow: hidden;
}
.dsh-invest-executor-context-act-chip:hover { border-color: var(--act-warn); }
.dsh-invest-executor-context-act-entry[data-highlight="true"],
.dsh-invest-executor-context-act-row[data-highlight="true"],
.dsh-invest-executor-context-act-catalog-row[data-highlight="true"] {
  background: var(--ctx-bg-2);
}
.dsh-invest-executor-context-act-slice[data-selected="true"] {
  background: var(--ctx-bg-2);
  box-shadow: inset 2px 0 0 var(--act-warn);
}
.dsh-invest-executor-context-act-latency-buckets {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  height: 16px;
  padding-top: 3px;
}
.dsh-invest-executor-context-act-latency-buckets i {
  flex: 0 0 3px;
  border-radius: 1px 1px 0 0;
  background: var(--act-good);
  opacity: 0.58;
}
.dsh-invest-executor-context-act-latency-buckets i[data-empty="true"] {
  height: 1px !important;
  background: var(--ctx-line-soft);
}
.dsh-invest-executor-context-act-latency-span {
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-act-tip {
  position: absolute;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 120px;
  max-width: 200px;
  padding: 6px 8px;
  border: 1px solid var(--ctx-line);
  border-radius: 7px;
  background: var(--ctx-bg);
  box-shadow: 0 6px 18px color-mix(in srgb, var(--ctx-shadow) 16%, transparent);
  pointer-events: none;
  font-size: 11px;
  line-height: 1.35;
}
.dsh-invest-executor-context-act-tip b {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-tip span {
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-act-skeleton {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 4px 0;
}
.dsh-invest-executor-context-act-skeleton i {
  display: block;
  height: 12px;
  border-radius: 4px;
  background: linear-gradient(90deg, var(--ctx-bg-2), color-mix(in srgb, var(--ctx-line-soft) 55%, var(--ctx-bg-2)));
  background-size: 200% 100%;
  animation: dsh-invest-act-skeleton 1.4s ease-in-out infinite;
}
.dsh-invest-executor-context-act-skeleton i[data-width="0"] { width: 72%; }
.dsh-invest-executor-context-act-skeleton i[data-width="1"] { width: 48%; }
.dsh-invest-executor-context-act-skeleton i[data-width="2"] { width: 86%; }
@keyframes dsh-invest-act-skeleton {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}
.dsh-invest-executor-context-act-more {
  align-self: flex-start;
  border: 0;
  border-radius: 5px;
  background: none;
  color: var(--act-warn);
  font: inherit;
  font-family: var(--act-mono);
  font-size: 10.5px;
  margin-top: 5px;
  padding: 2px 4px;
  cursor: pointer;
}
.dsh-invest-executor-context-act-more:hover { background: var(--ctx-bg-2); }

/* ── 动作页签：能力台账 ─────────────────────────────────────────── */
.dsh-invest-executor-context-actions {
  --act-tint: color-mix(in srgb, var(--ctx-info) 9%, var(--ctx-bg));
  --act-sans: "Avenir Next", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, -apple-system, sans-serif;
  --act-mono: "SFMono-Regular", ui-monospace, "Cascadia Mono", Menlo, monospace;
  --act-paper: var(--ctx-bg);
  --act-paper-2: var(--ctx-bg-2);
  --act-rule: color-mix(in srgb, var(--ctx-text) 20%, transparent);
  --act-rule-strong: color-mix(in srgb, var(--ctx-text) 44%, transparent);
  --act-good: color-mix(in srgb, var(--ctx-text) 32%, #12806a);
  --act-warn: color-mix(in srgb, var(--ctx-text) 30%, #c97a1e);
  --act-bad: color-mix(in srgb, var(--ctx-text) 28%, #c33b3b);
  --act-dim: var(--ctx-muted);
  gap: 0;
  font-family: var(--act-sans);
}
.dsh-invest-executor-context-act-sheet {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.dsh-invest-executor-context-act-button:hover { background: var(--act-paper-2); }
.dsh-invest-executor-context-act-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0;
  border-top: 1px solid var(--act-bad);
  border-bottom: 1px solid var(--act-bad);
  padding: 6px 2px;
  color: var(--act-bad);
  font-size: 12px;
}
.dsh-invest-executor-context-act-text-button {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 11px;
  padding: 2px;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.dsh-invest-executor-context-act-band {
  border-top: 3px double var(--act-rule-strong);
  padding-top: 9px;
  min-width: 0;
}
.dsh-invest-executor-context-act-band-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--act-rule);
  margin-bottom: 10px;
  padding-bottom: 6px;
}
.dsh-invest-executor-context-act-band-title {
  margin: 0;
  font-family: var(--act-sans);
  font-size: 19px;
  font-weight: 500;
  letter-spacing: -0.01em;
}
.dsh-invest-executor-context-act-band-meta {
  color: var(--act-dim);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.dsh-invest-executor-context-act-groups {
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.dsh-invest-executor-context-act-group { padding-top: 5px; }
.dsh-invest-executor-context-act-group-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  border-left: 4px solid var(--act-rule-strong);
  margin-bottom: 3px;
  padding-left: 9px;
}
.dsh-invest-executor-context-act-group-index {
  font-family: var(--act-sans);
  font-size: 15px;
  font-weight: 500;
}
.dsh-invest-executor-context-act-group-mode {
  color: var(--act-dim);
  font-size: 10.5px;
}
.dsh-invest-executor-context-act-group-count {
  margin-left: auto;
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-act-rows { display: flex; flex-direction: column; }
.dsh-invest-executor-context-act-row-wrap { display: flex; flex-direction: column; }
.dsh-invest-executor-context-act-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 6px 14px;
  width: 100%;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  padding: 7px 8px 7px 13px;
  cursor: pointer;
}
.dsh-invest-executor-context-act-row:hover,
.dsh-invest-executor-context-act-row[aria-expanded="true"] { background: var(--act-paper-2); }
.dsh-invest-executor-context-act-name {
  min-width: 0;
  overflow: hidden;
  font-family: var(--act-mono);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-row-tags { display: flex; flex-wrap: wrap; gap: 5px 8px; }
.dsh-invest-executor-context-act-tag {
  color: var(--act-dim);
  border-bottom: 1px solid var(--act-rule);
  font-size: 10px;
  line-height: 1.5;
  padding-bottom: 1px;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-tag[data-tone="write"] { color: var(--act-warn); border-color: color-mix(in srgb, var(--act-warn) 45%, transparent); }
.dsh-invest-executor-context-act-tag[data-tone="danger"] { color: var(--act-bad); border-color: color-mix(in srgb, var(--act-bad) 45%, transparent); }
.dsh-invest-executor-context-act-tag[data-tone="display"] { color: var(--act-good); border-color: color-mix(in srgb, var(--act-good) 45%, transparent); }
.dsh-invest-executor-context-act-row-state {
  color: var(--act-good);
  font-size: 10.5px;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-row-state[data-available="false"] { color: var(--act-dim); }
.dsh-invest-executor-context-act-detail {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;
  background: var(--act-paper-2);
  padding: 9px 12px 12px 17px;
}
.dsh-invest-executor-context-act-detail > .dsh-invest-executor-context-act-facts {
  grid-column: 1 / -1;
}
.dsh-invest-executor-context-act-field { display: grid; gap: 4px; min-width: 0; }
.dsh-invest-executor-context-act-field-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.dsh-invest-executor-context-act-field-label { color: var(--act-dim); font-size: 10.5px; }
.dsh-invest-executor-context-act-pre {
  margin: 0;
  max-height: 190px;
  overflow: auto;
  border-left: 2px solid var(--act-rule);
  background: var(--ctx-bg-2);
  color: var(--ctx-text);
  font-family: var(--act-mono);
  font-size: 11px;
  line-height: 1.5;
  padding: 7px 9px;
  white-space: pre-wrap;
  word-break: break-word;
}
.dsh-invest-executor-context-act-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 7px 22px;
  margin: 0;
}
.dsh-invest-executor-context-act-facts > div {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.dsh-invest-executor-context-act-facts dt { color: var(--act-dim); font-size: 10.5px; }
.dsh-invest-executor-context-act-facts dd { margin: 0; font-family: var(--act-mono); font-size: 10.5px; word-break: break-all; }
.dsh-invest-executor-context-act-definition {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 14px;
}
.dsh-invest-executor-context-act-definition > div { display: contents; }
.dsh-invest-executor-context-act-definition dt {
  color: var(--act-dim);
  font-size: 10.5px;
}
.dsh-invest-executor-context-act-definition dd {
  margin: 0;
  font-family: var(--act-mono);
  font-size: 10.5px;
  word-break: break-all;
}
.dsh-invest-executor-context-act-facts code,
.dsh-invest-executor-context-act-fact strong { color: var(--ctx-text); font-family: var(--act-mono); font-size: 11px; font-weight: 500; word-break: break-all; }
.dsh-invest-executor-context-act-empty {
  margin: 7px 0;
  border-left: 2px solid var(--act-rule);
  color: var(--act-dim);
  font-size: 12px;
  padding: 2px 0 2px 10px;
}
.dsh-invest-executor-context-act-note { margin: 2px 0; color: var(--act-dim); font-size: 11.5px; }
.dsh-invest-executor-context-act-tools {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}
.dsh-invest-executor-context-act-search {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--ctx-line-soft);
  border-radius: 7px;
  background: var(--ctx-bg-2);
  color: var(--ctx-text);
  font: inherit;
  font-size: 12px;
  padding: 7px 10px;
}
.dsh-invest-executor-context-act-search::placeholder { color: var(--act-dim); }
.dsh-invest-executor-context-act-filters { display: flex; gap: 13px; }
.dsh-invest-executor-context-act-filter {
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--act-dim);
  font: inherit;
  font-size: 12px;
  padding: 2px 0;
  cursor: pointer;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-filter-count {
  margin-left: 4px;
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-act-filter[aria-pressed="true"] {
  color: var(--ctx-text);
  border-bottom-color: var(--ctx-info);
}
.dsh-invest-executor-context-act-card-catalog .dsh-invest-executor-context-act-card-body {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.dsh-invest-executor-context-act-index-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.dsh-invest-executor-context-act-index-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dsh-invest-executor-context-act-index-group { display: flex; flex-direction: column; }
.dsh-invest-executor-context-act-index-title {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 2px;
  font-family: var(--act-sans);
  font-size: 14px;
  font-weight: 500;
}
.dsh-invest-executor-context-act-index-title span {
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10px;
}
.dsh-invest-executor-context-act-catalog-item { padding: 0; }
.dsh-invest-executor-context-act-catalog-row {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  padding: 5px 4px;
  cursor: pointer;
}
.dsh-invest-executor-context-act-catalog-row:hover,
.dsh-invest-executor-context-act-catalog-row[aria-expanded="true"] { background: var(--act-paper-2); }
.dsh-invest-executor-context-act-catalog-mark {
  color: var(--ctx-text);
  font-family: var(--act-mono);
  font-size: 13px;
  line-height: 1;
  opacity: 0.7;
  text-align: center;
}
.dsh-invest-executor-context-act-catalog-label { display: grid; gap: 2px; min-width: 0; }
.dsh-invest-executor-context-act-catalog-label small {
  color: var(--act-dim);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.dsh-invest-executor-context-act-catalog-name {
  min-width: 0;
  overflow: hidden;
  font-family: var(--act-mono);
  font-size: 12.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-catalog-side { color: var(--act-dim); font-size: 10px; white-space: nowrap; }
.dsh-invest-executor-context-act-catalog-detail {
  display: flex;
  flex-direction: column;
  gap: 9px;
  background: var(--act-paper-2);
  padding: 7px 10px 10px 26px;
}
.dsh-invest-executor-context-act-catalog-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}
.dsh-invest-executor-context-act-catalog-head strong {
  font-family: var(--act-sans);
  font-size: 15px;
  font-weight: 500;
}
.dsh-invest-executor-context-act-catalog-head code {
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10.5px;
  word-break: break-all;
}
.dsh-invest-executor-context-act-params { display: flex; flex-direction: column; gap: 3px; }
.dsh-invest-executor-context-act-param-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}
.dsh-invest-executor-context-act-param-list { display: flex; flex-direction: column; }
.dsh-invest-executor-context-act-param-row {
  display: grid;
  grid-template-columns: minmax(0, 150px) 64px 16px minmax(0, 1fr);
  align-items: baseline;
  gap: 8px;
  padding: 4px 0;
  font-size: 11.5px;
}
.dsh-invest-executor-context-act-param-name {
  overflow: hidden;
  font-family: var(--act-mono);
  font-size: 11.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-param-type { color: var(--act-dim); font-family: var(--act-mono); font-size: 10.5px; }
.dsh-invest-executor-context-act-param-req { color: var(--act-warn); font-size: 10.5px; }
.dsh-invest-executor-context-act-param-req[data-required="false"] { color: var(--act-dim); }
.dsh-invest-executor-context-act-param-desc { color: var(--act-dim); font-size: 11.5px; overflow-wrap: anywhere; }
.dsh-invest-executor-context-act-loading { display: flex; flex-direction: column; gap: 6px; padding: 7px 0; }
.dsh-invest-executor-context-act-loading i {
  display: block;
  height: 9px;
  width: 100%;
  background: var(--act-paper-2);
}
.dsh-invest-executor-context-act-loading i:nth-of-type(2) { width: 78%; }
.dsh-invest-executor-context-act-loading i:nth-of-type(3) { width: 56%; }
.dsh-invest-executor-context-act-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.dsh-invest-executor-context-act-log-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 7px 28px;
  border-bottom: 1px solid var(--act-rule);
  padding: 7px 0 10px;
}
.dsh-invest-executor-context-act-fact { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
.dsh-invest-executor-context-act-fact-wide { flex-basis: 100%; }
.dsh-invest-executor-context-act-client-list { display: flex; flex-wrap: wrap; gap: 6px 14px; min-width: 0; }
.dsh-invest-executor-context-act-client {
  border-bottom: 1px solid var(--act-rule);
  font-family: var(--act-mono);
  font-size: 10.5px;
}
.dsh-invest-executor-context-act-log-head {
  display: flex;
  align-items: center;
  gap: 14px;
}
.dsh-invest-executor-context-act-log-rule { flex: 1; height: 1px; background: var(--act-rule); }
.dsh-invest-executor-context-act-entries { list-style: none; margin: 4px 0 0; padding: 0; }
.dsh-invest-executor-context-act-entry { padding: 0; }
.dsh-invest-executor-context-act-entry-row {
  display: grid;
  grid-template-columns: 60px 49px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 6px;
  width: 100%;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: 18px;
  text-align: left;
  padding: 4px;
  cursor: pointer;
}
.dsh-invest-executor-context-act-entries[lang="en"] .dsh-invest-executor-context-act-entry-row {
  grid-template-columns: 60px 64px minmax(0, 1fr) auto auto;
}
.dsh-invest-executor-context-act-entry-row:hover { background: var(--act-paper-2); }
.dsh-invest-executor-context-act-time {
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-stamp {
  justify-self: start;
  border: none;
  border-radius: 5px;
  color: var(--act-good);
  font-size: 11px;
  line-height: 16px;
  padding: 1px 5px;
  white-space: nowrap;
  font-weight: 500;
  background: color-mix(in srgb, currentColor 9%, transparent);
}
.dsh-invest-executor-context-act-stamp[data-outcome="rejected"] { color: var(--act-warn); }
.dsh-invest-executor-context-act-stamp[data-outcome="failed"] { color: var(--act-bad); }
.dsh-invest-executor-context-act-caller {
  min-width: 0;
  flex: 0 0 min(31%, 132px);
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  color: var(--ctx-info);
  font-size: 11px;
}
.dsh-invest-executor-context-act-caller span + span { display: none; }
.dsh-invest-executor-context-act-caller[data-strategy="true"] { color: var(--ctx-ok); }
.dsh-invest-executor-context-act-entry-args strong { flex-basis: 100%; overflow-wrap: anywhere; }
.dsh-invest-executor-context-act-entry-action {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.dsh-invest-executor-context-act-entry-name {
  flex: 0 1 auto;
  font-family: var(--act-mono);
  font-size: 12px;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-entry-payload {
  min-width: 0;
  overflow: hidden;
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-code {
  color: var(--act-bad);
  font-family: var(--act-mono);
  font-size: 10.5px;
  max-width: 14ch;
}
.dsh-invest-executor-context-act-ms {
  justify-self: end;
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-act-entry-args {
  display: flex;
  align-items: baseline;
  gap: 7px;
  color: var(--act-dim);
  font-size: 11px;
  padding: 8px;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
}
.dsh-invest-executor-context-act-entry-args code { color: var(--ctx-text); font-family: var(--act-mono); font-size: 10.5px; }
.dsh-invest-executor-context-act-footnote { margin: 8px 0 0; color: var(--act-dim); font-size: 10.5px; }
.dsh-invest-executor-context-act-button:focus-visible,
.dsh-invest-executor-context-act-row:focus-visible,
.dsh-invest-executor-context-act-catalog-row:focus-visible,
.dsh-invest-executor-context-act-filter:focus-visible,
.dsh-invest-executor-context-act-entry-row:focus-visible,
.dsh-invest-executor-context-act-text-button:focus-visible,
.dsh-invest-executor-context-act-search:focus-visible {
  outline: 2px solid var(--act-warn);
  outline-offset: 2px;
}
@container dsh-invest-act-root (max-width: 1000px) {
  .dsh-invest-executor-context-act-detail { grid-template-columns: minmax(0, 1fr); }
}
@container dsh-invest-act-root (max-width: 720px) {
  .dsh-invest-executor-context-act-row { grid-template-columns: minmax(0, 1fr) auto; }
  .dsh-invest-executor-context-act-row-tags { grid-row: 2; }
}
@container dsh-invest-act-root (max-width: 520px) {
  .dsh-invest-executor-context-act-catalog-detail { padding-left: 14px; }
  .dsh-invest-executor-context-act-param-row { grid-template-columns: minmax(0, 100px) 52px 16px; }
  .dsh-invest-executor-context-act-param-desc { grid-column: 1 / -1; }
  .dsh-invest-executor-context-act-entry-args { padding-left: 0; }
  .dsh-invest-executor-context-act-facts { flex-direction: column; gap: 6px; }
}
@keyframes dsh-invest-act-donut-in { from { stroke-dasharray: 0 100; } }
@keyframes dsh-invest-act-row-in { from { opacity: 0; transform: translateY(2px); } }
.dsh-invest-executor-context-act-card-error {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 2px;
  color: var(--act-bad);
  font-size: 11.5px;
  line-height: 1.4;
}
.dsh-invest-executor-context-act-card-error-detail {
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 10px;
}
.dsh-invest-executor-context-act-skeleton-pies {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dsh-invest-executor-context-act-skeleton-pie {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.dsh-invest-executor-context-act-skeleton-ring {
  flex: none;
  width: 82px;
  height: 82px;
  border: 8px solid var(--ctx-bg-2);
  border-top-color: color-mix(in srgb, var(--ctx-line-soft) 65%, var(--ctx-bg-2));
  border-radius: 50%;
}
.dsh-invest-executor-context-act-skeleton-lines {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.dsh-invest-executor-context-act-skeleton-lines i {
  display: block;
  height: 11px;
  border-radius: 4px;
  background: var(--ctx-bg-2);
}
.dsh-invest-executor-context-act-skeleton-lines i:nth-child(1) { width: 74%; }
.dsh-invest-executor-context-act-skeleton-lines i:nth-child(2) { width: 46%; }
.dsh-invest-executor-context-act-skeleton-lines i:nth-child(3) { width: 62%; }

.dsh-invest-executor-context-act-card-kpi { max-height: none; }
.dsh-invest-executor-context-act-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0;
}
.dsh-invest-executor-context-act-kpi-skeleton {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.dsh-invest-executor-context-act-kpi-skeleton i {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.dsh-invest-executor-context-act-kpi-skeleton span,
.dsh-invest-executor-context-act-kpi-skeleton b {
  display: block;
  height: 18px;
  border-radius: 4px;
  background: var(--ctx-bg-2);
  width: 52%;
}
@container dsh-invest-act-root (max-width: 520px) {
  .dsh-invest-executor-context-act-kpi-skeleton { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.dsh-invest-executor-context-act-kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 3px clamp(6px, 2cqi, 24px);
}
.dsh-invest-executor-context-act-kpi-pick {
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: 5px;
}
.dsh-invest-executor-context-act-kpi-pick:hover { background: var(--ctx-bg-2); }
.dsh-invest-executor-context-act-kpi > small {
  font-family: var(--act-mono);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-act-kpi > small[data-tone="up"] { color: var(--act-good); }
.dsh-invest-executor-context-act-kpi > small[data-tone="down"] { color: var(--act-bad); }
.dsh-invest-executor-context-act-kpi > span {
  color: var(--act-dim);
  font-size: 12px;
}
.dsh-invest-executor-context-act-kpi > b {
  font: 600 clamp(18px, 3.6cqi, 26px)/1.25 var(--act-sans);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
}
@container dsh-invest-act-root (max-width: 520px) {
  .dsh-invest-executor-context-act-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.dsh-invest-executor-context.dsh-invest-executor-context-embedded {
  padding: 0;
}
/* 根节点保持内容高度；滚动口是 session-ui 的 .session-plugin-pane。
   根节点若 height:100% + overflow:auto，会变成第二个滚动口并把直接子项 flex-shrink 压扁。 */
.dsh-invest-executor-context.dsh-invest-executor-context-actions {
  box-sizing: border-box;
  height: auto;
  min-height: 0;
  overflow: visible;
}

.dsh-invest-executor-context-act-card-kpi,
.dsh-invest-executor-context-act-card-stats,
.dsh-invest-executor-context-act-card-latency {
  max-height: none;
}
.dsh-invest-executor-context-act-card-latency[data-expanded="true"] .dsh-invest-executor-context-act-card-body {
  max-height: 420px;
  overflow-y: auto;
}
.dsh-invest-executor-context-act-card-kpi .dsh-invest-executor-context-act-card-body,
.dsh-invest-executor-context-act-card-stats .dsh-invest-executor-context-act-card-body,
.dsh-invest-executor-context-act-card-latency .dsh-invest-executor-context-act-card-body {
  overflow: visible;
}
.dsh-invest-executor-context-act-card-catalog { max-height: 560px; }
.dsh-invest-executor-context-act-card-events { max-height: 420px; }

.dsh-invest-executor-context-act-card-trend { max-height: none; }
.dsh-invest-executor-context-act-trend-chart {
  display: flex;
  align-items: flex-end;
  gap: clamp(1px, 0.65cqi, 6px);
  height: 105px;
  padding: 8px 0 4px;
  border-bottom: 1px solid var(--ctx-line-soft);
  background: repeating-linear-gradient(to top, transparent 0 24px, var(--ctx-line-soft) 24px 25px);
}
.dsh-invest-executor-context-act-trend-bar {
  flex: 1;
  min-width: 2px;
  border: 0;
  border-radius: 3px 3px 0 0;
  background: var(--ctx-info);
  opacity: 0.83;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: end;
  padding: 0;
  overflow: hidden;
  cursor: pointer;
}
.dsh-invest-executor-context-act-trend-bar[data-empty="true"] { height: 3px !important; opacity: 0.3; }
.dsh-invest-executor-context-act-trend-bar[data-active="true"] {
  background: var(--ctx-info);
  opacity: 1;
  outline: 1px solid var(--ctx-text);
  outline-offset: 1px;
}
.dsh-invest-executor-context-act-trend-bar:focus-visible { outline: 2px solid var(--act-warn); outline-offset: 1px; }
.dsh-invest-executor-context-act-trend-axis {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding-top: 4px;
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 9.5px;
}
.dsh-invest-executor-context-act-trend-detail {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  min-height: 18px;
  padding-top: 4px;
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  justify-content: center;
  align-items: center;
}
.dsh-invest-executor-context-act-trend-detail time { color: var(--ctx-text); }

.dsh-invest-executor-context-act-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.dsh-invest-executor-context-act-day {
  grid-column: 1 / -1;
  color: var(--act-dim);
  font-family: var(--act-mono);
  font-size: 9.5px;
  padding: 3px 0 2px;
}

.dsh-invest-executor-context-act-mast-actions .dsh-invest-executor-context-act-filters { gap: 3px; }
.dsh-invest-executor-context-act-mast-actions .dsh-invest-executor-context-act-filter {
  border: 0;
  border-radius: 6px;
  padding: 6px 10px;
  font-size: 12px;
}
.dsh-invest-executor-context-act-mast-actions .dsh-invest-executor-context-act-filter[aria-pressed="true"] { background: var(--act-tint); color: var(--ctx-info); }
.dsh-invest-executor-context-act-mast-actions .dsh-invest-executor-context-act-button {
  border: 1px solid var(--ctx-line);
  border-radius: 7px;
  padding: 8px;
  color: var(--act-dim);
}
.dsh-invest-executor-context-act-card-kpi .dsh-invest-executor-context-act-card-body { padding: 6px 14px 15px; }
.dsh-invest-executor-context-act-kpi:first-child { padding-left: 0; }
.dsh-invest-executor-context-act-kpi + .dsh-invest-executor-context-act-kpi { border-left: 1px solid var(--ctx-line); border-radius: 0; }
.dsh-invest-executor-context-act-kpi-pick:hover b { color: var(--ctx-info); }
.dsh-invest-executor-context-act-card-head, .dsh-invest-executor-context-act-card-actions, .dsh-invest-executor-context-act-filters { flex-wrap: wrap; }
.dsh-invest-executor-context-act-card-actions, .dsh-invest-executor-context-act-filters { min-width: 0; }
.dsh-invest-executor-context-act-filter:hover { color: var(--ctx-info); }
.dsh-invest-executor-context-act-card-events .dsh-invest-executor-context-act-filters { align-items: center; }
.dsh-invest-executor-context-act-card-events .dsh-invest-executor-context-act-filters button { min-height: 26px; }
.dsh-invest-executor-context-act-card-events .dsh-invest-executor-context-act-filters .dsh-invest-executor-context-act-text-button { display: inline-grid; place-items: center; min-width: 23px; }
.dsh-invest-executor-context-act-card-events .dsh-invest-executor-context-act-search-row { position: sticky; top: 0; z-index: 1; background: var(--ctx-bg); }
.dsh-invest-executor-context-act-search:focus { outline: 1px solid var(--ctx-info); outline-offset: 0; }
.dsh-invest-executor-context-act-tools .dsh-invest-executor-context-act-search-row { flex: 1 1 150px; min-width: 0; margin: 0; }
.dsh-invest-executor-context-act-insights > :only-child { grid-column: 1 / -1; }
@container dsh-invest-act-card (min-width: 850px) {
  .dsh-invest-executor-context-act-pie-stack { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); align-items: start; }
}
@container dsh-invest-act-card (max-width: 540px) {
  .dsh-invest-executor-context-act-tools { gap: 8px; justify-content: space-between; }
  .dsh-invest-executor-context-act-tools .dsh-invest-executor-context-act-search-row { flex-basis: 100%; }
  .dsh-invest-executor-context-act-tools .dsh-invest-executor-context-act-filters { gap: 8px; }
}
.dsh-invest-executor-context-act-entry-row[aria-expanded="true"] { background: var(--act-tint); }
.dsh-invest-executor-context-act-entry-row time, .dsh-invest-executor-context-act-ms, .dsh-invest-executor-context-act-day, .dsh-invest-executor-context-act-filter-count { font-size: 11px; }
.dsh-invest-executor-context-act-entry-row .dsh-invest-executor-context-act-ms { grid-column: 5; grid-row: 1; }
.dsh-invest-executor-context-act-entry-name, .dsh-invest-executor-context-act-code { white-space: nowrap; min-width: 0; text-overflow: ellipsis; overflow: hidden; }
.dsh-invest-executor-context-act-entry-args pre { flex: 1 1 100%; min-width: 0; }
.dsh-invest-executor-context-act-trend-bar i { background: var(--ctx-warn); }
.dsh-invest-executor-context-act-trend-detail span[data-series] { display: inline-flex; align-items: center; gap: 6px; }
.dsh-invest-executor-context-act-trend-detail span[data-series]::before { content: ""; width: 8px; height: 8px; border-radius: 2px; background: var(--ctx-info); }
.dsh-invest-executor-context-act-trend-detail span[data-series="issues"]::before { background: var(--ctx-warn); }
@container dsh-invest-act-card (max-width: 570px) {
  .dsh-invest-executor-context-act-entry-row { grid-template-columns: 54px 40px minmax(0, 1fr) auto; gap: 4px; }
  .dsh-invest-executor-context-act-entry-row .dsh-invest-executor-context-act-ms { grid-column: 4; }
  .dsh-invest-executor-context-act-entry-row .dsh-invest-executor-context-act-code { display: none; }
  .dsh-invest-executor-context-act-caller { font: 10px var(--act-mono); flex-basis: 57px; }
  .dsh-invest-executor-context-act-caller span:first-child { display: none; }
  .dsh-invest-executor-context-act-caller span + span { display: inline; }
  .dsh-invest-executor-context-act-entry-row { padding: 5px 0; }
  .dsh-invest-executor-context-act-entries[lang="en"] .dsh-invest-executor-context-act-entry-row {
    grid-template-columns: 52px 56px minmax(0, 1fr) auto;
  }
  .dsh-invest-executor-context-act-entry-payload { display: none; }
  .dsh-invest-executor-context-act-entry-action .dsh-invest-executor-context-act-tag { display: none; }
  .dsh-invest-executor-context-act-entry-row time, .dsh-invest-executor-context-act-ms, .dsh-invest-executor-context-act-stamp { font-size: 10px; }
  .dsh-invest-executor-context-act-entry-name { font-size: 11px; }
  .dsh-invest-executor-context-act-card-actions { flex-wrap: wrap; }
  .dsh-invest-executor-context-act-card-tail { justify-content: space-between; }
}
@container dsh-invest-act-card (max-width: 430px) {
  .dsh-invest-executor-context-act-card-head { padding: 10px 10px 5px; gap: 6px; }
  .dsh-invest-executor-context-act-card-head .dsh-invest-executor-context-act-card-tail { width: auto; margin-left: auto; }
  .dsh-invest-executor-context-act-card-events .dsh-invest-executor-context-act-card-tail { width: 100%; }
  .dsh-invest-executor-context-act-card-head .dsh-invest-executor-context-act-card-actions { margin-left: 0; }
  .dsh-invest-executor-context-act-card-head .dsh-invest-executor-context-act-filters { gap: 5px 8px; }
  .dsh-invest-executor-context-act-card-head .dsh-invest-executor-context-act-filter { font-size: 11px; }
  .dsh-invest-executor-context-act-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 12px; }
  .dsh-invest-executor-context-act-kpi:nth-child(odd) { border: 0; padding-left: 0; }
  .dsh-invest-executor-context-act-kpi:nth-child(even) { padding-left: 16px; }
  .dsh-invest-executor-context-act-trend-chart { height: 84px; }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-invest-executor-context-live[data-tone="ok"] { animation: none; }
  .dsh-invest-executor-context-act-donut-seg,
  .dsh-invest-executor-context-act-slice,
  .dsh-invest-executor-context-act-skeleton i { animation: none; }
}
`;

/**
 * 注入样式;同一个 Document 只注入一次。
 * @param doc - 目标文档。
 * @returns 移除本次注入的 disposer。
 */
export function ensureDynamicsStyles(doc: Document = document): () => void {
  const existing = doc.getElementById(STYLE_ID);
  if (existing !== null) return () => undefined;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.setAttribute('data-dsh-invest-executor-context', '');
  style.textContent = DYNAMICS_CSS;
  doc.head.append(style);
  return () => { style.remove(); };
}
