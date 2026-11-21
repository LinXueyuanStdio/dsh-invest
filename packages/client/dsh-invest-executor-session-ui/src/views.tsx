import { ApprovalRequest } from 'dsh-invest-executor-action-ui';
import type { ActionCall, ApprovalView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { createTicketDraft, createTicketModel, Ticket } from 'dsh-invest-executor-ticket';
import { useState, type ReactElement, type ReactNode } from 'react';
import type { SessionUiState } from './state.ts';

export type DockOrderKind = 'approval' | 'ticket' | 'prompt' | 'hidden';
export type DockPromptReason = 'multi-executor' | 'no-executor' | 'no-ticket';

export interface DockViews {
  readonly orderKind: DockOrderKind;
  readonly orderPrompt?: DockPromptReason;
  readonly order: ReactNode;
  readonly positions: ReactNode;
  readonly orders: ReactNode;
}

export function pendingApprovalOf(view: ExecutorSessionView, ui: SessionUiState): readonly ApprovalView[] {
  return view.approvals.filter((approval) => approval.outcome === undefined && !ui.decidedApprovalIds.includes(approval.actionId));
}

function TicketPane(props: { view: ExecutorSessionView; onSubmitTicket(call: ActionCall): void }): ReactElement | null {
  const action = props.view.actions.find((entry) => entry.name === 'order.place' && entry.available
    && entry.target.kind === 'executor' && entry.target.executorId === props.view.executors[0]?.executorId);
  return action === undefined ? null : <TicketPaneInner action={action} onSubmitTicket={props.onSubmitTicket} />;
}

function TicketPaneInner({ action, onSubmitTicket }: {
  action: ExecutorSessionView['actions'][number];
  onSubmitTicket(call: ActionCall): void;
}): ReactElement | null {
  const [draft, setDraft] = useState(() => createTicketDraft(createTicketModel(action)));
  try {
    const model = createTicketModel(action, undefined, { allowEmptyInstruments: true });
    return <Ticket model={model} draft={draft} book={[]} onChange={setDraft} onSubmit={onSubmitTicket} />;
  } catch {
    return null;
  }
}

function positionRows(view: ExecutorSessionView, ui: SessionUiState): ReactNode {
  const selected = ui.selectedExecutorIds;
  if (selected.length === 0 || view.positions.length === 0) return <p data-pos-empty>暂无持仓</p>;
  const money = (value: number): string => value === 0 ? '0' : value.toFixed(2);
  return (
    <div className="dsh-invest-executor-session-pos-ledger">
      {selected.map((executorId) => {
        const executor = view.executors.find((entry) => entry.executorId === executorId);
        const account = view.accounts.find((entry) => entry.accountId === executor?.accountId);
        const rows = view.positions.filter((position) => position.executorId === executorId);
        const notional = rows.reduce((sum, row) => sum + Number(row.notional ?? 0), 0);
        const pnl = rows.reduce((sum, row) => sum + Number(row.unrealizedPnl ?? 0), 0);
        const equity = Number(account?.equity ?? 0);
        const ratio = equity > 0 ? Math.min(100, (notional / equity) * 100) : 0;
        return (
          <section key={executorId} data-pos-group data-executor={executorId}>
            <header className="dsh-invest-executor-session-pos-account">
              <b>{executor?.pluginId ?? executorId}</b>
              <span>{executor?.kind ?? '—'} · {executor?.mode ?? '—'} · {account?.currency ?? '—'}</span>
              <span className="dsh-invest-executor-session-pos-balance">权益 {account?.equity ?? '尚未读到'}</span>
            </header>
            <div className="dsh-invest-executor-session-pos-ribbon">
              <div><span>总市值</span><b>{money(notional)}</b></div>
              <div><span>未实现盈亏</span><b className={pnl < 0 ? 'down' : 'up'}>{pnl >= 0 ? '+' : ''}{money(pnl)}</b></div>
              <div><span>敞口</span><b>{money(notional)}</b></div>
              <div><span>持仓占比</span><b>{ratio.toFixed(1)}%</b></div>
            </div>
            {rows.length === 0 ? <p>这个执行器在这里没有记录。</p> : rows.map((position) => (
              <div key={`${position.executorId}-${position.instrument}`} className="dsh-invest-executor-session-pos-row" data-pos-row>
                <b>{position.instrument}</b>
                <span>{position.qty} @ {position.avg}</span>
                <span>标记 {position.mark ?? '—'}</span>
                <span className={Number(position.unrealizedPnl ?? 0) < 0 ? 'down' : 'up'}>{position.unrealizedPnl ?? '—'}</span>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function orderRows(view: ExecutorSessionView, ui: SessionUiState): ReactNode {
  const accounts = ui.selectedAccountIds;
  const rows = view.orders.filter((order) => ui.selectedExecutorIds.includes(order.executorId)
    && (accounts.length === 0 || accounts.includes(order.accountId)));
  if (rows.length === 0) return <p data-orders-empty>暂无委托</p>;
  return (
    <ul className="dsh-invest-executor-session-orders">
      {rows.map((order) => (
        <li key={order.clientOrderId} data-dock-order-row>
          <span>{order.clientOrderId}</span>
          <span>{order.instrument ?? '—'}</span>
          <span>{order.status}</span>
          <span>{order.qty} @ {order.price}</span>
        </li>
      ))}
    </ul>
  );
}

export function buildDockViews(input: {
  view: ExecutorSessionView;
  ui: SessionUiState;
  onDecide(actionId: string, outcome: 'approved' | 'rejected'): void;
  onSubmitTicket(call: ActionCall): void;
  busy?: boolean;
}): DockViews {
  const { view, ui } = input;
  const pending = pendingApprovalOf(view, ui);
  let order: ReactNode = null;
  let orderKind: DockOrderKind = 'hidden';
  let orderPrompt: DockPromptReason | undefined;
  if (pending.length > 0) {
    orderKind = 'approval';
    order = (
      <div data-dock-order>
        {pending.map((approval) => (
          <ApprovalRequest key={approval.actionId} view={approval} busy={input.busy}
            onDecide={(outcome) => input.onDecide(approval.actionId, outcome)} />
        ))}
      </div>
    );
  } else if (ui.collapsed) {
    orderKind = 'hidden';
  } else if (ui.selectedExecutorIds.length === 0) {
    orderKind = 'prompt'; orderPrompt = 'no-executor';
    order = <p data-dock-prompt>下单一次只针对一个执行器</p>;
  } else if (ui.selectedExecutorIds.length > 1) {
    orderKind = 'prompt'; orderPrompt = 'multi-executor';
    order = <p data-dock-prompt>下单一次只针对一个执行器</p>;
  } else {
    const executorId = ui.selectedExecutorIds[0]!;
    const action = view.actions.find((entry) => entry.name === 'order.place' && entry.available
      && entry.target.kind === 'executor' && entry.target.executorId === executorId);
    if (action === undefined) {
      orderKind = 'prompt'; orderPrompt = 'no-ticket';
      order = <p data-dock-prompt>这个执行器没有可用的下单动作。</p>;
    } else {
      const known = new Set<string>();
      for (const order of view.orders) if (order.executorId === executorId && order.instrument !== undefined) known.add(order.instrument);
      for (const position of view.positions) if (position.executorId === executorId) known.add(position.instrument);
      const capabilityInstruments = action.capabilities?.instruments ?? [];
      const instruments = capabilityInstruments.length > 0
        ? capabilityInstruments
        : [...known].map((symbol) => ({ symbol }));
      const enriched = { ...action, capabilities: { ...action.capabilities, instruments } };
      try {
        createTicketModel(enriched, undefined, { allowEmptyInstruments: true });
        orderKind = 'ticket';
        order = <TicketFor view={view} executorId={executorId} action={enriched} onSubmitTicket={input.onSubmitTicket} />;
      } catch {
        orderKind = 'prompt'; orderPrompt = 'no-ticket';
        order = <p data-dock-prompt>这个执行器没有可用的下单动作。</p>;
      }
    }
  }
  return {
    orderKind,
    ...(orderPrompt === undefined ? {} : { orderPrompt }),
    order,
    positions: positionRows(view, ui),
    orders: orderRows(view, ui),
  };
}

function TicketFor({ action, onSubmitTicket }: {
  view: ExecutorSessionView;
  executorId: string;
  action: ExecutorSessionView['actions'][number];
  onSubmitTicket(call: ActionCall): void;
}): ReactElement | null {
  const [draft, setDraft] = useState(() => {
    try { return createTicketDraft(createTicketModel(action, undefined, { allowEmptyInstruments: true })); } catch { return null; }
  });
  if (draft === null) return null;
  try {
    const model = createTicketModel(action, undefined, { allowEmptyInstruments: true });
    return <Ticket model={model} draft={draft} book={[]} onChange={setDraft} onSubmit={onSubmitTicket} />;
  } catch {
    return null;
  }
}
