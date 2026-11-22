/**
 * 「交易动态」的作用域样式。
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
  --ctx-warn: var(--dsw-alias-state-warn-primary, #b7791f);
  --ctx-info: var(--dsw-alias-state-business-primary, #2f6fed);
  --ctx-seg-1: #5b8def;
  --ctx-seg-2: #1fa971;
  --ctx-seg-3: #e0a13c;
  --ctx-seg-4: #9a7cf0;
  --ctx-seg-5: #d95c7a;
  --ctx-seg-6: #3aa6b9;
  container-type: inline-size;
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
.dsh-invest-executor-context-kpi[data-tone="ok"] .dsh-invest-executor-context-kpi-value { color: var(--ctx-ok); }
.dsh-invest-executor-context-kpi[data-tone="bad"] .dsh-invest-executor-context-kpi-value { color: var(--ctx-bad); }
.dsh-invest-executor-context-kpi[data-tone="warn"] .dsh-invest-executor-context-kpi-value { color: var(--ctx-warn); }
.dsh-invest-executor-context-kpi-sub {
  color: var(--ctx-dim);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── 主栅格 ───────────────────────────────────────────────────────── */
.dsh-invest-executor-context-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(260px, 1fr);
  gap: 12px;
  align-items: start;
}
.dsh-invest-executor-context-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.dsh-invest-executor-context-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--ctx-line);
  border-radius: 10px;
  background: var(--ctx-bg);
  overflow: hidden;
}
.dsh-invest-executor-context-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--ctx-line-soft);
}
.dsh-invest-executor-context-card-title {
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}
.dsh-invest-executor-context-card-sub {
  margin-left: auto;
  color: var(--ctx-dim);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* ── 交易流 ───────────────────────────────────────────────────────── */
.dsh-invest-executor-context-filters {
  display: inline-flex;
  gap: 1px;
  margin-left: auto;
  padding: 1px;
  border-radius: 6px;
  background: var(--ctx-bg-2);
}
.dsh-invest-executor-context-filter {
  height: 20px;
  padding: 0 7px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--ctx-muted);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.dsh-invest-executor-context-filter:hover { color: var(--ctx-text); }
.dsh-invest-executor-context-filter[aria-pressed="true"] {
  background: var(--dsw-alias-button-primary-fill, #1f2a3d);
  color: var(--dsw-alias-label-primary-foreground, #ffffff);
}
.dsh-invest-executor-context-filter:focus-visible,
.dsh-invest-executor-context-more:focus-visible {
  outline: 2px solid var(--ctx-info);
  outline-offset: 1px;
}
.dsh-invest-executor-context-tape {
  display: flex;
  flex-direction: column;
  max-height: 460px;
  overflow-y: auto;
}
.dsh-invest-executor-context-day {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px 3px;
  color: var(--ctx-dim);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.dsh-invest-executor-context-day::after {
  content: "";
  flex: 1;
  height: 1px;
  background: var(--ctx-line-soft);
}
.dsh-invest-executor-context-row {
  --tone: var(--ctx-dim);
  display: grid;
  grid-template-columns: 52px 10px minmax(0, 1fr) auto;
  gap: 8px;
  align-items: start;
  padding: 6px 12px;
  border-bottom: 1px solid transparent;
}
.dsh-invest-executor-context-row:hover { background: var(--ctx-bg-2); }
.dsh-invest-executor-context-row[data-tone="ok"] { --tone: var(--ctx-ok); }
.dsh-invest-executor-context-row[data-tone="warn"] { --tone: var(--ctx-warn); }
.dsh-invest-executor-context-row[data-tone="bad"] { --tone: var(--ctx-bad); }
.dsh-invest-executor-context-row[data-tone="info"] { --tone: var(--ctx-info); }
.dsh-invest-executor-context-time {
  color: var(--ctx-dim);
  font-size: 10px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-dot {
  width: 6px;
  height: 6px;
  margin-top: 5px;
  border-radius: 999px;
  background: var(--tone);
}
.dsh-invest-executor-context-row-main { min-width: 0; }
.dsh-invest-executor-context-row-title {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
}
.dsh-invest-executor-context-row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ctx-muted);
  font-weight: 500;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
}
.dsh-invest-executor-context-row-detail {
  margin-top: 1px;
  color: var(--ctx-muted);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.dsh-invest-executor-context-row-meta {
  display: flex;
  align-items: center;
  gap: 3px 6px;
  flex-wrap: wrap;
  margin-top: 2px;
  color: var(--ctx-dim);
  font-size: 10px;
}
.dsh-invest-executor-context-chip {
  display: inline-flex;
  align-items: center;
  height: 16px;
  max-width: 140px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--ctx-bg-2);
  color: var(--ctx-muted);
  font-size: 10px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-invest-executor-context-chip[data-kind="mode"] { color: var(--ctx-info); }
.dsh-invest-executor-context-amount {
  justify-self: end;
  text-align: right;
  color: var(--ctx-muted);
  font-size: 11px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-amount b { color: var(--ctx-text); font-weight: 600; }
.dsh-invest-executor-context-amount[data-side="buy"] b { color: var(--ctx-ok); }
.dsh-invest-executor-context-amount[data-side="sell"] b { color: var(--ctx-bad); }
.dsh-invest-executor-context-more {
  align-self: center;
  margin: 8px 0;
  padding: 3px 12px;
  border: 1px solid var(--ctx-line);
  border-radius: 999px;
  background: var(--ctx-bg);
  color: var(--ctx-muted);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.dsh-invest-executor-context-more:hover { color: var(--ctx-text); border-color: var(--ctx-dim); }

/* ── 空态 ─────────────────────────────────────────────────────────── */
.dsh-invest-executor-context-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 26px 16px;
  text-align: center;
}
.dsh-invest-executor-context-empty[data-compact] { padding: 16px 12px; }
.dsh-invest-executor-context-empty-title { font-size: 12px; font-weight: 600; }
.dsh-invest-executor-context-empty-hint { color: var(--ctx-dim); font-size: 11px; }

/* ── 权益构成 ─────────────────────────────────────────────────────── */
.dsh-invest-executor-context-composition { padding: 10px 12px 12px; }
.dsh-invest-executor-context-bar {
  display: flex;
  height: 8px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--ctx-bg-2);
}
.dsh-invest-executor-context-seg { height: 100%; min-width: 2px; }
.dsh-invest-executor-context-seg[data-index="0"] { background: var(--ctx-seg-1); }
.dsh-invest-executor-context-seg[data-index="1"] { background: var(--ctx-seg-2); }
.dsh-invest-executor-context-seg[data-index="2"] { background: var(--ctx-seg-3); }
.dsh-invest-executor-context-seg[data-index="3"] { background: var(--ctx-seg-4); }
.dsh-invest-executor-context-seg[data-index="4"] { background: var(--ctx-seg-5); }
.dsh-invest-executor-context-seg[data-index="5"] { background: var(--ctx-seg-6); }
.dsh-invest-executor-context-legend {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 9px;
}
.dsh-invest-executor-context-legend-row {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 7px;
  font-size: 11px;
}
.dsh-invest-executor-context-legend-dot {
  width: 7px;
  height: 7px;
  border-radius: 2px;
}
.dsh-invest-executor-context-legend-row[data-index="0"] .dsh-invest-executor-context-legend-dot { background: var(--ctx-seg-1); }
.dsh-invest-executor-context-legend-row[data-index="1"] .dsh-invest-executor-context-legend-dot { background: var(--ctx-seg-2); }
.dsh-invest-executor-context-legend-row[data-index="2"] .dsh-invest-executor-context-legend-dot { background: var(--ctx-seg-3); }
.dsh-invest-executor-context-legend-row[data-index="3"] .dsh-invest-executor-context-legend-dot { background: var(--ctx-seg-4); }
.dsh-invest-executor-context-legend-row[data-index="4"] .dsh-invest-executor-context-legend-dot { background: var(--ctx-seg-5); }
.dsh-invest-executor-context-legend-row[data-index="5"] .dsh-invest-executor-context-legend-dot { background: var(--ctx-seg-6); }
.dsh-invest-executor-context-legend-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ctx-text);
}
.dsh-invest-executor-context-legend-value,
.dsh-invest-executor-context-legend-share {
  color: var(--ctx-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-legend-share { min-width: 38px; text-align: right; color: var(--ctx-dim); }
.dsh-invest-executor-context-mixed {
  padding: 10px 12px 12px;
  color: var(--ctx-dim);
  font-size: 11px;
}
.dsh-invest-executor-context-mixed-note { margin: 0 0 8px; }
.dsh-invest-executor-context-currency {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dsh-invest-executor-context-currency-row {
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 8px;
  color: var(--ctx-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-currency-code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ctx-text);
  font-weight: 600;
}
.dsh-invest-executor-context-currency-value { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-context-currency-pnl { text-align: right; white-space: nowrap; }
.dsh-invest-executor-context-currency-pnl[data-tone="ok"] { color: var(--ctx-ok); }
.dsh-invest-executor-context-currency-pnl[data-tone="bad"] { color: var(--ctx-bad); }

/* ── 持仓 ─────────────────────────────────────────────────────────── */
.dsh-invest-executor-context-positions { display: flex; flex-direction: column; }
.dsh-invest-executor-context-position {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 10px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--ctx-line-soft);
}
.dsh-invest-executor-context-position:last-child { border-bottom: 0; }
.dsh-invest-executor-context-pos-main { min-width: 0; }
.dsh-invest-executor-context-pos-instrument {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-invest-executor-context-pos-side {
  padding: 0 4px;
  border-radius: 3px;
  background: var(--ctx-bg-2);
  color: var(--ctx-muted);
  font-size: 9px;
}
.dsh-invest-executor-context-pos-side[data-side="long"] { color: var(--ctx-ok); }
.dsh-invest-executor-context-pos-side[data-side="short"] { color: var(--ctx-bad); }
.dsh-invest-executor-context-pos-numbers {
  margin-top: 1px;
  color: var(--ctx-dim);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-pos-pnl {
  align-self: center;
  text-align: right;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-pos-pnl[data-tone="ok"] { color: var(--ctx-ok); }
.dsh-invest-executor-context-pos-pnl[data-tone="bad"] { color: var(--ctx-bad); }

/* ── 待处理 ───────────────────────────────────────────────────────── */
.dsh-invest-executor-context-pending { display: flex; flex-direction: column; }
.dsh-invest-executor-context-pending-row {
  --tone: var(--ctx-dim);
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 12px 7px 14px;
  border-left: 2px solid var(--tone);
  border-bottom: 1px solid var(--ctx-line-soft);
}
.dsh-invest-executor-context-pending-row:last-child { border-bottom: 0; }
.dsh-invest-executor-context-pending-row[data-tone="warn"] { --tone: var(--ctx-warn); }
.dsh-invest-executor-context-pending-row[data-tone="bad"] { --tone: var(--ctx-bad); }
.dsh-invest-executor-context-pending-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.dsh-invest-executor-context-pending-kind {
  flex: none;
  color: var(--tone);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.02em;
}
.dsh-invest-executor-context-pending-main {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
}
.dsh-invest-executor-context-pending-time {
  margin-left: auto;
  flex: none;
  color: var(--ctx-dim);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-pending-row[data-overdue] .dsh-invest-executor-context-pending-time { color: var(--ctx-bad); }
.dsh-invest-executor-context-pending-meta {
  color: var(--ctx-dim);
  font-size: 10px;
  overflow-wrap: anywhere;
}
.dsh-invest-executor-context-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ctx-dim);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-context-foot-item[data-tone="warn"] { color: var(--ctx-warn); }
.dsh-invest-executor-context-foot-item[data-tone="bad"] { color: var(--ctx-bad); }

@keyframes dsh-invest-executor-context-pulse {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ctx-ok) 45%, transparent); }
  70% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--ctx-ok) 0%, transparent); }
  100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ctx-ok) 0%, transparent); }
}

