export const SESSION_UI_CSS = `
.dsh-invest-executor-session-page { display: flex; flex-direction: column; flex: 1 1 auto; height: 100%; min-height: 0; overflow: hidden; }
.dsh-invest-executor-session {
  flex: 1 1 auto;
  --ex-bg: var(--dsw-alias-bg-base, #0f1319);
  --ex-panel: var(--dsw-alias-bg-layer-1, #141922);
  --ex-panel-2: var(--dsw-alias-bg-layer-2, #191f29);
  --ex-line: var(--dsw-alias-border-l2, #242c37);
  --ex-line-2: var(--dsw-alias-border-l3, #303947);
  --ex-text: var(--dsw-alias-label-primary, #e9eef7);
  --ex-muted: var(--dsw-alias-label-secondary, #9aa7b8);
  --ex-dim: var(--dsw-alias-label-tertiary, #687587);
  --ex-green: var(--dsw-alias-state-success-primary, #0ecb81);
  --ex-red: var(--dsw-alias-state-error-primary, #f6465d);
  --ex-amber: var(--dsw-alias-state-warn-primary, #f0b90b);
  --ex-blue: var(--dsw-alias-state-business-primary, #5b9cff);
  --ex-violet: #a78bfa;
  --ex-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--ex-bg);
  color: var(--ex-text);
  font-size: 13px;
}
.dsh-invest-executor-session button,
.dsh-invest-executor-session input,
.dsh-invest-executor-session select { font: inherit; color: inherit; }
.dsh-invest-executor-session button { cursor: pointer; }
.dsh-invest-executor-session-header {
  flex: 0 0 auto;
  padding: 10px 16px 0;
  border-bottom: 1px solid var(--ex-line);
  background: var(--ex-bg);
}
.dsh-invest-executor-session-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  min-width: 0;
}
.dsh-invest-executor-session-title-copy { min-width: 0; flex: 0 1 auto; }
.dsh-invest-executor-session-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; margin-top: 2px; color: var(--ex-muted); font-size: 10.5px; line-height: 1.4; }
.dsh-invest-executor-session-sub .strategy { color: var(--ex-text); font-weight: 550; }
.dsh-invest-executor-session-sub .sep { color: var(--ex-dim); }
.dsh-invest-executor-session-sub .mono { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9.5px; }
.dsh-invest-executor-session-title-line h1 {
  margin: 0;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  line-height: 20px;
  font-weight: 560;
  letter-spacing: -.01em;
}
.dsh-invest-executor-session-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 8px;
  border: 1px solid color-mix(in srgb, var(--ex-green) 26%, var(--ex-line));
  border-radius: 999px;
  background: color-mix(in srgb, var(--ex-green) 14%, transparent);
  color: var(--ex-green);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}
.dsh-invest-executor-session-status::before { content: ""; width: 5px; height: 5px; border-radius: 999px; background: currentColor; }
.dsh-invest-executor-session-accounts { position: relative; flex: 0 0 auto; }
.dsh-invest-executor-session-accounts > button {
  height: 26px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--ex-muted);
  font-size: 11.5px;
  white-space: nowrap;
}
.dsh-invest-executor-session-accounts > button:hover { background: var(--ex-panel); color: var(--ex-text); }
.dsh-invest-executor-session-accounts [data-account-dot] {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-left: -3px;
  border: 1.5px solid var(--ex-bg);
  border-radius: 999px;
  background: var(--ex-dim);
}
.dsh-invest-executor-session-accounts [data-account-dot][data-selected="true"] { background: var(--ex-green); }
.dsh-invest-executor-session-account-menu,
.dsh-invest-executor-session-executor-menu,
.dsh-invest-executor-session-mode-menu {
  position: fixed;
  z-index: 70;
  width: 248px;
  padding: 6px;
  border: 1px solid var(--ex-line-2);
  border-radius: 10px;
  background: var(--ex-bg);
  box-shadow: 0 16px 40px rgba(0,0,0,.34);
}
.dsh-invest-executor-session-account-menu [data-account-row],
.dsh-invest-executor-session-executor-menu [data-executor-row],
.dsh-invest-executor-session-executor-menu [data-executor-all-row] {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 5px;
  border-radius: 7px;
  color: var(--ex-muted);
  font-size: 11px;
  cursor: pointer;
}
.dsh-invest-executor-session-account-menu [data-account-row]:hover,
.dsh-invest-executor-session-executor-menu [data-executor-row]:hover,
.dsh-invest-executor-session-executor-menu [data-executor-all-row]:hover { background: var(--ex-panel); color: var(--ex-text); }
.dsh-invest-executor-session-account-menu input,
.dsh-invest-executor-session-executor-menu input { width: 14px; height: 14px; margin: 0; accent-color: var(--ex-green); }
.dsh-invest-executor-session-account-menu [data-account-all] { width: 100%; margin-top: 4px; padding: 6px; border: 0; border-radius: 6px; background: var(--ex-panel); color: var(--ex-muted); }
.dsh-invest-executor-session-tabs-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  min-width: 0;
}
.dsh-invest-executor-session-tabs {
  display: flex;
  align-items: center;
  gap: 22px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  margin-left: -10px;
}
.dsh-invest-executor-session-tabs::-webkit-scrollbar { display: none; }
.dsh-invest-executor-session-tabs button {
  position: relative;
  height: 32px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: var(--ex-muted);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}
.dsh-invest-executor-session-tabs button:hover { color: var(--ex-text); }
.dsh-invest-executor-session-tabs button[aria-selected="true"] { color: var(--ex-text); }
.dsh-invest-executor-session-tabs button[aria-selected="true"]::after {
  content: "";
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--ex-green);
}
.dsh-invest-executor-session-chat-tab { display: inline-flex; align-items: center; }
.dsh-invest-executor-session-chat-tab [data-chat-mode-trigger] {
  width: 18px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ex-dim);
}
.dsh-invest-executor-session-chat-tab [data-chat-mode-trigger]:hover { background: var(--ex-panel); color: var(--ex-muted); }
.dsh-invest-executor-session-tabs-actions { display: flex; align-items: center; gap: 5px; margin-left: auto; flex: 0 0 auto; }
.dsh-invest-executor-session-mini {
  height: 23px;
  padding: 0 8px;
  border: 1px solid var(--ex-line);
  border-radius: 6px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 10.5px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.dsh-invest-executor-session-mini:hover { border-color: var(--ex-line-2); color: var(--ex-text); }
.dsh-invest-executor-session-mini.danger { color: var(--ex-red); border-color: color-mix(in srgb, var(--ex-red) 22%, var(--ex-line)); }
.dsh-invest-executor-session-mini:disabled { opacity: .45; cursor: not-allowed; }
.dsh-invest-executor-session [data-ticket] input,
.dsh-invest-executor-session [data-ticket] select { color: var(--ex-text); background: var(--ex-panel-2); }
.dsh-invest-executor-session [data-ticket] input::placeholder { color: var(--ex-dim); }
.dsh-invest-executor-session-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: var(--ex-bg);
  position: relative;
}
.dsh-invest-executor-session-pane {
  height: 100%;
  overflow: auto;
  padding: 14px 16px 18px;
  scrollbar-width: thin;
  scrollbar-color: var(--ex-line-2) transparent;
}
.dsh-invest-executor-session-pane::-webkit-scrollbar { width: 9px; }
.dsh-invest-executor-session-pane::-webkit-scrollbar-thumb { background: var(--ex-line-2); border: 3px solid var(--ex-bg); border-radius: 999px; }
.dsh-invest-executor-session-chat-rows { display: flex; flex-direction: column; gap: 2px; padding: 2px 0 10px; }
.dsh-invest-executor-session-chat-rows [data-chat-row] {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 3px 0;
  min-width: 0;
}
.dsh-invest-executor-session-chat-rows [data-chat-row][data-align="end"] { justify-content: flex-end; }
.dsh-invest-executor-session-chat-bubble {
  min-width: 0;
  max-width: 72%;
  padding: 8px 10px;
  border: 1px solid var(--ex-line);
  border-radius: 12px;
  background: var(--ex-panel);
  line-height: 1.55;
}
.dsh-invest-executor-session-chat-rows [data-align="end"] .dsh-invest-executor-session-chat-bubble {
  max-width: 70%;
  border-left: 2px solid color-mix(in srgb, var(--ex-green) 55%, var(--ex-line));
  border-radius: 4px 12px 12px 12px;
  background: var(--ex-panel-2);
}
.dsh-invest-executor-session-chat-rows [data-align="start"] .dsh-invest-executor-session-chat-bubble {
  border-right: 2px solid var(--ex-line-2);
  border-radius: 12px 4px 12px 12px;
}
.dsh-invest-executor-session-chat-rows [data-kind="agent"] .dsh-invest-executor-session-chat-bubble { border-right-color: color-mix(in srgb, var(--ex-violet) 55%, var(--ex-line)); }
.dsh-invest-executor-session-chat-rows [data-kind="venue"] .dsh-invest-executor-session-chat-bubble,
.dsh-invest-executor-session-chat-rows [data-kind="approval"] .dsh-invest-executor-session-chat-bubble { border-right-color: color-mix(in srgb, var(--ex-amber) 55%, var(--ex-line)); }
.dsh-invest-executor-session-chat-meta {
  margin-bottom: 4px;
  color: var(--ex-dim);
  font-family: var(--ex-mono);
  font-size: 9px;
}
.dsh-invest-executor-session-chat-title { color: var(--ex-text); font-size: 12px; font-weight: 600; }
.dsh-invest-executor-session-chat-body { margin-top: 4px; color: var(--ex-muted); font-size: 11.5px; overflow-wrap: anywhere; }
.dsh-invest-executor-session-load-earlier {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 26px;
  margin: 0 auto 4px;
  border: 0;
  background: transparent;
  color: var(--ex-dim);
  font-family: var(--ex-mono);
  font-size: 9px;
}
.dsh-invest-executor-session-trade { display: flex; flex-direction: column; gap: 10px; }
.dsh-invest-executor-session-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}
.dsh-invest-executor-session-kpi {
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid var(--ex-line);
  border-radius: 9px;
  background: var(--ex-panel);
}
.dsh-invest-executor-session-kpi span { display: block; color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-kpi strong { display: block; margin-top: 3px; color: var(--ex-text); font-family: var(--ex-mono); font-size: 15px; letter-spacing: -.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-invest-executor-session-kpi small { display: block; margin-top: 3px; color: var(--ex-dim); font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-invest-executor-session-equity {
  border: 1px solid var(--ex-line);
  border-radius: 10px;
  background: var(--ex-panel);
  overflow: hidden;
}
.dsh-invest-executor-session-equity header { display: flex; align-items: center; gap: 7px; padding: 8px 10px; border-bottom: 1px solid var(--ex-line); }
.dsh-invest-executor-session-equity header h3 { margin: 0; font-size: 12px; font-weight: 650; }
.dsh-invest-executor-session-equity header span { color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-equity svg { display: block; width: 100%; height: auto; padding: 7px 9px; }
.dsh-invest-executor-session-records { display: flex; flex-direction: column; gap: 8px; }
.dsh-invest-executor-session-record-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-invest-executor-session-record-head h2 { margin: 0; font-size: 14px; font-weight: 600; }
.dsh-invest-executor-session-record-head span { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 10px; }
.dsh-invest-executor-session-filters { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-left: auto; }
.dsh-invest-executor-session-filters select {
  height: 26px;
  padding: 0 7px;
  border: 1px solid var(--ex-line);
  border-radius: 7px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 10px;
}
.dsh-invest-executor-session-record-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border: 1px solid var(--ex-line);
  border-radius: 10px;
  background: var(--ex-panel);
}
.dsh-invest-executor-session-record-row b { color: var(--ex-text); font-size: 11.5px; }
.dsh-invest-executor-session-record-row span { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 10px; }
.dsh-invest-executor-session-record-row .status { margin-left: auto; color: var(--ex-muted); }
.dsh-invest-executor-session-dock { flex: 0 0 auto; position: relative; padding: 0 10px 10px; }
.dsh-invest-executor-session-dock-body {
  max-height: min(58vh, 520px);
  transition: max-height 240ms ease, opacity 180ms ease;
  overflow: hidden;
  border: 1px solid var(--ex-line);
  border-bottom: 0;
  border-radius: 12px 12px 0 0;
  background: var(--ex-panel);
}
.dsh-invest-executor-session [data-collapsed="true"] .dsh-invest-executor-session-dock-body { max-height: 0; opacity: 0; border-color: transparent; }
.dsh-invest-executor-session-dock-inner { padding: 10px; }
.dsh-invest-executor-session-dock-bar {
  min-height: 42px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 1px solid var(--ex-line);
  border-radius: 12px;
  background: var(--ex-panel);
  box-shadow: 0 10px 30px rgba(0,0,0,.18);
  flex-wrap: nowrap;
}
.dsh-invest-executor-session-dock-bar button { min-height: 34px; padding: 4px 8px; border: 0; border-radius: 7px; background: transparent; color: var(--ex-muted); }
.dsh-invest-executor-session-dock-bar button[aria-selected="true"] { background: var(--ex-panel-2); color: var(--ex-text); }
.dsh-invest-executor-session-dock-bar [data-dock-fold] { width: 34px; padding: 0; display: grid; place-items: center; font-size: 14px; }
.dsh-invest-executor-session [data-dock-alert] { display: inline-block; width: 6px; height: 6px; margin-left: 4px; border-radius: 999px; background: var(--ex-amber); }
.dsh-invest-executor-session [data-ticket] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(210px, 280px);
  gap: 12px;
}
.dsh-invest-executor-session [data-ticket] form { display: grid; gap: 7px; min-width: 0; }
.dsh-invest-executor-session [data-ticket] label { display: grid; grid-template-columns: 58px minmax(0, 1fr) auto; align-items: center; gap: 7px; }
.dsh-invest-executor-session [data-ticket] label > span:first-child { color: var(--ex-dim); font-size: 10px; }
.dsh-invest-executor-session [data-ticket] input,
.dsh-invest-executor-session [data-ticket] select { min-width: 0; height: 30px; padding: 0 8px; border: 1px solid var(--ex-line); border-radius: 7px; background: var(--ex-panel-2); }
.dsh-invest-executor-session [data-ticket] [data-ticket-submit] { height: 34px; border: 0; border-radius: 8px; background: var(--ex-green); color: #04291c; font-weight: 650; }
.dsh-invest-executor-session [data-ticket] [data-ticket-submit]:disabled { opacity: .5; }
.dsh-invest-executor-session [data-ticket-book] { border: 1px solid var(--ex-line); border-radius: 9px; background: var(--ex-panel-2); padding: 8px; min-height: 160px; }
.dsh-invest-executor-session [data-ob-row] { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 2px 0; font-family: var(--ex-mono); font-size: 10px; }
.dsh-invest-executor-session [data-ob-asks] [data-ob-row] { color: var(--ex-red); }
.dsh-invest-executor-session [data-ob-bids] [data-ob-row] { color: var(--ex-green); }
.dsh-invest-executor-session [data-ob-mid] { color: var(--ex-dim); font-size: 9px; text-align: center; padding: 4px 0; }
.dsh-invest-executor-session [data-ob-empty] { color: var(--ex-dim); font-size: 10px; text-align: center; padding: 12px; }
.dsh-invest-executor-session [data-action-card],
.dsh-invest-executor-session [data-approval-panel],
.dsh-invest-executor-session [data-approval-thread],
.dsh-invest-executor-session [data-reconcile-thread] { border: 1px solid var(--ex-line); border-radius: 10px; background: var(--ex-panel-2); padding: 10px; }
.dsh-invest-executor-session [data-approval-action],
.dsh-invest-executor-session [data-approval-policy],
.dsh-invest-executor-session [data-approval-timeout-now] { min-height: 28px; border: 1px solid var(--ex-line); border-radius: 7px; background: transparent; }
.dsh-invest-executor-session [data-approval-action="allow"] { border-color: color-mix(in srgb, var(--ex-green) 30%, var(--ex-line)); color: var(--ex-green); }
.dsh-invest-executor-session-page-error { margin: 0; padding: 8px 12px; border-bottom: 1px solid color-mix(in srgb, var(--ex-red) 30%, var(--ex-line)); background: color-mix(in srgb, var(--ex-red) 8%, var(--ex-bg)); color: var(--ex-red); font-size: 11px; }
@container (max-width: 1000px) {
  .dsh-invest-executor-session-tabs { gap: 2px; }
}
@container (max-width: 560px) {
  .dsh-invest-executor-session-title-line { flex-wrap: wrap; }
  .dsh-invest-executor-session-title-copy { min-width: 0; flex: 0 1 auto; }
.dsh-invest-executor-session-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; margin-top: 2px; color: var(--ex-muted); font-size: 10.5px; line-height: 1.4; }
.dsh-invest-executor-session-sub .strategy { color: var(--ex-text); font-weight: 550; }
.dsh-invest-executor-session-sub .sep { color: var(--ex-dim); }
.dsh-invest-executor-session-sub .mono { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9.5px; }
.dsh-invest-executor-session-title-line h1 { max-width: calc(100% - 40px); }
  .dsh-invest-executor-session-trade-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-executor-session [data-ticket] { grid-template-columns: 1fr; }
  .dsh-invest-executor-session [data-ticket] label { grid-template-columns: 50px minmax(0, 1fr) auto; }
}
.dsh-invest-executor-session-pos-ledger { display: flex; flex-direction: column; gap: 10px; }
.dsh-invest-executor-session-pos-account { display: flex; align-items: center; gap: 8px; padding: 7px 9px; border: 1px solid var(--ex-line); border-radius: 9px; background: var(--ex-panel-2); }
.dsh-invest-executor-session-pos-account b { color: var(--ex-text); font-size: 12px; }
.dsh-invest-executor-session-pos-account span { color: var(--ex-dim); font-size: 10px; }
.dsh-invest-executor-session-pos-balance { margin-left: auto; font-family: var(--ex-mono); color: var(--ex-muted); }
.dsh-invest-executor-session-pos-ribbon { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; margin: 6px 0; }
.dsh-invest-executor-session-pos-ribbon > div { padding: 7px 8px; border: 1px solid var(--ex-line); border-radius: 8px; background: var(--ex-panel); }
.dsh-invest-executor-session-pos-ribbon span { display: block; color: var(--ex-dim); font-size: 9px; }
.dsh-invest-executor-session-pos-ribbon b { display: block; margin-top: 2px; font-family: var(--ex-mono); font-size: 12px; }
.dsh-invest-executor-session-pos-row { display: flex; align-items: center; gap: 8px; padding: 7px 9px; border-top: 1px solid var(--ex-line); color: var(--ex-muted); }
.dsh-invest-executor-session-pos-row b { color: var(--ex-text); }
.dsh-invest-executor-session-pos-row span { font-family: var(--ex-mono); font-size: 10px; }
.dsh-invest-executor-session-pos-row .up { color: var(--ex-green); }
.dsh-invest-executor-session-pos-row .down { color: var(--ex-red); }
.dsh-invest-executor-session-filter { height: 26px; padding: 0 8px; border: 1px solid var(--ex-line, #242c37); border-radius: 7px; background: var(--ex-panel, #141922); color: var(--ex-muted, #9aa7b8); font-size: 10px; }
.dsh-invest-executor-session-filter[aria-expanded="true"] { color: var(--ex-text, #e9eef7); }
.dsh-invest-executor-session-filter-menu { position: fixed; z-index: 70; width: 168px; padding: 6px; border: 1px solid var(--ex-line-2, #303947); border-radius: 9px; background: var(--dsw-alias-bg-base, #0f1319); box-shadow: 0 16px 40px rgba(0,0,0,.34); }
.dsh-invest-executor-session-filter-menu button { width: 100%; height: 27px; padding: 0 7px; border: 0; border-radius: 5px; background: transparent; color: var(--ex-muted, #9aa7b8); font-size: 10.5px; text-align: left; }
.dsh-invest-executor-session-filter-menu button:hover { background: var(--dsw-alias-bg-layer-1, #141922); color: var(--ex-text, #e9eef7); }
.dsh-invest-executor-session [data-chat][data-mode="compact"] [data-chat-row] { margin: 1px 0; }
.dsh-invest-executor-session [data-chat][data-mode="compact"] .dsh-invest-executor-session-chat-bubble { padding: 5px 8px; border-width: 0 1px 0 1px; background: transparent; }
.dsh-invest-executor-session [data-chat][data-mode="compact"] .dsh-invest-executor-session-chat-title { font-size: 11px; color: var(--ex-muted); }
.dsh-invest-executor-session [data-chat][data-mode="detailed"] .dsh-invest-executor-session-chat-bubble { max-width: 82%; }
.dsh-invest-executor-session [data-chat][data-mode="balanced"] [data-kind="system"] .dsh-invest-executor-session-chat-title { font-size: 11.5px; }
.dsh-invest-executor-session-chat-aside { flex: 0 1 28%; max-width: 32%; min-width: 0; display: flex; flex-direction: column; gap: 1px; padding-top: 2px; color: var(--ex-dim); font-size: 9px; line-height: 1.4; }
.dsh-invest-executor-session-chat-aside .who { color: var(--ex-muted); font-size: 10px; }
.dsh-invest-executor-session-chat-rows [data-align="end"] .dsh-invest-executor-session-chat-aside { text-align: right; order: 1; }
.dsh-invest-executor-session-chat-rows [data-align="start"] .dsh-invest-executor-session-chat-aside { order: 2; text-align: left; }
.dsh-invest-executor-session [data-chat][data-mode="compact"] .dsh-invest-executor-session-chat-aside { display: none; }
.dsh-invest-executor-session [data-ticket-side-buy],
.dsh-invest-executor-session [data-ticket-side-sell] { height: 32px; border: 1px solid var(--ex-line); border-radius: 8px; background: var(--ex-panel-2); color: var(--ex-muted); font-size: 12px; font-weight: 600; }
.dsh-invest-executor-session [data-ticket-side-buy][aria-pressed="true"] { border-color: color-mix(in srgb, var(--ex-green) 55%, var(--ex-line)); background: color-mix(in srgb, var(--ex-green) 16%, var(--ex-panel)); color: var(--ex-green); }
.dsh-invest-executor-session [data-ticket-side-sell][aria-pressed="true"] { border-color: color-mix(in srgb, var(--ex-red) 55%, var(--ex-line)); background: color-mix(in srgb, var(--ex-red) 14%, var(--ex-panel)); color: var(--ex-red); }
.dsh-invest-executor-session [data-ticket] input:focus,
.dsh-invest-executor-session [data-ticket] select:focus { outline: 2px solid color-mix(in srgb, var(--ex-blue) 45%, transparent); outline-offset: 1px; }
.dsh-invest-executor-session [data-ticket-book] [data-ob-empty] { display: grid; place-items: center; min-height: 140px; }
`;

const injected = new WeakSet<Document>();

export function ensureSessionUiStyles(doc: Document = document): () => void {
  if (injected.has(doc)) return () => undefined;
  injected.add(doc);
  const style = doc.createElement('style');
  style.setAttribute('data-dsh-invest-executor', 'session-ui');
  style.textContent = SESSION_UI_CSS;
  doc.head.appendChild(style);
  return () => { style.remove(); injected.delete(doc); };
}
