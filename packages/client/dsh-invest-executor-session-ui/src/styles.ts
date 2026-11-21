export const SESSION_UI_CSS = `
.dsh-invest-executor-session-page { display: flex; flex-direction: column; flex: 1 1 auto; height: 100%; min-height: 0; overflow: hidden; }
.dsh-invest-executor-session {
  --ex-bg: var(--dsw-alias-bg-base, #0f1319);
  --ex-panel: var(--dsw-alias-bg-layer-1, #141922);
  --ex-panel-2: var(--dsw-alias-bg-layer-2, #191f29);
  --ex-panel-3: var(--dsw-alias-bg-layer-3, #1f2632);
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
  --ex-shadow-pop: 0 16px 40px rgba(0,0,0,.28);
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--ex-bg);
  color: var(--ex-text);
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.dsh-invest-executor-session button,
.dsh-invest-executor-session input,
.dsh-invest-executor-session select { font: inherit; color: inherit; }
.dsh-invest-executor-session button { cursor: pointer; }
.dsh-invest-executor-session button:disabled { cursor: not-allowed; }
.dsh-invest-executor-session-header {
  flex: 0 0 auto;
  box-sizing: border-box;
  /* agent session 的同一条基线：10 top + 30 title + 10 tab margin + 25 tab。 */
  min-height: 76px;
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
.dsh-invest-executor-session-title-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 0 1 auto;
}
.dsh-invest-executor-session-title-copy { min-width: 0; flex: 0 1 auto; }
/* 页面栈里的返回键：放进标题行开头，不另起一行 Header。 */
.dsh-invest-executor-session-back {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  /* 24px 命中区里 15px 的箭头居中,视觉上比内容左缘右移约 6px;左移回来,
     让返回箭头与「对话」同一条竖线(命中区仍以内容左缘为中轴)。 */
  position: relative;
  left: -6px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--ex-muted);
  cursor: pointer;
}
.dsh-invest-executor-session-back:hover {
  background: var(--ex-panel-2);
  color: var(--ex-text);
}
.dsh-invest-executor-session-back:focus-visible {
  outline: 2px solid var(--ex-blue);
  outline-offset: 1px;
}
.dsh-invest-executor-session-back svg { width: 15px; height: 15px; }
.dsh-invest-executor-session-title-line h1 {
  margin: 0;
  min-width: 0;
  max-width: 100%;
  /* 设计稿允许标题换行：窄栏里不把组合名截成省略号。 */
  overflow-wrap: anywhere;
  color: var(--ex-text);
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
  flex: 0 0 auto;
  border: 1px solid color-mix(in srgb, var(--ex-green) 26%, var(--ex-line));
  border-radius: 999px;
  background: color-mix(in srgb, var(--ex-green) 14%, transparent);
  color: var(--ex-green);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}
.dsh-invest-executor-session-status::before { content: ""; width: 5px; height: 5px; border-radius: 999px; background: currentColor; }
.dsh-invest-executor-session-status[data-session-status="paused"] {
  border-color: color-mix(in srgb, var(--ex-amber) 28%, var(--ex-line));
  background: color-mix(in srgb, var(--ex-amber) 12%, transparent);
  color: var(--ex-amber);
}
.dsh-invest-executor-session-status[data-session-status="stopped"],
.dsh-invest-executor-session-status[data-session-status="created"] {
  border-color: var(--ex-line);
  background: var(--ex-panel);
  color: var(--ex-muted);
}
.dsh-invest-executor-session-status[data-session-status="failed"],
.dsh-invest-executor-session-status[data-session-status="interrupted"] {
  border-color: color-mix(in srgb, var(--ex-red) 28%, var(--ex-line));
  background: color-mix(in srgb, var(--ex-red) 12%, transparent);
  color: var(--ex-red);
}
.dsh-invest-executor-session-header-actions { margin-left: auto; display: flex; align-items: center; gap: 5px; flex: 0 0 auto; }
.dsh-invest-executor-session-header-action {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ex-line);
  border-radius: 8px;
  background: var(--ex-panel-2);
  color: var(--ex-muted);
}
.dsh-invest-executor-session-header-action:hover { border-color: var(--ex-line-2); background: var(--ex-panel-3); color: var(--ex-text); }
.dsh-invest-executor-session-header-action[data-copied="true"] { border-color: color-mix(in srgb, var(--ex-green) 30%, var(--ex-line)); color: var(--ex-green); }
.dsh-invest-executor-session-header-action svg { width: 15px; height: 15px; }
.dsh-invest-executor-session-header-action:focus-visible { outline: 2px solid color-mix(in srgb, var(--ex-blue) 55%, transparent); outline-offset: 1px; }
.dsh-invest-executor-session-accounts { position: relative; flex: 0 0 auto; min-width: 0; }
.dsh-invest-executor-session-account-trigger {
  height: 26px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--ex-muted);
  font-size: 11.5px;
  white-space: nowrap;
}
.dsh-invest-executor-session-account-trigger:hover { background: var(--ex-panel); color: var(--ex-text); }
.dsh-invest-executor-session-account-trigger[aria-expanded="true"] { background: var(--ex-panel); color: var(--ex-text); }
.dsh-invest-executor-session-account-icons { display: inline-flex; align-items: center; }
/* 第三方 venue 徽标：字母 + 品牌色。与账户菜单、执行器菜单里的 venue 徽标同构。 */
.dsh-invest-executor-session-account-icon {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  margin-left: -4px;
  border: 1.5px solid var(--ex-bg);
  border-radius: 5px;
  background: color-mix(in srgb, currentColor 16%, var(--ex-panel));
  font-family: var(--ex-mono);
  font-size: 8.5px;
  font-weight: 750;
  line-height: 1;
}
.dsh-invest-executor-session-account-icon:first-child { margin-left: 0; }
.dsh-invest-executor-session-account-icon[data-selected="false"] { opacity: .3; }
.dsh-invest-executor-session-account-chevron { width: 10px; height: 10px; flex: 0 0 auto; color: var(--ex-dim); }
.dsh-invest-executor-session-tabs-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 16px 20px;
  min-width: 0;
  margin-top: 10px;
}
/* tab 多于可用宽度时横向滚动,不再换行。tab 按钮用 -10px 上边距吃掉 header 的
   留白,scrollport 顶上也留 10px,否则滚动容器会把 tab 的上半截裁掉。 */
.dsh-invest-executor-session-tabs-scroll {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  padding-top: 10px;
  margin-top: -10px;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}
.dsh-invest-executor-session-tabs-scroll::-webkit-scrollbar { display: none; }
.dsh-invest-executor-session-tabs {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: nowrap;
  align-items: flex-start;
  gap: 32px;
  min-height: 25px;
}
.dsh-invest-executor-session-tab-button {
  position: relative;
  box-sizing: border-box;
  min-height: 35px;
  flex: 0 0 auto;
  margin: -10px -10px 0;
  padding: 10px 10px 9px;
  border: 0;
  background: transparent;
  color: var(--ex-dim);
  font-size: 13px;
  line-height: 16px;
  font-weight: 500;
  white-space: nowrap;
  transition: color .15s ease;
}
.dsh-invest-executor-session-tab-button:hover { color: var(--ex-text); }
.dsh-invest-executor-session-tab-button[aria-selected="true"] { color: var(--ex-text); }
.dsh-invest-executor-session-tab-button::after {
  content: "";
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: transparent;
}
.dsh-invest-executor-session-tab-button[aria-selected="true"]::after { background: var(--ex-green); }
.dsh-invest-executor-session-tab-button:focus-visible {
  border-radius: 4px;
  outline: 2px solid color-mix(in srgb, var(--ex-blue) 55%, transparent);
  outline-offset: -2px;
}
.dsh-invest-executor-session-chat-tab { display: inline-flex; align-items: center; flex: 0 0 auto; }
.dsh-invest-executor-session-tab-chevron-btn {
  position: relative;
  width: 22px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  /* tab 的负外边距已经吃掉了右内边距:这里贴到文字边缘,让 V 紧挨着「对话」。 */
  margin: 2px -4px 0 0;
  /* 对话 tab 的按钮盒比文字行高 19px(上下 10/9 内边距 + 负外边距),flex 居中落在按钮盒上,
     中心比文字行低约 6px;上移补回来,否则 V 会压在下半行。 */
  top: -6px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ex-dim);
  transition: background-color .15s ease, color .15s ease;
}
/* 可见按钮 22×28;命中区 32×32,右侧 10px 落进 tab 间距里,不压相邻 tab。 */
.dsh-invest-executor-session-tab-chevron-btn::before { content: ""; position: absolute; inset: -2px -10px -2px 0; }
/* 宿主亮色下 bg-layer-1 与 header 同色,hover/展开底色用文字色混出来,两套主题都看得见。 */
.dsh-invest-executor-session-tab-chevron-btn:hover { background: color-mix(in srgb, var(--ex-text) 7%, transparent); color: var(--ex-muted); }
.dsh-invest-executor-session-tab-chevron-btn[aria-expanded="true"] { background: color-mix(in srgb, var(--ex-text) 10%, transparent); color: var(--ex-text); }
.dsh-invest-executor-session-tab-chevron { width: 12px; height: 12px; transition: transform .24s cubic-bezier(.34,1.56,.64,1); }
.dsh-invest-executor-session-tab-chevron-btn[aria-expanded="true"] .dsh-invest-executor-session-tab-chevron { transform: rotate(180deg); }
.dsh-invest-executor-session-tabs-actions { display: flex; align-items: center; gap: 5px; margin-left: auto; flex: 0 0 auto; }
.dsh-invest-executor-session-action-button {
  height: 26px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border: 1px solid var(--ex-line);
  border-radius: 7px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 10.5px;
  white-space: nowrap;
}
.dsh-invest-executor-session-action-button:hover { border-color: var(--ex-line-2); color: var(--ex-text); }
.dsh-invest-executor-session-action-button svg { width: 12px; height: 12px; flex: 0 0 auto; }
.dsh-invest-executor-session-action-danger { color: var(--ex-red); border-color: color-mix(in srgb, var(--ex-red) 24%, var(--ex-line)); }
.dsh-invest-executor-session-action-button:disabled { opacity: .45; }
.dsh-invest-executor-session-body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  background: var(--ex-bg);
}
.dsh-invest-executor-session-body::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 22px;
  pointer-events: none;
  background: linear-gradient(transparent, var(--ex-bg));
  z-index: 1;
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
.dsh-invest-executor-session-load-earlier {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 26px;
  margin: 0 auto 6px;
  border: 0;
  background: transparent;
  color: var(--ex-dim);
  font-family: var(--ex-mono);
  font-size: 9px;
}
.dsh-invest-executor-session-load-earlier:hover { color: var(--ex-muted); }
.dsh-invest-executor-session-load-dot {
  width: 7px;
  height: 7px;
  border: 1.5px solid var(--ex-line-2);
  border-top-color: var(--ex-muted);
  border-radius: 999px;
  animation: dsh-invest-executor-session-spin .9s linear infinite;
}
.dsh-invest-executor-session-chat-rows { display: flex; flex-direction: column; gap: 5px; padding: 2px 0 10px; }
.dsh-invest-executor-session-chat-row { display: flex; align-items: flex-start; gap: 9px; margin: 3px 0; min-width: 0; }
.dsh-invest-executor-session-chat-row[data-align="end"] { justify-content: flex-end; }
.dsh-invest-executor-session-chat-bubble {
  order: 1;
  min-width: 0;
  max-width: 72%;
  padding: 9px 11px;
  border: 1px solid var(--ex-line);
  border-radius: 12px;
  background: var(--ex-panel);
  line-height: 1.55;
}
.dsh-invest-executor-session-chat-row[data-align="end"] .dsh-invest-executor-session-chat-bubble {
  order: 2;
  max-width: 70%;
  border-left: 2px solid color-mix(in srgb, var(--ex-green) 55%, var(--ex-line));
  border-radius: 4px 12px 12px 12px;
  background: var(--ex-panel-2);
}
.dsh-invest-executor-session-chat-row[data-align="start"] .dsh-invest-executor-session-chat-bubble {
  min-width: min(320px, 55%);
  border-right: 2px solid var(--ex-line-2);
  border-radius: 12px 4px 12px 12px;
}
.dsh-invest-executor-session-chat-row[data-kind="agent"] .dsh-invest-executor-session-chat-bubble { border-right-color: color-mix(in srgb, var(--ex-violet) 55%, var(--ex-line)); }
.dsh-invest-executor-session-chat-row[data-kind="venue"] .dsh-invest-executor-session-chat-bubble,
.dsh-invest-executor-session-chat-row[data-kind="approval"] .dsh-invest-executor-session-chat-bubble,
.dsh-invest-executor-session-chat-row[data-kind="reconcile"] .dsh-invest-executor-session-chat-bubble { border-right-color: color-mix(in srgb, var(--ex-amber) 55%, var(--ex-line)); }
.dsh-invest-executor-session-chat-row[data-kind="session"] .dsh-invest-executor-session-chat-bubble {
  max-width: 78%;
  border-right-color: color-mix(in srgb, var(--ex-green) 45%, var(--ex-line));
}
.dsh-invest-executor-session-chat-row[data-kind="session"] .dsh-invest-executor-session-chat-who { color: var(--ex-green); }
.dsh-invest-executor-session-chat-title { color: var(--ex-text); font-size: 12px; font-weight: 600; line-height: 1.4; }
.dsh-invest-executor-session-chat-body { margin-top: 4px; color: var(--ex-muted); font-size: 11.5px; line-height: 1.55; overflow-wrap: anywhere; }
.dsh-invest-executor-session-chat-aside {
  order: 2;
  flex: 0 1 28%;
  max-width: 32%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding-top: 1px;
  color: var(--ex-dim);
  font-size: 9px;
  line-height: 1.4;
}
.dsh-invest-executor-session-chat-row[data-align="end"] .dsh-invest-executor-session-chat-aside { order: 1; text-align: right; }
.dsh-invest-executor-session-chat-who { color: var(--ex-muted); font-size: 10px; font-weight: 600; }
.dsh-invest-executor-session-chat-row[data-kind="agent"] .dsh-invest-executor-session-chat-who { color: var(--ex-violet); }
.dsh-invest-executor-session-chat-row[data-kind="venue"] .dsh-invest-executor-session-chat-who,
.dsh-invest-executor-session-chat-row[data-kind="approval"] .dsh-invest-executor-session-chat-who { color: var(--ex-amber); }
.dsh-invest-executor-session-chat-time { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; white-space: nowrap; }
.dsh-invest-executor-session-chat-notice {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex-wrap: wrap;
  max-width: 94%;
  margin: 5px auto;
  padding: 0 10px;
  color: var(--ex-dim);
  font-size: 10px;
  line-height: 1.5;
  text-align: center;
}
.dsh-invest-executor-session-chat-notice-dot { width: 4px; height: 4px; flex: 0 0 auto; border-radius: 999px; background: var(--ex-line-2); }
.dsh-invest-executor-session-chat-notice[data-tone="ok"] .dsh-invest-executor-session-chat-notice-dot { background: var(--ex-green); }
.dsh-invest-executor-session-chat-notice[data-tone="info"] .dsh-invest-executor-session-chat-notice-dot { background: var(--ex-blue); }
.dsh-invest-executor-session-chat-notice[data-tone="warn"] .dsh-invest-executor-session-chat-notice-dot { background: var(--ex-amber); }
.dsh-invest-executor-session-chat-notice[data-tone="bad"] .dsh-invest-executor-session-chat-notice-dot { background: var(--ex-red); }
.dsh-invest-executor-session-chat-notice-actor { color: var(--ex-dim); font-size: 8.5px; }
.dsh-invest-executor-session-chat-notice-text { color: var(--ex-muted); }
.dsh-invest-executor-session-chat-notice-detail { flex-basis: 100%; color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-chat-notice-time { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; }
.dsh-invest-executor-session-chat-row[data-kind="turn"] { justify-content: stretch; margin: 8px 0 3px; }
.dsh-invest-executor-session-chat-turn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  color: var(--ex-dim);
  font-family: var(--ex-mono);
  font-size: 9px;
  line-height: 1.45;
  white-space: nowrap;
}
.dsh-invest-executor-session-chat-turn::before,
.dsh-invest-executor-session-chat-turn::after { content: ""; flex: 1; height: 1px; background: var(--ex-line); }
.dsh-invest-executor-session-chat-turn small { color: var(--ex-dim); font-size: 8.5px; }
.dsh-invest-executor-session-chat-meta {
  margin-bottom: 4px;
  color: var(--ex-dim);
  font-family: var(--ex-mono);
  font-size: 9px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.dsh-invest-executor-session-chat-head { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.dsh-invest-executor-session-chat-status {
  flex: 0 0 auto;
  padding: 1px 5px;
  border: 1px solid var(--ex-line);
  border-radius: 999px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 9px;
  font-weight: 600;
  line-height: 1.35;
  white-space: nowrap;
}
.dsh-invest-executor-session-chat-status[data-tone="ok"] { color: var(--ex-green); border-color: color-mix(in srgb, var(--ex-green) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-green) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-chat-status[data-tone="warn"] { color: var(--ex-amber); border-color: color-mix(in srgb, var(--ex-amber) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-amber) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-chat-status[data-tone="bad"] { color: var(--ex-red); border-color: color-mix(in srgb, var(--ex-red) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-red) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-chat-status[data-tone="info"] { color: var(--ex-blue); border-color: color-mix(in srgb, var(--ex-blue) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-blue) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-chat-status-dot {
  flex: 0 0 auto;
  width: 5px;
  height: 5px;
  margin-top: 4px;
  border-radius: 999px;
  background: currentColor;
}
.dsh-invest-executor-session-chat-status-dot[data-tone="ok"] { color: var(--ex-green); }
.dsh-invest-executor-session-chat-status-dot[data-tone="warn"] { color: var(--ex-amber); }
.dsh-invest-executor-session-chat-status-dot[data-tone="bad"] { color: var(--ex-red); }
.dsh-invest-executor-session-chat-status-dot[data-tone="info"] { color: var(--ex-blue); }
.dsh-invest-executor-session-chat-status-dot[data-tone="muted"] { color: var(--ex-dim); }
.dsh-invest-executor-session-chat-event { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 8.5px; }
.dsh-invest-executor-session-chat-id { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 8px; opacity: .7; }
.dsh-invest-executor-session-chat-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px 10px;
  margin: 6px 0 0;
}
.dsh-invest-executor-session-chat-field { display: flex; align-items: baseline; gap: 5px; min-width: 0; }
.dsh-invest-executor-session-chat-field dt { flex: 0 0 auto; color: var(--ex-dim); font-size: 9px; }
.dsh-invest-executor-session-chat-field dd {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  color: var(--ex-muted);
  font-family: var(--ex-mono);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-session-chat-field dd[data-tone="ok"] { color: var(--ex-green); }
.dsh-invest-executor-session-chat-field dd[data-tone="bad"] { color: var(--ex-red); }
.dsh-invest-executor-session-chat-field dd[data-tone="warn"] { color: var(--ex-amber); }
.dsh-invest-executor-session-chat-fill {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 6px;
  color: var(--ex-muted);
  font-family: var(--ex-mono);
  font-size: 9px;
  white-space: nowrap;
}
.dsh-invest-executor-session-chat-fill-bar { flex: 1 1 auto; min-width: 40px; height: 4px; border-radius: 999px; background: var(--ex-line); overflow: hidden; }
.dsh-invest-executor-session-chat-fill-bar i { display: block; height: 100%; border-radius: inherit; background: var(--ex-green); }
.dsh-invest-executor-session-chat-fill-value { color: var(--ex-dim); margin-left: auto; }
.dsh-invest-executor-session-chat-row[data-align="end"] .dsh-invest-executor-session-chat-aside { align-items: flex-end; }
.dsh-invest-executor-session-chat-user-title {
  color: var(--ex-text);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.4;
  text-align: right;
  overflow-wrap: anywhere;
}
.dsh-invest-executor-session-chat-fold { width: 100%; max-width: 94%; margin: 2px auto; }
.dsh-invest-executor-session-chat-fold > summary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 3px 0;
  color: var(--ex-dim);
  font-size: 9.5px;
  line-height: 1.4;
  list-style: none;
  cursor: pointer;
}
.dsh-invest-executor-session-chat-fold > summary::-webkit-details-marker { display: none; }
.dsh-invest-executor-session-chat-fold-chevron { display: inline-block; transition: transform .15s ease; }
.dsh-invest-executor-session-chat-fold[open] .dsh-invest-executor-session-chat-fold-chevron { transform: rotate(90deg); }
.dsh-invest-executor-session-chat-fold-body { display: flex; flex-direction: column; gap: 2px; padding: 2px 0 4px; }
.dsh-invest-executor-session-chat-approval-details { margin-top: 6px; }
.dsh-invest-executor-session-chat-approval-details > summary {
  color: var(--ex-dim);
  font-size: 9.5px;
  line-height: 1.5;
  list-style: none;
  cursor: pointer;
}
.dsh-invest-executor-session-chat-approval-details > summary::-webkit-details-marker { display: none; }
.dsh-invest-executor-session-chat-approval-details > summary::before { content: "›"; display: inline-block; margin-right: 4px; transition: transform .15s ease; }
.dsh-invest-executor-session-chat-approval-details[open] > summary::before { transform: rotate(90deg); }

.dsh-invest-executor-session-chat [data-density="compact"] .dsh-invest-executor-session-chat-bubble {
  padding: 5px 8px;
  border-width: 0 1px;
  background: transparent;
}
.dsh-invest-executor-session-chat [data-density="compact"] .dsh-invest-executor-session-chat-title { color: var(--ex-muted); font-size: 11px; }
.dsh-invest-executor-session-chat [data-density="compact"] .dsh-invest-executor-session-chat-row { margin: 1px 0; }
.dsh-invest-executor-session-chat [data-density="detailed"] .dsh-invest-executor-session-chat-bubble { max-width: 82%; }
.dsh-invest-executor-session-chat .dsh-invest-executor-session-chat-bubble [data-approval-thread] {
  margin-top: 5px;
  padding: 0;
  border: 0;
  background: transparent;
}
.dsh-invest-executor-session-trade { display: flex; flex-direction: column; gap: 12px; }
.dsh-invest-executor-session-trade-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border: 1px solid var(--ex-line);
  border-radius: 10px;
  background: var(--ex-panel);
  overflow: hidden;
}
.dsh-invest-executor-session-trade-kpi { min-width: 0; padding: 9px 11px; border-right: 1px solid var(--ex-line); }
.dsh-invest-executor-session-trade-kpi:last-child { border-right: 0; }
.dsh-invest-executor-session-trade-kpi > span { display: block; color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-trade-kpi > strong {
  display: block;
  margin-top: 3px;
  color: var(--ex-text);
  font-family: var(--ex-mono);
  font-size: 16px;
  font-weight: 560;
  letter-spacing: -.02em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-invest-executor-session-trade-kpi > small { display: block; margin-top: 3px; color: var(--ex-dim); font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-invest-executor-session-trade-up { color: var(--ex-green) !important; }
.dsh-invest-executor-session-trade-down { color: var(--ex-red) !important; }
.dsh-invest-executor-session-equity { border: 1px solid var(--ex-line); border-radius: 10px; background: var(--ex-panel); overflow: hidden; }
.dsh-invest-executor-session-equity header { display: flex; align-items: baseline; gap: 7px; flex-wrap: wrap; padding: 8px 10px; border-bottom: 1px solid var(--ex-line); }
.dsh-invest-executor-session-equity header h3 { margin: 0; color: var(--ex-text); font-size: 12px; font-weight: 600; }
.dsh-invest-executor-session-equity header span { color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-equity-empty { display: grid; gap: 3px; padding: 20px 12px; text-align: center; }
.dsh-invest-executor-session-equity-empty b { color: var(--ex-muted); font-size: 11px; font-weight: 550; }
.dsh-invest-executor-session-equity-empty span { color: var(--ex-dim); font-size: 9.5px; line-height: 1.5; }
.dsh-invest-executor-session-account-ledger { display: flex; flex-direction: column; border-top: 1px solid var(--ex-line); }
.dsh-invest-executor-session-account-ledger-head { display: flex; align-items: baseline; gap: 8px; padding: 10px 0 6px; }
.dsh-invest-executor-session-account-ledger-head b { color: var(--ex-text); font-size: 12px; font-weight: 600; }
.dsh-invest-executor-session-account-ledger-head span { color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-account-slice {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 7px 0;
  border-top: 1px solid var(--ex-line);
}
.dsh-invest-executor-session-account-slice-main { min-width: 0; flex: 1 1 180px; display: flex; flex-direction: column; gap: 1px; }
.dsh-invest-executor-session-account-slice-main b { color: var(--ex-text); font-size: 11px; font-weight: 600; }
.dsh-invest-executor-session-account-slice-main span { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; }
.dsh-invest-executor-session-account-slice-cell { min-width: 80px; color: var(--ex-muted); font-family: var(--ex-mono); font-size: 10.5px; text-align: right; }
.dsh-invest-executor-session-account-slice-cell small { display: block; color: var(--ex-dim); font-family: inherit; font-size: 8.5px; }
.dsh-invest-executor-session-account-empty { margin: 0; padding: 12px 0; color: var(--ex-dim); font-size: 10.5px; }
.dsh-invest-executor-session-records { display: flex; flex-direction: column; gap: 10px; }
.dsh-invest-executor-session-record-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-invest-executor-session-record-head h2 { margin: 0; color: var(--ex-text); font-size: 14px; font-weight: 600; }
.dsh-invest-executor-session-record-head > span { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 10px; }
.dsh-invest-executor-session-filters { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-left: auto; }
.dsh-invest-executor-session-filter {
  height: 26px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  border: 1px solid var(--ex-line);
  border-radius: 7px;
  background: var(--ex-panel);
  color: var(--ex-dim);
  font-size: 10px;
  white-space: nowrap;
}
.dsh-invest-executor-session-filter:hover { border-color: var(--ex-line-2); color: var(--ex-muted); }
.dsh-invest-executor-session-filter[aria-expanded="true"] { color: var(--ex-text); }
.dsh-invest-executor-session-filter[data-filter-active="true"] {
  border-color: color-mix(in srgb, var(--ex-green) 30%, var(--ex-line));
  background: color-mix(in srgb, var(--ex-green) 8%, var(--ex-panel));
  color: var(--ex-text);
}
.dsh-invest-executor-session-filter b { color: var(--ex-muted); font-weight: 560; max-width: 110px; overflow: hidden; text-overflow: ellipsis; }
.dsh-invest-executor-session-filter svg { width: 9px; height: 9px; color: var(--ex-dim); }
.dsh-invest-executor-session-filter-clear {
  height: 26px;
  padding: 0 7px;
  border: 1px dashed var(--ex-line-2);
  border-radius: 7px;
  background: transparent;
  color: var(--ex-dim);
  font-size: 10px;
  white-space: nowrap;
}
.dsh-invest-executor-session-filter-clear:hover { border-color: var(--ex-muted); color: var(--ex-text); }
.dsh-invest-executor-session-record-progress { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9.5px; }
.dsh-invest-executor-session-record-list { border-top: 1px solid var(--ex-line); }
.dsh-invest-executor-session-record-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 2px;
  border-bottom: 1px solid var(--ex-line);
  min-width: 0;
}
.dsh-invest-executor-session-record-row:hover { background: color-mix(in srgb, var(--ex-panel) 55%, transparent); }
.dsh-invest-executor-session-record-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 1px; }
.dsh-invest-executor-session-record-main b { color: var(--ex-text); font-size: 11.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-record-main span { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-record-status {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid var(--ex-line);
  border-radius: 999px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 9px;
  font-weight: 600;
  white-space: nowrap;
}
.dsh-invest-executor-session-record-status[data-order-status="filled"] { color: var(--ex-green); border-color: color-mix(in srgb, var(--ex-green) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-green) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-record-status[data-order-status="partial"],
.dsh-invest-executor-session-record-status[data-order-status="ack"] { color: var(--ex-amber); border-color: color-mix(in srgb, var(--ex-amber) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-amber) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-record-status[data-order-status="rejected"] { color: var(--ex-red); border-color: color-mix(in srgb, var(--ex-red) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-red) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-record-status[data-fill-source="external"] { color: var(--ex-amber); border-color: color-mix(in srgb, var(--ex-amber) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-amber) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-record-status[data-fill-source="reconciled"] { color: var(--ex-blue); border-color: color-mix(in srgb, var(--ex-blue) 25%, var(--ex-line)); background: color-mix(in srgb, var(--ex-blue) 8%, var(--ex-panel)); }
.dsh-invest-executor-session-record-empty { display: grid; gap: 3px; padding: 22px 12px; text-align: center; }
.dsh-invest-executor-session-record-empty b { color: var(--ex-muted); font-size: 11px; font-weight: 550; }
.dsh-invest-executor-session-record-empty span { color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-record-empty-action {
  justify-self: center;
  margin-top: 6px;
  height: 24px;
  padding: 0 10px;
  border: 1px solid var(--ex-line);
  border-radius: 7px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 10px;
}
.dsh-invest-executor-session-record-empty-action:hover { border-color: var(--ex-line-2); color: var(--ex-text); }
.dsh-invest-executor-session-record-more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 10px 0 2px;
  color: var(--ex-dim);
  font-size: 9.5px;
  text-align: center;
}
.dsh-invest-executor-session-record-more-button {
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--ex-line);
  border-radius: 7px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 10px;
  white-space: nowrap;
}
.dsh-invest-executor-session-record-more-button:hover { border-color: var(--ex-line-2); color: var(--ex-text); }
.dsh-invest-executor-session-record-end {
  padding: 12px 0 2px;
  color: var(--ex-dim);
  font-family: var(--ex-mono);
  font-size: 9px;
  text-align: center;
}
.dsh-invest-executor-session-trajectory { display: flex; flex-direction: column; gap: 8px; }
.dsh-invest-executor-session-trajectory-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.dsh-invest-executor-session-trajectory-head h2 { margin: 0; font-size: 14px; font-weight: 600; }
.dsh-invest-executor-session-trajectory-head span { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9.5px; }
.dsh-invest-executor-session-trajectory-list { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--ex-line); }
.dsh-invest-executor-session-trajectory-row { display: flex; align-items: baseline; gap: 9px; padding: 6px 2px; border-bottom: 1px solid var(--ex-line); font-size: 10px; min-width: 0; }
.dsh-invest-executor-session-trajectory-seq { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; min-width: 28px; }
.dsh-invest-executor-session-trajectory-time { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; white-space: nowrap; }
.dsh-invest-executor-session-trajectory-type { color: var(--ex-text); font-size: 10.5px; font-weight: 560; white-space: nowrap; }
.dsh-invest-executor-session-trajectory-detail { color: var(--ex-dim); font-size: 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-dock {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  margin: 8px 12px 12px;
  border: 1px solid var(--ex-line);
  border-radius: 14px;
  background: var(--ex-panel-2);
  overflow: hidden;
}
.dsh-invest-executor-session-dock-body {
  max-height: min(58vh, 520px);
  overflow: auto;
  opacity: 1;
  border-bottom: 1px solid var(--ex-line);
  background: var(--ex-panel);
  transition: max-height .24s cubic-bezier(.2,.7,.2,1), opacity .16s ease, border-color .16s ease;
  scrollbar-width: thin;
  scrollbar-color: var(--ex-line-2) transparent;
}
.dsh-invest-executor-session-dock-body::-webkit-scrollbar { width: 9px; }
.dsh-invest-executor-session-dock-body::-webkit-scrollbar-thumb { background: var(--ex-line-2); border: 3px solid var(--ex-panel); border-radius: 999px; }
.dsh-invest-executor-session-dock[data-collapsed="true"] .dsh-invest-executor-session-dock-body {
  max-height: 0;
  opacity: 0;
  border-bottom-width: 0;
  border-bottom-color: transparent;
}
.dsh-invest-executor-session-dock-inner { padding: 9px 10px 10px; }
.dsh-invest-executor-session-dock-bar {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 42px;
  padding: 4px 7px;
  background: var(--ex-panel-2);
  flex-wrap: nowrap;
}
.dsh-invest-executor-session-dock-fold {
  width: 26px;
  height: 26px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ex-line);
  border-radius: 7px;
  background: var(--ex-panel);
  color: var(--ex-muted);
}
.dsh-invest-executor-session-dock-fold:hover { border-color: var(--ex-line-2); color: var(--ex-text); }
.dsh-invest-executor-session-dock-chevron { width: 14px; height: 14px; transition: transform .2s ease; }
.dsh-invest-executor-session-dock[data-collapsed="true"] .dsh-invest-executor-session-dock-chevron { transform: rotate(180deg); }
.dsh-invest-executor-session-dock-tabs {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.dsh-invest-executor-session-dock-tabs::-webkit-scrollbar { display: none; }
.dsh-invest-executor-session-dock-tabs button {
  position: relative;
  height: 32px;
  flex: 0 0 auto;
  padding: 0 1px;
  border: 0;
  background: transparent;
  color: var(--ex-dim);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition: color .15s ease;
}
.dsh-invest-executor-session-dock-tabs button:hover { color: var(--ex-text); }
.dsh-invest-executor-session-dock-tabs button[aria-selected="true"] { color: var(--ex-text); }
.dsh-invest-executor-session-dock-tabs button::after {
  content: "";
  position: absolute;
  left: 1px;
  right: 1px;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--ex-green);
  transform: scaleX(0);
  transition: transform .16s ease;
}
.dsh-invest-executor-session-dock-tabs button[aria-selected="true"]::after { transform: scaleX(1); }
.dsh-invest-executor-session-dock-dot {
  position: absolute;
  top: 4px;
  right: 0;
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--ex-amber);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ex-amber) 16%, transparent);
}
.dsh-invest-executor-session-dock-executor { margin-left: auto; flex: 0 0 auto; min-width: 0; }
.dsh-invest-executor-session-executor-picker { display: inline-flex; min-width: 0; }
.dsh-invest-executor-session-executor-trigger {
  height: 28px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 0 4px 0 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ex-muted);
  font-size: 13px;
  line-height: 20px;
  font-weight: 400;
}
.dsh-invest-executor-session-executor-trigger:hover { background: var(--ex-panel-3); }
.dsh-invest-executor-session-executor-trigger[aria-expanded="true"] { background: var(--ex-panel-3); }
.dsh-invest-executor-session-executor-name { color: var(--ex-text); font-size: 13px; font-weight: 500; white-space: nowrap; }
.dsh-invest-executor-session-executor-kind { color: var(--ex-dim); font-size: 13px; font-weight: 400; white-space: nowrap; }
.dsh-invest-executor-session-executor-count { color: var(--ex-muted); font-size: 12.5px; white-space: nowrap; }
.dsh-invest-executor-session-executor-chevron { width: 10px; height: 10px; flex: 0 0 auto; color: var(--ex-dim); transition: transform .15s ease; }
.dsh-invest-executor-session-executor-trigger[aria-expanded="true"] .dsh-invest-executor-session-executor-chevron { transform: rotate(180deg); }
.dsh-invest-executor-session-venue {
  width: 20px;
  height: 20px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 12%, var(--ex-panel-3));
  color: var(--ex-amber);
  font-family: var(--ex-mono);
  font-size: 9px;
  font-weight: 750;
}
.dsh-invest-executor-session-account-menu,
.dsh-invest-executor-session-executor-menu,
.dsh-invest-executor-session-mode-menu,
.dsh-invest-executor-session-filter-menu {
  --ex-bg: var(--dsw-alias-bg-base, #0f1319);
  --ex-panel: var(--dsw-alias-bg-layer-1, #141922);
  --ex-panel-2: var(--dsw-alias-bg-layer-2, #191f29);
  --ex-panel-3: var(--dsw-alias-bg-layer-3, #1f2632);
  --ex-line: var(--dsw-alias-border-l2, #242c37);
  --ex-line-2: var(--dsw-alias-border-l3, #303947);
  --ex-text: var(--dsw-alias-label-primary, #e9eef7);
  --ex-muted: var(--dsw-alias-label-secondary, #9aa7b8);
  --ex-dim: var(--dsw-alias-label-tertiary, #687587);
  --ex-green: var(--dsw-alias-state-success-primary, #0ecb81);
  --ex-amber: var(--dsw-alias-state-warn-primary, #f0b90b);
  --ex-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  width: 248px;
  max-width: calc(100vw - 28px);
  padding: 5px;
  border: 1px solid var(--ex-line-2);
  border-radius: 10px;
  background: var(--ex-panel);
  color: var(--ex-text);
  box-shadow: var(--ex-shadow-pop);
  animation: dsh-invest-executor-session-menu-in .14s cubic-bezier(.2,.7,.2,1);
}
.dsh-invest-executor-session-mode-menu { width: 208px; }
.dsh-invest-executor-session-filter-menu { width: 168px; }
.dsh-invest-executor-session-menu-body { display: flex; flex-direction: column; gap: 0; min-width: 0; }
.dsh-invest-executor-session-menu-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 5px 6px 4px; }
.dsh-invest-executor-session-menu-title span { color: var(--ex-dim); font-size: 9.5px; letter-spacing: .04em; }
.dsh-invest-executor-session-menu-title small { color: var(--ex-dim); font-size: 8.5px; }
.dsh-invest-executor-session-menu-sep { height: 1px; margin: 3px 5px; background: var(--ex-line); }
.dsh-invest-executor-session-account-row,
.dsh-invest-executor-session-executor-row,
.dsh-invest-executor-session-executor-all {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 5px;
  border-radius: 7px;
  color: var(--ex-muted);
  font-size: 11px;
  cursor: pointer;
  min-width: 0;
}
.dsh-invest-executor-session-account-row:hover,
.dsh-invest-executor-session-executor-row:hover,
.dsh-invest-executor-session-executor-all:hover { background: var(--ex-panel-2); color: var(--ex-text); }
.dsh-invest-executor-session-account-row input,
.dsh-invest-executor-session-executor-row input,
.dsh-invest-executor-session-executor-all input { width: 14px; height: 14px; margin: 0; flex: 0 0 auto; accent-color: var(--ex-green); }
.dsh-invest-executor-session-executor-all { background: var(--ex-panel-2); margin-bottom: 2px; }
.dsh-invest-executor-session-account-main,
.dsh-invest-executor-session-executor-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 1px; }
.dsh-invest-executor-session-account-name,
.dsh-invest-executor-session-executor-row-name { display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap; color: var(--ex-text); font-size: 11px; font-weight: 550; }
.dsh-invest-executor-session-account-mode,
.dsh-invest-executor-session-executor-row-kind { color: var(--ex-dim); font-size: 9px; font-weight: 400; }
.dsh-invest-executor-session-account-sub,
.dsh-invest-executor-session-executor-sub { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-account-balance { margin-left: auto; color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; white-space: nowrap; }
.dsh-invest-executor-session-executor-row-count { margin-left: auto; color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; white-space: nowrap; }
.dsh-invest-executor-session-executor-row-balance { margin-left: auto; color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; white-space: nowrap; }
.dsh-invest-executor-session-account-all {
  width: 100%;
  margin-top: 4px;
  padding: 6px;
  border: 1px solid var(--ex-line);
  border-radius: 6px;
  background: var(--ex-panel-2);
  color: var(--ex-muted);
  font-size: 10.5px;
}
.dsh-invest-executor-session-account-all:hover { color: var(--ex-text); border-color: var(--ex-line-2); }
.dsh-invest-executor-session-mode-option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ex-muted);
  text-align: left;
}
.dsh-invest-executor-session-mode-option:hover { background: var(--ex-panel-2); }
.dsh-invest-executor-session-mode-copy { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsh-invest-executor-session-mode-copy b { color: var(--ex-muted); font-size: 11px; font-weight: 600; }
.dsh-invest-executor-session-mode-copy small { color: var(--ex-dim); font-size: 9px; }
.dsh-invest-executor-session-mode-check { margin-left: auto; color: var(--ex-green); font-size: 11px; opacity: 0; }
.dsh-invest-executor-session-mode-option[aria-checked="true"] .dsh-invest-executor-session-mode-check { opacity: 1; }
.dsh-invest-executor-session-mode-option[aria-checked="true"] .dsh-invest-executor-session-mode-copy b { color: var(--ex-text); }
.dsh-invest-executor-session-filter-option {
  width: 100%;
  height: 27px;
  padding: 0 7px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--ex-muted);
  font-size: 10.5px;
  text-align: left;
}
.dsh-invest-executor-session-filter-option:hover { background: var(--ex-panel-2); color: var(--ex-text); }
.dsh-invest-executor-session-filter-option[data-selected="true"] { background: color-mix(in srgb, var(--ex-green) 9%, var(--ex-panel-2)); color: var(--ex-text); }
.dsh-invest-executor-session-dock-order { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dsh-invest-executor-session-dock-order-head { display: flex; align-items: center; gap: 7px; }
.dsh-invest-executor-session-dock-order-head b { color: var(--ex-text); font-size: 11.5px; font-weight: 600; }
.dsh-invest-executor-session-warning-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 auto;
  border-radius: 999px;
  background: var(--ex-amber);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ex-amber) 16%, transparent);
}
.dsh-invest-executor-session-pill-warn {
  margin-left: auto;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--ex-amber) 28%, var(--ex-line));
  border-radius: 999px;
  background: color-mix(in srgb, var(--ex-amber) 8%, var(--ex-panel));
  color: var(--ex-amber);
  font-size: 9px;
  font-weight: 600;
}
.dsh-invest-executor-session-order-prompt {
  display: grid;
  gap: 3px;
  padding: 22px 16px;
  border: 1px dashed var(--ex-line-2);
  border-radius: 9px;
  text-align: center;
}
.dsh-invest-executor-session-order-prompt b { color: var(--ex-muted); font-size: 11.5px; font-weight: 550; }
.dsh-invest-executor-session-order-prompt span { color: var(--ex-dim); font-size: 10.5px; line-height: 1.6; }
.dsh-invest-executor-session-dock-empty { display: grid; gap: 3px; padding: 18px 12px; text-align: center; }
.dsh-invest-executor-session-dock-empty b { color: var(--ex-muted); font-size: 11px; font-weight: 550; }
.dsh-invest-executor-session-dock-empty span { color: var(--ex-dim); font-size: 10px; }
.dsh-invest-executor-session-pos-ledger { display: flex; flex-direction: column; }
.dsh-invest-executor-session-pos-ledger-head { display: flex; align-items: baseline; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--ex-line); }
.dsh-invest-executor-session-pos-ledger-head b { color: var(--ex-text); font-size: 12px; font-weight: 600; }
.dsh-invest-executor-session-pos-ledger-head span { color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-pos-group { padding: 10px 0 12px; border-bottom: 1px solid var(--ex-line); }
.dsh-invest-executor-session-pos-group:last-of-type { padding-bottom: 0; border-bottom: 0; }
.dsh-invest-executor-session-pos-account { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; }
.dsh-invest-executor-session-pos-account-main { min-width: 0; flex: 1 1 160px; display: flex; flex-direction: column; gap: 2px; }
.dsh-invest-executor-session-pos-account-name { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; min-width: 0; }
.dsh-invest-executor-session-pos-account-name b { color: var(--ex-text); font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-pos-account-id {
  flex: 0 1 auto;
  max-width: min(190px, 48%);
  min-width: 0;
  overflow: hidden;
  padding: 0 5px;
  border: 1px solid var(--ex-line);
  border-radius: 4px;
  background: var(--ex-panel);
  color: var(--ex-dim);
  font-family: var(--ex-mono);
  font-size: 8px;
  line-height: 15px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-session-pos-account-sub { color: var(--ex-dim); font-size: 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-pos-account-balances { margin-left: auto; display: flex; align-items: flex-start; gap: 16px; }
.dsh-invest-executor-session-pos-account-balance { display: grid; gap: 1px; text-align: right; }
.dsh-invest-executor-session-pos-account-balance small { color: var(--ex-dim); font-size: 8.5px; white-space: nowrap; }
.dsh-invest-executor-session-pos-account-balance b { color: var(--ex-muted); font-family: var(--ex-mono); font-size: 11.5px; font-weight: 560; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsh-invest-executor-session-pos-ribbon { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 9px; }
.dsh-invest-executor-session-pos-metric { min-width: 0; }
.dsh-invest-executor-session-pos-metric > span { display: block; color: var(--ex-dim); font-size: 9px; }
.dsh-invest-executor-session-pos-metric > b { display: block; margin-top: 2px; color: var(--ex-text); font-family: var(--ex-mono); font-size: 14px; font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-invest-executor-session-pos-ratio { height: 3px; margin-top: 5px; border-radius: 999px; background: var(--ex-line); overflow: hidden; }
.dsh-invest-executor-session-pos-ratio i { display: block; height: 100%; border-radius: 999px; background: var(--ex-green); }
.dsh-invest-executor-session-pos-book {
  margin-top: 9px;
  padding: 8px 10px 9px;
  border: 1px solid var(--ex-line);
  border-radius: 10px;
  background: var(--ex-panel-2);
  min-width: 0;
}
.dsh-invest-executor-session-pos-book-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.dsh-invest-executor-session-pos-symbol { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-invest-executor-session-pos-symbol .dsh-invest-executor-session-venue { width: 18px; height: 18px; border-radius: 5px; font-size: 8px; }
.dsh-invest-executor-session-pos-symbol b { color: var(--ex-text); font-family: var(--ex-mono); font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-pos-side {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--ex-green) 22%, var(--ex-line));
  border-radius: 999px;
  background: color-mix(in srgb, var(--ex-green) 7%, var(--ex-panel));
  color: var(--ex-green);
  font-size: 8.5px;
  line-height: 1.35;
}
.dsh-invest-executor-session-pos-side[data-pos-side="short"] { border-color: color-mix(in srgb, var(--ex-red) 22%, var(--ex-line)); background: color-mix(in srgb, var(--ex-red) 7%, var(--ex-panel)); color: var(--ex-red); }
.dsh-invest-executor-session-pos-side[data-pos-side="flat"] { border-color: var(--ex-line); background: var(--ex-panel); color: var(--ex-muted); }
.dsh-invest-executor-session-pos-qty { margin-left: auto; color: var(--ex-text); font-family: var(--ex-mono); font-size: 12px; font-weight: 560; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsh-invest-executor-session-pos-actions { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.dsh-invest-executor-session-pos-action {
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--ex-line);
  border-radius: 6px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 9.5px;
  white-space: nowrap;
}
.dsh-invest-executor-session-pos-action:hover { border-color: var(--ex-line-2); color: var(--ex-text); }
.dsh-invest-executor-session-pos-action[data-pos-action="close"] { color: var(--ex-amber); border-color: color-mix(in srgb, var(--ex-amber) 24%, var(--ex-line)); }
.dsh-invest-executor-session-pos-book-data { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--ex-line); }
.dsh-invest-executor-session-pos-book-data > div { min-width: 0; }
.dsh-invest-executor-session-pos-book-data span { display: block; color: var(--ex-dim); font-size: 8.5px; }
.dsh-invest-executor-session-pos-book-data b {
  display: block;
  margin-top: 2px;
  color: var(--ex-muted);
  font-family: var(--ex-mono);
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-invest-executor-session-pos-up { color: var(--ex-green) !important; }
.dsh-invest-executor-session-pos-down { color: var(--ex-red) !important; }
.dsh-invest-executor-session-pos-empty { margin: 0; padding: 9px 0 0; color: var(--ex-dim); font-size: 10.5px; }
.dsh-invest-executor-session-pos-empty-block { display: grid; gap: 3px; padding: 22px 12px; text-align: center; }
.dsh-invest-executor-session-pos-empty-block b { color: var(--ex-muted); font-size: 11.5px; font-weight: 550; }
.dsh-invest-executor-session-pos-empty-block span { color: var(--ex-dim); font-size: 10px; line-height: 1.6; }
.dsh-invest-executor-session-order-list { display: flex; flex-direction: column; }
.dsh-invest-executor-session-order-list-head { display: flex; align-items: baseline; gap: 8px; padding-bottom: 7px; border-bottom: 1px solid var(--ex-line); }
.dsh-invest-executor-session-order-list-head b { color: var(--ex-text); font-size: 12px; font-weight: 600; }
.dsh-invest-executor-session-order-list-head span { color: var(--ex-dim); font-size: 9.5px; }
.dsh-invest-executor-session-order-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 2px;
  border-bottom: 1px solid var(--ex-line);
  min-width: 0;
}
.dsh-invest-executor-session-order-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 1px; }
.dsh-invest-executor-session-order-main b { color: var(--ex-text); font-size: 11px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-order-main span { color: var(--ex-dim); font-family: var(--ex-mono); font-size: 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-executor-session-order-status {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid var(--ex-line);
  border-radius: 999px;
  background: var(--ex-panel);
  color: var(--ex-muted);
  font-size: 9px;
  font-weight: 600;
}
.dsh-invest-executor-session-order-status[data-order-status="filled"] { color: var(--ex-green); border-color: color-mix(in srgb, var(--ex-green) 25%, var(--ex-line)); }
.dsh-invest-executor-session-order-status[data-order-status="partial"],
.dsh-invest-executor-session-order-status[data-order-status="ack"] { color: var(--ex-amber); border-color: color-mix(in srgb, var(--ex-amber) 25%, var(--ex-line)); }
.dsh-invest-executor-session-order-status[data-order-status="canceled"],
.dsh-invest-executor-session-order-status[data-order-status="cancelled"] { color: var(--ex-dim); }
.dsh-invest-executor-session-order-status[data-order-status="rejected"] { color: var(--ex-red); border-color: color-mix(in srgb, var(--ex-red) 25%, var(--ex-line)); }
.dsh-invest-executor-session-page-error { margin: 0; padding: 8px 12px; border-bottom: 1px solid color-mix(in srgb, var(--ex-red) 30%, var(--ex-line)); background: color-mix(in srgb, var(--ex-red) 8%, var(--ex-bg)); color: var(--ex-red); font-size: 11px; }
.dsh-invest-executor-session-loading { margin: 0; padding: 20px 16px; color: var(--ex-dim); font-size: 11px; }
@container (max-width: 1000px) {
  .dsh-invest-executor-session-trade-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-executor-session-trade-kpi:nth-child(2) { border-right: 0; }
  .dsh-invest-executor-session-trade-kpi:nth-child(-n+2) { border-bottom: 1px solid var(--ex-line); }
  .dsh-invest-executor-session-chat-bubble { max-width: 76%; }
}
@container (max-width: 350px) {
  .dsh-invest-executor-session-tabs { gap: 16px; }
  /* 窄栏里 tab 间距收到 8–16px:命中区跟着收,别把「轨迹」的左半边抢走。 */
  .dsh-invest-executor-session-tab-chevron-btn::before { inset: -2px -2px -2px 0; }
}
@container (max-width: 300px) {
  .dsh-invest-executor-session-tabs { gap: 8px; }
}
@container (max-width: 560px) {
  .dsh-invest-executor-session-header { padding: 10px 12px 0; }
  .dsh-invest-executor-session-title-line { flex-wrap: wrap; }
  .dsh-invest-executor-session-title-main { flex: 1 1 100%; }
  .dsh-invest-executor-session-title-copy { flex: 1 1 auto; }
  .dsh-invest-executor-session-title-line h1 { max-width: 100%; font-size: 14.5px; }
  .dsh-invest-executor-session-tabs-row { gap: 8px 12px; margin-top: 10px; }
  .dsh-invest-executor-session-action-button { padding: 0 6px; }
  .dsh-invest-executor-session-body .dsh-invest-executor-session-pane { padding: 12px 12px 16px; }
  .dsh-invest-executor-session-chat-bubble { max-width: 80%; }
  .dsh-invest-executor-session-chat-row[data-align="end"] .dsh-invest-executor-session-chat-bubble { max-width: 74%; }
  .dsh-invest-executor-session-chat-aside { flex-basis: 24%; max-width: 30%; }
  .dsh-invest-executor-session-dock { margin: 8px 8px 8px; border-radius: 12px; }
  .dsh-invest-executor-session-dock-body { max-height: min(62vh, 520px); }
  .dsh-invest-executor-session-dock-bar { min-height: 40px; padding: 3px 6px; gap: 5px; }
  .dsh-invest-executor-session-dock-tabs { gap: 10px; }
  .dsh-invest-executor-session-dock-tabs button { font-size: 11.5px; }
  .dsh-invest-executor-session-executor-trigger { padding-left: 4px; font-size: 12px; }
  .dsh-invest-executor-session-executor-name,
  .dsh-invest-executor-session-executor-kind { font-size: 12px; }
  .dsh-invest-executor-session-executor-menu { width: min(230px, calc(100vw - 36px)); }
  .dsh-invest-executor-session-trade-kpis { grid-template-columns: 1fr 1fr; }
  .dsh-invest-executor-session-trade-kpi { padding: 8px 9px; }
  .dsh-invest-executor-session-trade-kpi > strong { font-size: 14px; }
  .dsh-invest-executor-session-pos-ribbon { grid-template-columns: 1fr 1fr; }
  .dsh-invest-executor-session-pos-account-balances { width: 100%; margin-left: 0; padding-left: 27px; gap: 14px; }
  .dsh-invest-executor-session-pos-account-balance { text-align: left; }
  .dsh-invest-executor-session-pos-book-data { grid-template-columns: 1fr 1fr; }
  .dsh-invest-executor-session-pos-qty { margin-left: auto; }
  .dsh-invest-executor-session-record-head { align-items: flex-start; }
  .dsh-invest-executor-session-filters { width: 100%; margin-left: 0; }
  .dsh-invest-executor-session-filter { flex: 1 1 auto; justify-content: center; }
  .dsh-invest-executor-session-record-row { flex-wrap: wrap; gap: 6px; }
  .dsh-invest-executor-session-record-status { margin-left: auto; }
  .dsh-invest-executor-session-account-slice-cell { min-width: 70px; }
  .dsh-invest-executor-session-dock-order-head { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-invest-executor-session-dock-body,
  .dsh-invest-executor-session-dock-chevron,
  .dsh-invest-executor-session-dock-tabs button,
  .dsh-invest-executor-session-dock-tabs button::after,
  .dsh-invest-executor-session-tab-button,
  .dsh-invest-executor-session-tab-chevron,
  .dsh-invest-executor-session-executor-chevron,
  .dsh-invest-executor-session-account-menu,
  .dsh-invest-executor-session-executor-menu,
  .dsh-invest-executor-session-mode-menu,
  .dsh-invest-executor-session-filter-menu,
  .dsh-invest-executor-session-load-dot {
    transition: none !important;
    animation: none !important;
  }
}
`;

const SESSION_MOTION_CSS = `
@keyframes dsh-invest-executor-session-menu-in {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes dsh-invest-executor-session-spin {
  to { transform: rotate(360deg); }
}
`;

const injected = new WeakSet<Document>();

export function ensureSessionUiStyles(doc: Document = document): () => void {
  if (injected.has(doc)) return () => undefined;
  injected.add(doc);
  const style = doc.createElement('style');
  style.setAttribute('data-dsh-invest-executor', 'session-ui');
  style.textContent = SESSION_UI_CSS;
  doc.head.appendChild(style);
  const motion = doc.createElement('style');
  motion.setAttribute('data-dsh-invest-executor', 'session-ui-motion');
  motion.textContent = SESSION_MOTION_CSS;
  doc.head.appendChild(motion);
  return () => {
    style.remove();
    motion.remove();
    injected.delete(doc);
  };
}