@container (max-width: 1000px) {
  .dsh-invest-executor-context-grid { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 720px) {
  .dsh-invest-executor-context-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-executor-context-tape { max-height: 380px; }
}
@container (max-width: 520px) {
  .dsh-invest-executor-context { padding: 10px 12px 14px; }
  .dsh-invest-executor-context-row { grid-template-columns: 10px minmax(0, 1fr) auto; }
  .dsh-invest-executor-context-time { display: none; }
  .dsh-invest-executor-context-title { font-size: 13px; }
  .dsh-invest-executor-context-kpi-value { font-size: 15px; }
  .dsh-invest-executor-context-kpi { padding: 8px 9px; }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-invest-executor-context-live[data-tone="ok"] { animation: none; }
}
/* ── 动作页签 ─────────────────────────────────────────────────────── */
.dsh-invest-executor-context-actions-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 16px;
  flex-wrap: wrap;
}
.dsh-invest-executor-context-actions-title {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  letter-spacing: 0.01em;
}
.dsh-invest-executor-context-actions-sub {
  margin-top: 2px;
  color: var(--ctx-muted);
  font-size: 11.5px;
}
.dsh-invest-executor-context-actions-button {
  border: 1px solid var(--ctx-line);
  background: var(--ctx-bg);
  color: var(--ctx-text);
  border-radius: 7px;
  padding: 5px 10px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dsh-invest-executor-context-actions-button:hover { background: var(--ctx-bg-2); }
.dsh-invest-executor-context-actions-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: 1px solid color-mix(in srgb, var(--ctx-bad) 35%, var(--ctx-line));
  background: color-mix(in srgb, var(--ctx-bad) 6%, var(--ctx-bg));
  color: var(--ctx-bad);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
}
.dsh-invest-executor-context-actions-hint {
  color: var(--ctx-muted);
  font-size: 12px;
  padding: 2px 0;
}
.dsh-invest-executor-context-actions-compose,
.dsh-invest-executor-context-actions-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.dsh-invest-executor-context-actions-group + .dsh-invest-executor-context-actions-group { margin-top: 8px; }
.dsh-invest-executor-context-actions-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}
.dsh-invest-executor-context-actions-group-title {
  font-weight: 600;
  font-size: 12.5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-actions-count {
  margin-left: auto;
  color: var(--ctx-dim);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-invest-executor-context-actions-row-wrap { display: flex; flex-direction: column; gap: 4px; }
.dsh-invest-executor-context-actions-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-width: 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  text-align: left;
  padding: 5px 6px;
  cursor: pointer;
}
.dsh-invest-executor-context-actions-row:hover { background: var(--ctx-bg-2); border-color: var(--ctx-line-soft); }
.dsh-invest-executor-context-actions-row[aria-expanded="true"],
.dsh-invest-executor-context-actions-row[aria-pressed="true"] { background: var(--ctx-bg-2); border-color: var(--ctx-line); }
.dsh-invest-executor-context-actions-name {
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11.5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-actions-row-title {
  color: var(--ctx-muted);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-context-actions-chip {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  border: 1px solid var(--ctx-line);
  background: var(--ctx-bg-2);
  color: var(--ctx-muted);
  font-size: 10.5px;
  line-height: 1;
  padding: 3px 6px;
  white-space: nowrap;
}
.dsh-invest-executor-context-actions-chip[data-tone="write"] { color: var(--ctx-warn); border-color: color-mix(in srgb, var(--ctx-warn) 40%, var(--ctx-line)); }
.dsh-invest-executor-context-actions-chip[data-tone="danger"] { color: var(--ctx-bad); border-color: color-mix(in srgb, var(--ctx-bad) 40%, var(--ctx-line)); }
.dsh-invest-executor-context-actions-chip[data-tone="display"] { color: var(--ctx-info); border-color: color-mix(in srgb, var(--ctx-info) 35%, var(--ctx-line)); }
.dsh-invest-executor-context-actions-chip[data-tone="host"] { color: var(--ctx-info); }
.dsh-invest-executor-context-actions-chip[data-tone="client"] { color: var(--ctx-ok); }
.dsh-invest-executor-context-actions-chip[data-tone="ok"] { color: var(--ctx-ok); border-color: color-mix(in srgb, var(--ctx-ok) 40%, var(--ctx-line)); }
.dsh-invest-executor-context-actions-flag { margin-left: auto; color: var(--ctx-ok); font-size: 10.5px; white-space: nowrap; }
.dsh-invest-executor-context-actions-flag[data-available="false"] { color: var(--ctx-dim); }
.dsh-invest-executor-context-actions-detail {
  border-left: 2px solid var(--ctx-line);
  background: var(--ctx-bg-2);
  border-radius: 0 6px 6px 0;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dsh-invest-executor-context-actions-schema { display: flex; flex-direction: column; gap: 4px; }
.dsh-invest-executor-context-actions-label { color: var(--ctx-dim); font-size: 11px; }
.dsh-invest-executor-context-actions-pre {
  margin: 0;
  max-height: 220px;
  overflow: auto;
  border: 1px solid var(--ctx-line-soft);
  border-radius: 6px;
  background: var(--ctx-bg);
  color: var(--ctx-text);
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  line-height: 1.5;
  padding: 7px 8px;
  white-space: pre-wrap;
  word-break: break-word;
}
.dsh-invest-executor-context-actions-kv {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 11.5px;
  color: var(--ctx-muted);
  min-width: 0;
}
.dsh-invest-executor-context-actions-kv code { color: var(--ctx-text); word-break: break-all; }
.dsh-invest-executor-context-actions-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}
.dsh-invest-executor-context-actions-search {
  flex: 1 1 160px;
  min-width: 0;
  border: 1px solid var(--ctx-line);
  border-radius: 7px;
  background: var(--ctx-bg);
  color: var(--ctx-text);
  font: inherit;
  font-size: 12px;
  padding: 5px 8px;
}
.dsh-invest-executor-context-actions-sides { display: inline-flex; gap: 3px; }
.dsh-invest-executor-context-actions-side {
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--ctx-muted);
  font: inherit;
  font-size: 11.5px;
  padding: 4px 7px;
  cursor: pointer;
}
.dsh-invest-executor-context-actions-side[aria-pressed="true"] { background: var(--ctx-bg-2); border-color: var(--ctx-line); color: var(--ctx-text); }
.dsh-invest-executor-context-actions-catalog {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 340px);
  gap: 10px;
  align-items: start;
}
.dsh-invest-executor-context-actions-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 420px;
  overflow: auto;
  padding-right: 2px;
}
.dsh-invest-executor-context-actions-detail-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.dsh-invest-executor-context-actions-detail-head code { color: var(--ctx-muted); font-size: 11px; }
.dsh-invest-executor-context-actions-chips { display: flex; gap: 4px; flex-wrap: wrap; }
.dsh-invest-executor-context-actions-actions { display: flex; justify-content: flex-end; }
.dsh-invest-executor-context-actions-debug { display: flex; flex-direction: column; gap: 8px; }
.dsh-invest-executor-context-actions-client { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-invest-executor-context-actions-traces { display: flex; flex-direction: column; gap: 4px; }
.dsh-invest-executor-context-actions-trace { display: flex; flex-direction: column; gap: 4px; }
.dsh-invest-executor-context-actions-trace-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 11.5px;
  text-align: left;
  padding: 4px 6px;
  cursor: pointer;
}
.dsh-invest-executor-context-actions-trace-row:hover { background: var(--ctx-bg-2); border-color: var(--ctx-line-soft); }
.dsh-invest-executor-context-actions-time { color: var(--ctx-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsh-invest-executor-context-actions-outcome { font-weight: 600; }
.dsh-invest-executor-context-actions-outcome[data-outcome="ok"] { color: var(--ctx-ok); }
.dsh-invest-executor-context-actions-outcome[data-outcome="rejected"] { color: var(--ctx-warn); }
.dsh-invest-executor-context-actions-outcome[data-outcome="failed"] { color: var(--ctx-bad); }
.dsh-invest-executor-context-actions-ms { margin-left: auto; color: var(--ctx-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsh-invest-executor-context-actions-footnote { color: var(--ctx-dim); font-size: 10.5px; padding-top: 2px; }

@container (max-width: 1000px) {
  .dsh-invest-executor-context-actions-catalog { grid-template-columns: minmax(0, 1fr); }
  .dsh-invest-executor-context-actions-list { max-height: 320px; }
}
@container (max-width: 520px) {
  .dsh-invest-executor-context-actions-head { gap: 6px; }
  .dsh-invest-executor-context-actions-ms { margin-left: 0; }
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
