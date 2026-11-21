export const ACTION_UI_CSS = `
.dsh-invest-executor-action-thread {
  display: grid;
  gap: 10px;
}
.dsh-invest-executor-action-card,
.dsh-invest-executor-action-approval-thread,
.dsh-invest-executor-action-approval-panel,
.dsh-invest-executor-action-reconcile-thread {
  display: grid;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--dsh-border, #3a3a3a);
  border-radius: 8px;
  background: var(--dsh-surface, #1b1b1b);
}
.dsh-invest-executor-action-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.dsh-invest-executor-action-head h3 {
  margin: 0;
  font-size: 14px;
}
.dsh-invest-executor-action-thread [data-action-actor],
.dsh-invest-executor-action-thread [data-action-status],
.dsh-invest-executor-action-thread [data-approval-status],
.dsh-invest-executor-action-thread [data-reconcile-status] {
  color: var(--dsh-text-secondary, #9a9a9a);
  font-size: 12px;
}
.dsh-invest-executor-action-thread [data-action-rationale],
.dsh-invest-executor-action-thread [data-approval-reason] {
  color: var(--dsh-warning, #d8a34c);
}
.dsh-invest-executor-action-thread [data-reconcile-diff] {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-action-thread [data-reconcile-diff] th,
.dsh-invest-executor-action-thread [data-reconcile-diff] td {
  text-align: left;
  padding: 4px 6px;
  border-bottom: 1px solid var(--dsh-border, #3a3a3a);
}
.dsh-invest-executor-action-thread [data-approval-action],
.dsh-invest-executor-action-thread [data-approval-policy],
.dsh-invest-executor-action-thread [data-approval-timeout-now] {
  padding: 6px 10px;
  border: 1px solid var(--dsh-border, #3a3a3a);
  border-radius: 6px;
  background: transparent;
  color: inherit;
}
.dsh-invest-executor-action-thread [data-approval-action="allow"] {
  border-color: var(--dsh-accent, #4f8cff);
  color: var(--dsh-accent, #4f8cff);
}
.dsh-invest-executor-action-thread [data-approval-policy][aria-pressed="true"] {
  border-color: var(--dsh-accent, #4f8cff);
}
`;

const injected = new WeakSet<Document>();

export function ensureActionUiStyles(doc: Document = document): () => void {
  if (injected.has(doc)) return () => undefined;
  injected.add(doc);
  const style = doc.createElement('style');
  style.setAttribute('data-dsh-invest-executor', 'action-ui');
  style.textContent = ACTION_UI_CSS;
  doc.head.appendChild(style);
  return () => { style.remove(); injected.delete(doc); };
}
