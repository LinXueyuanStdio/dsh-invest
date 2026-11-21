export const TICKET_CSS = `
.dsh-invest-ticket {
  container-type: inline-size;
  display: grid;
  gap: 12px;
  color: var(--dsh-text-primary, #e6e6e6);
}
.dsh-invest-ticket-form {
  display: grid;
  gap: 8px;
}
.dsh-invest-ticket-field {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}
.dsh-invest-ticket-field > span:first-child {
  color: var(--dsh-text-secondary, #9a9a9a);
  font-size: 12px;
}
.dsh-invest-ticket-field input,
.dsh-invest-ticket-field select {
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--dsh-border, #3a3a3a);
  border-radius: 6px;
  background: var(--dsh-surface, #1b1b1b);
  color: inherit;
}
.dsh-invest-ticket-side {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.dsh-invest-ticket-side button {
  padding: 6px 8px;
  border: 1px solid var(--dsh-border, #3a3a3a);
  border-radius: 6px;
  background: transparent;
  color: inherit;
}
.dsh-invest-ticket-side button[aria-pressed="true"] {
  border-color: var(--dsh-accent, #4f8cff);
  color: var(--dsh-accent, #4f8cff);
}
.dsh-invest-ticket-toggle {
  grid-template-columns: 72px minmax(0, 1fr);
}
.dsh-invest-ticket-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--dsh-text-secondary, #9a9a9a);
  font-size: 12px;
}
.dsh-invest-ticket-submit {
  padding: 8px 10px;
  border: 0;
  border-radius: 6px;
  background: var(--dsh-accent, #4f8cff);
  color: #fff;
  font-weight: 600;
}
.dsh-invest-ticket-submit:disabled {
  opacity: 0.55;
}
.dsh-invest-ticket-book {
  display: grid;
  gap: 4px;
  min-height: 80px;
  border-top: 1px solid var(--dsh-border, #3a3a3a);
  padding-top: 8px;
}
.dsh-invest-ticket-ob-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-ticket [data-ob-asks] .dsh-invest-ticket-ob-row {
  color: var(--dsh-danger, #f06a6a);
}
.dsh-invest-ticket [data-ob-bids] .dsh-invest-ticket-ob-row {
  color: var(--dsh-success, #56c596);
}
.dsh-invest-ticket [data-ob-mid] {
  color: var(--dsh-text-secondary, #9a9a9a);
  font-size: 12px;
}
.dsh-invest-ticket [data-ob-empty] {
  color: var(--dsh-text-secondary, #9a9a9a);
}
@container (max-width: 420px) {
  .dsh-invest-ticket-form {
    grid-template-columns: 1fr;
  }
  .dsh-invest-ticket-field {
    grid-template-columns: 64px minmax(0, 1fr) auto;
  }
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
