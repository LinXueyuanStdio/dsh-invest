export const SESSION_UI_CSS = `
.dsh-invest-executor-session {
  container-type: inline-size;
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  color: var(--dsh-text-primary, #e6e6e6);
}
.dsh-invest-executor-session-header {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
}
.dsh-invest-executor-session-header h1 {
  margin: 0;
  font-size: 15px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.dsh-invest-executor-session-accounts [data-account-dot] {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 2px;
  border-radius: 50%;
  background: var(--dsh-text-secondary, #9a9a9a);
}
.dsh-invest-executor-session-accounts [data-account-dot][data-selected="true"] {
  background: var(--dsh-accent, #4f8cff);
}
.dsh-invest-executor-session-status {
  margin-left: auto;
  color: var(--dsh-text-secondary, #9a9a9a);
  font-size: 12px;
  white-space: nowrap;
}
.dsh-invest-executor-session-tabs {
  display: flex;
  gap: 4px;
  padding: 0 10px;
  min-width: 0;
  overflow-x: auto;
}
.dsh-invest-executor-session-tabs button {
  min-height: 32px;
  padding: 4px 8px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: inherit;
  white-space: nowrap;
}
.dsh-invest-executor-session-tabs button[aria-selected="true"] {
  border-bottom-color: var(--dsh-accent, #4f8cff);
}
.dsh-invest-executor-session-chat-tab {
  display: inline-flex;
  align-items: center;
}
.dsh-invest-executor-session-body {
  min-height: 0;
  overflow: auto;
  padding: 10px;
}
.dsh-invest-executor-session-chat-rows,
.dsh-invest-executor-session-trajectory,
.dsh-invest-executor-session-records {
  display: grid;
  gap: 8px;
}
.dsh-invest-executor-session-chat-rows [data-chat-row] {
  display: grid;
  gap: 2px;
  max-width: 80%;
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--dsh-surface, #1b1b1b);
}
.dsh-invest-executor-session-chat-rows [data-chat-row][data-align="end"] {
  justify-self: end;
}
.dsh-invest-executor-session-chat-rows [data-chat-row][data-align="start"] {
  justify-self: start;
}
.dsh-invest-executor-session [data-dock-body] {
  max-height: min(58vh, 520px);
  transition: max-height 240ms;
  overflow: hidden;
}
.dsh-invest-executor-session [data-collapsed="true"] [data-dock-body] {
  max-height: 0;
  opacity: 0;
}
.dsh-invest-executor-session [data-dock-bar] {
  min-height: 42px;
  flex-wrap: nowrap;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-top: 1px solid var(--dsh-border, #3a3a3a);
}
.dsh-invest-executor-session [data-dock-bar] button {
  min-height: 40px;
  padding: 4px 8px;
}
.dsh-invest-executor-session [data-dock-bar] [data-dock-alert] {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-left: 4px;
  border-radius: 50%;
  background: var(--dsh-danger, #f06a6a);
}
.dsh-invest-executor-session [data-ticket-book] {
  display: grid;
  gap: 4px;
}
.dsh-invest-executor-session [data-ticket-book] [data-ob-row] {
  display: grid;
  grid-template-columns: 1fr 1fr;
}
@container (max-width: 1000px) {
  .dsh-invest-executor-session {
    grid-template-rows: auto auto minmax(0, 1fr) auto;
  }
  .dsh-invest-executor-session-body {
    min-width: 0;
  }
}
@container (max-width: 560px) {
  .dsh-invest-executor-session-header {
    flex-wrap: wrap;
  }
  .dsh-invest-executor-session-tabs {
    overflow-x: auto;
  }
  .dsh-invest-executor-session .dsh-invest-ticket-form {
    grid-template-columns: 1fr;
  }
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
  return () => { style.remove(); injected.delete(doc); };
}
