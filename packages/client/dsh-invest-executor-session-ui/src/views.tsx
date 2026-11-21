import { ApprovalRequest } from 'dsh-invest-executor-action-ui';
import type { ActionCall, ApprovalView, ExecutorSessionView, PositionView } from 'dsh-invest-executor-api';
import { createTicketDraft, createTicketModel, resolveTicketVariant, Ticket, type TicketModel } from 'dsh-invest-executor-ticket';
import { useState, type ReactElement, type ReactNode } from 'react';
import { executorLabel, executorName, kindLabel, modeLabel, orderStatusLabel } from './labels.ts';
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

function numberOrUndefined(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function money(value: number | undefined): string {
  if (value === undefined) return '—';
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pnlClass(value: number | undefined): string {
  if (value === undefined || value === 0) return 'dsh-invest-executor-session-pos-value';
  return value < 0
    ? 'dsh-invest-executor-session-pos-value dsh-invest-executor-session-pos-down'
    : 'dsh-invest-executor-session-pos-value dsh-invest-executor-session-pos-up';
}

function venueGlyph(pluginId: string): string {
  return executorName(pluginId).slice(0, 1).toUpperCase();
}

function positionRow(position: PositionView): ReactElement {
  const pnl = numberOrUndefined(position.unrealizedPnl);
  const notional = numberOrUndefined(position.notional);
  const side = Number(position.qty) < 0 ? '空头' : '多头';
  return (
    <div key={`${position.executorId}-${position.instrument}`} className="dsh-invest-executor-session-pos-row" data-pos-row>
      <span className="dsh-invest-executor-session-pos-symbol">
        <b>{position.instrument}</b>
        <span className="dsh-invest-executor-session-pos-side" data-pos-side={side === '空头' ? 'short' : 'long'}>{side}</span>
      </span>
      <span className="dsh-invest-executor-session-pos-qty">{position.qty}</span>
      <span className="dsh-invest-executor-session-pos-cell"><small>均价</small>{position.avg}</span>
      <span className="dsh-invest-executor-session-pos-cell"><small>标记</small>{position.mark ?? '—'}</span>
      <span className="dsh-invest-executor-session-pos-cell"><small>市值</small>{money(notional)}</span>
      <span className={pnlClass(pnl)}>
        <small>盈亏</small>{pnl === undefined ? '—' : `${pnl > 0 ? '+' : ''}${money(pnl)}`}
      </span>
    </div>
  );
}

function positionRows(view: ExecutorSessionView, ui: SessionUiState): ReactNode {
  const selected = ui.selectedExecutorIds;
  if (selected.length === 0) {
    return (
      <div className="dsh-invest-executor-session-pos-empty-block" data-pos-empty>
        <b>还没有选择执行器</b>
        <span>在右下角选择执行器后，这里会按账户列出持仓。</span>
      </div>
    );
  }
  if (view.positions.length === 0) {
    return (
      <div className="dsh-invest-executor-session-pos-empty-block" data-pos-empty>
        <b>还没有持仓快照</b>
        <span>执行器回报持仓后，这里会按账户显示市值、盈亏、敞口和持仓占比。</span>
      </div>
    );
  }
  return (
    <div className="dsh-invest-executor-session-pos-ledger">
      <div className="dsh-invest-executor-session-pos-ledger-head">
        <b>持仓账本</b>
        <span>账户原币种，不做汇率折算</span>
      </div>
      {selected.map((executorId) => {
        const executor = view.executors.find((entry) => entry.executorId === executorId);
        const account = view.accounts.find((entry) => entry.accountId === executor?.accountId);
        const rows = view.positions.filter((position) => position.executorId === executorId);
        const notionals = rows.map((row) => numberOrUndefined(row.notional));
        const notional = notionals.some((value) => value !== undefined)
          ? notionals.reduce<number>((sum, value) => sum + (value ?? 0), 0)
          : undefined;
        const pnls = rows.map((row) => numberOrUndefined(row.unrealizedPnl));
        const pnl = pnls.some((value) => value !== undefined)
          ? pnls.reduce<number>((sum, value) => sum + (value ?? 0), 0)
          : undefined;
        const equity = numberOrUndefined(account?.equity);
        const ratio = notional !== undefined && equity !== undefined && equity > 0
          ? Math.min(100, (notional / equity) * 100)
          : undefined;
        return (
          <section key={executorId} className="dsh-invest-executor-session-pos-group" data-pos-group data-executor={executorId}>
            <header className="dsh-invest-executor-session-pos-account">
              <span className="dsh-invest-executor-session-venue" aria-hidden="true">{venueGlyph(executor?.pluginId ?? executorId)}</span>
              <span className="dsh-invest-executor-session-pos-account-main">
                <span className="dsh-invest-executor-session-pos-account-name">
                  <b>{executor === undefined ? executorId : executorName(executor.pluginId)}</b>
                  <span className="dsh-invest-executor-session-executor-kind">{executor === undefined ? '' : kindLabel(executor.kind)}</span>
                </span>
                <span className="dsh-invest-executor-session-pos-account-sub">
                  {account?.accountId ?? '—'} · {modeLabel(executor?.mode)} · {account?.currency ?? '币种未知'}
                </span>
              </span>
              <span className="dsh-invest-executor-session-pos-account-balance">
                权益 <b>{equity === undefined ? '尚未读到' : money(equity)}</b>
              </span>
            </header>
            <div className="dsh-invest-executor-session-pos-ribbon">
              <div className="dsh-invest-executor-session-pos-metric"><span>总市值</span><b>{money(notional)}</b></div>
              <div className="dsh-invest-executor-session-pos-metric"><span>未实现盈亏</span><b className={pnl !== undefined && pnl < 0 ? 'dsh-invest-executor-session-pos-down' : 'dsh-invest-executor-session-pos-up'}>{pnl === undefined ? '—' : `${pnl > 0 ? '+' : ''}${money(pnl)}`}</b></div>
              <div className="dsh-invest-executor-session-pos-metric"><span>敞口</span><b>{money(notional)}</b></div>
              <div className="dsh-invest-executor-session-pos-metric">
                <span>持仓占比</span>
                <b>{ratio === undefined ? '—' : `${ratio.toFixed(1)}%`}</b>
                <div className="dsh-invest-executor-session-pos-ratio" aria-hidden="true">
                  <i style={{ width: `${ratio === undefined ? 0 : ratio}%` }} />
                </div>
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="dsh-invest-executor-session-pos-empty">这个执行器在本次会话里没有持仓。</p>
            ) : rows.map(positionRow)}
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
  if (rows.length === 0) {
    return (
      <div className="dsh-invest-executor-session-dock-empty" data-orders-empty>
        <b>暂无挂单</b>
        <span>当次会话的委托、保护单和算法单会一起出现在这里。</span>
      </div>
    );
  }
  return (
    <div className="dsh-invest-executor-session-order-list">
      <div className="dsh-invest-executor-session-order-list-head">
        <b>挂单</b>
        <span>普通委托与算法单同一列表 · {rows.length} 笔</span>
      </div>
      {rows.map((order) => {
        const executor = view.executors.find((entry) => entry.executorId === order.executorId);
        return (
          <div key={order.clientOrderId} className="dsh-invest-executor-session-order-row" data-dock-order-row>
            <span className="dsh-invest-executor-session-venue" aria-hidden="true">{venueGlyph(executor?.pluginId ?? order.executorId)}</span>
            <span className="dsh-invest-executor-session-order-main">
              <b>{order.instrument ?? '委托'} · {order.qty} @ {order.price}</b>
              <span>{order.clientOrderId} · {executor === undefined ? order.executorId : executorLabel(executor)} · {modeLabel(order.mode)}</span>
            </span>
            <span className="dsh-invest-executor-session-order-status" data-order-status={order.status}>{orderStatusLabel(order.status)}</span>
          </div>
        );
      })}
    </div>
  );
}

function promptOf(reason: DockPromptReason): ReactNode {
  const copy = reason === 'no-executor'
    ? { title: '还没有选择执行器', sub: '在右下角选择执行器后，下单表单和盘口会显示在这里。' }
    : reason === 'multi-executor'
      ? { title: '一次只为一个执行器下单', sub: '在右下角只勾选一个执行器，表单和盘口会显示在这里。' }
      : { title: '这个执行器还没有开放下单', sub: '等执行器公布下单能力后，这里会出现表单和盘口。' };
  return (
    <div className="dsh-invest-executor-session-order-prompt" data-dock-prompt>
      <b>{copy.title}</b>
      <span>{copy.sub}</span>
    </div>
  );
}

export function buildDockViews(input: {
  view: ExecutorSessionView;
  ui: SessionUiState;
  onDecide(actionId: string, outcome: 'approved' | 'rejected'): void;
  onSubmitTicket(call: ActionCall): void;
  busy?: boolean;
  loadBook?: (venue: string, instrument: string) => Promise<readonly import('dsh-invest-executor-ticket').OrderBookLevel[]>;
}): DockViews {
  const { view, ui } = input;
  const pending = pendingApprovalOf(view, ui);
  let order: ReactNode = null;
  let orderKind: DockOrderKind = 'hidden';
  let orderPrompt: DockPromptReason | undefined;
  if (pending.length > 0) {
    orderKind = 'approval';
    order = (
      <div className="dsh-invest-executor-session-dock-order" data-dock-order>
        <div className="dsh-invest-executor-session-dock-order-head">
          <span className="dsh-invest-executor-session-warning-dot" aria-hidden="true" />
          <b>待处理的审批</b>
          <span className="dsh-invest-executor-session-pill-warn">{pending.length} 项</span>
        </div>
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
    order = promptOf('no-executor');
  } else if (ui.selectedExecutorIds.length > 1) {
    orderKind = 'prompt'; orderPrompt = 'multi-executor';
    order = promptOf('multi-executor');
  } else {
    const executorId = ui.selectedExecutorIds[0]!;
    const action = view.actions.find((entry) => entry.name === 'order.place' && entry.available
      && entry.target.kind === 'executor' && entry.target.executorId === executorId);
    if (action === undefined) {
      orderKind = 'prompt'; orderPrompt = 'no-ticket';
      order = promptOf('no-ticket');
    } else {
      const known = new Set<string>();
      for (const existing of view.orders) if (existing.executorId === executorId && existing.instrument !== undefined) known.add(existing.instrument);
      for (const position of view.positions) if (position.executorId === executorId) known.add(position.instrument);
      const capabilityInstruments = action.capabilities?.instruments ?? [];
      const instruments = capabilityInstruments.length > 0
        ? capabilityInstruments
        : [...known].map((symbol) => ({ symbol }));
      const enriched = { ...action, capabilities: { ...action.capabilities, instruments } };
      try {
        const model = createTicketModel(enriched, undefined, { allowEmptyInstruments: true });
        orderKind = 'ticket';
        order = (
          <TicketFor
            key={`${executorId}:${model.pluginId}:${model.kind}:${model.instruments.map((instrument) => instrument.symbol).join('|')}`}
            model={model}
            onSubmitTicket={input.onSubmitTicket}
            loadBook={input.loadBook}
          />
        );
      } catch {
        orderKind = 'prompt'; orderPrompt = 'no-ticket';
        order = promptOf('no-ticket');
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

function TicketFor({ model, onSubmitTicket, loadBook }: {
  readonly model: TicketModel;
  onSubmitTicket(call: ActionCall): void;
  loadBook?: (venue: string, instrument: string) => Promise<readonly import('dsh-invest-executor-ticket').OrderBookLevel[]>;
}): ReactElement {
  const [draft, setDraft] = useState(() => createTicketDraft(model));
  const Renderer = resolveTicketVariant(model.pluginId, model.kind) ?? Ticket;
  return (
    <Renderer
      model={model}
      draft={draft}
      book={[]}
      onChange={setDraft}
      onSubmit={onSubmitTicket}
      {...(loadBook === undefined ? {} : { loadBook })}
    />
  );
}
