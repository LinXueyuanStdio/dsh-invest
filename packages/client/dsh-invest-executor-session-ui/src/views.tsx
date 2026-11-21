import { ApprovalRequest } from 'dsh-invest-executor-action-ui';
import type { AccountView, ActionCall, ApprovalView, ExecutorSessionView, ExecutorView, PositionView } from 'dsh-invest-executor-api';
import { resolveExecutorUi, type TicketIntent } from 'dsh-invest-executor-ui';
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

/** 从持仓跳到下单时带过去的一份草稿；nonce 变了就重挂表单。 */
export interface TicketSeed {
  readonly executorId: string;
  readonly instrument: string;
  readonly side: 'buy' | 'sell';
  readonly type: 'limit' | 'market';
  readonly qty: string;
  readonly price?: string;
  readonly reduceOnly?: boolean;
  readonly tpSlOpen?: boolean;
  readonly nonce: number;
}

export function pendingApprovalOf(view: ExecutorSessionView, ui: SessionUiState): readonly ApprovalView[] {
  return view.approvals.filter((approval) => approval.outcome === undefined && !ui.decidedApprovalIds.includes(approval.actionId));
}

function numberOrUndefined(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function nextActionId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function money(value: number | undefined): string {
  if (value === undefined) return '—';
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function venueGlyph(pluginId: string): string {
  return executorName(pluginId).slice(0, 1).toUpperCase();
}

const VENUE_TONE: Readonly<Record<string, string>> = {
  binance: '#f0b90b',
  longbridge: '#e08a3c',
  eastmoney: '#d95c5c',
  ccxt: '#5b9dff',
};

function venueColor(pluginId: string): string {
  return VENUE_TONE[pluginId] ?? '#5b9dff';
}

/** 账户条的名字：合约/现货带品种后缀（Binance Perp），股票类只用 venue 名。 */
function accountNameOf(executor: { readonly pluginId: string; readonly kind: string } | undefined, fallback: string): string {
  if (executor === undefined) return fallback;
  return executor.kind === 'perp' || executor.kind === 'spot'
    ? `${executorName(executor.pluginId)} ${kindLabel(executor.kind)}`
    : executorName(executor.pluginId);
}

/** 账户条的副标题用中文品种词，与「权益 / 持仓市值」同一套界面语言。 */
function positionKindLabel(kind: string | undefined): string {
  if (kind === 'perp') return '永续';
  if (kind === 'spot') return '现货';
  if (kind === 'hk') return '港股';
  if (kind === 'ashare') return 'A 股';
  return kind ?? '';
}

/** 永续才分多空；现货/港股/A 股一律「持有」。 */
function positionSideOf(position: PositionView, kind: string | undefined): { readonly label: string; readonly tone: 'long' | 'short' | 'flat' } {
  if (kind !== 'perp') return { label: '持有', tone: 'flat' };
  return Number(position.qty) < 0 ? { label: '空头', tone: 'short' } : { label: '多头', tone: 'long' };
}

function positionCard(position: PositionView, input: {
  readonly pluginId: string;
  readonly kind: string | undefined;
  readonly equity: number | undefined;
  readonly onAction?: (action: 'close' | 'protect') => void;
  readonly canProtect?: boolean;
}): ReactElement {
  const pnl = numberOrUndefined(position.unrealizedPnl);
  const notional = numberOrUndefined(position.notional);
  const side = positionSideOf(position, input.kind);
  const qty = Number(position.qty);
  const qtyText = Number.isFinite(qty) ? String(Math.abs(qty)) : position.qty;
  const ratio = notional !== undefined && input.equity !== undefined && input.equity > 0
    ? Math.min(100, (notional / input.equity) * 100)
    : undefined;
  return (
    <div key={`${position.executorId}-${position.instrument}`} className="dsh-invest-executor-session-pos-book" data-pos-row>
      <div className="dsh-invest-executor-session-pos-book-top">
        <span className="dsh-invest-executor-session-pos-symbol">
          <span className="dsh-invest-executor-session-venue" style={{ color: venueColor(input.pluginId) }} aria-hidden="true">{venueGlyph(input.pluginId)}</span>
          <b>{position.instrument}</b>
          <span className="dsh-invest-executor-session-pos-side" data-pos-side={side.tone}>{side.label}</span>
        </span>
        <span className="dsh-invest-executor-session-pos-qty">{qtyText}</span>
        {input.onAction === undefined ? null : (
          <span className="dsh-invest-executor-session-pos-actions">
            <button className="dsh-invest-executor-session-pos-action" type="button" data-pos-action="close" onClick={() => input.onAction?.('close')}>平仓</button>
            {input.canProtect === false ? null : (
              <button className="dsh-invest-executor-session-pos-action" type="button" data-pos-action="protect" onClick={() => input.onAction?.('protect')}>保护单</button>
            )}
          </span>
        )}
      </div>
      <div className="dsh-invest-executor-session-pos-book-data">
        <div><span>均价</span><b>{position.avg}</b></div>
        <div><span>标记</span><b>{position.mark ?? '—'}</b></div>
        <div><span>市值</span><b>{money(notional)}</b></div>
        <div><span>盈亏</span><b className={pnl === undefined || pnl === 0 ? '' : pnl < 0 ? 'dsh-invest-executor-session-pos-down' : 'dsh-invest-executor-session-pos-up'}>{pnl === undefined ? '—' : `${pnl > 0 ? '+' : ''}${money(pnl)}`}</b></div>
        <div><span>占仓</span><b>{ratio === undefined ? '—' : `${ratio.toFixed(1)}%`}</b></div>
      </div>
    </div>
  );
}

function positionRows(view: ExecutorSessionView, ui: SessionUiState, onPositionAction?: (position: PositionView, action: 'close' | 'protect') => void): ReactNode {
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
        <span>账户原币种 · 不做汇率折算</span>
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
              <span className="dsh-invest-executor-session-venue" style={{ color: venueColor(executor?.pluginId ?? '') }} aria-hidden="true">{venueGlyph(executor?.pluginId ?? executorId)}</span>
              <span className="dsh-invest-executor-session-pos-account-main">
                <span className="dsh-invest-executor-session-pos-account-name">
                  <b>{accountNameOf(executor, executorId)}</b>
                  <span className="dsh-invest-executor-session-pos-account-id">{account?.accountId ?? '—'}</span>
                </span>
                <span className="dsh-invest-executor-session-pos-account-sub">
                  {positionKindLabel(executor?.kind)} · {modeLabel(executor?.mode)} · {account?.currency ?? '币种未知'}
                </span>
              </span>
              <span className="dsh-invest-executor-session-pos-account-balances">
                <span className="dsh-invest-executor-session-pos-account-balance"><small>权益</small><b>{equity === undefined ? '尚未读到' : money(equity)}</b></span>
                <span className="dsh-invest-executor-session-pos-account-balance"><small>持仓市值</small><b>{money(notional)}</b></span>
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
            ) : rows.map((position) => {
              const orderAction = view.actions.find((action) => action.name === 'order.place'
                && action.available
                && action.target.kind === 'executor'
                && action.target.executorId === position.executorId);
              const plugin = executor === undefined ? undefined : resolveExecutorUi(executor.pluginId, executor.kind).PositionCard;
              if (plugin !== undefined && executor !== undefined && account !== undefined) {
                const PositionCard = plugin;
                return (
                  <PositionCard
                    key={`${position.executorId}-${position.instrument}`}
                    executor={executor}
                    account={account}
                    position={position}
                    {...(onPositionAction === undefined || orderAction === undefined
                      ? {}
                      : { onAction: (intent: { readonly kind: 'close' | 'protect' }) => onPositionAction(position, intent.kind) })}
                  />
                );
              }
              return positionCard(position, {
                pluginId: executor?.pluginId ?? executorId,
                kind: executor?.kind,
                equity,
                ...(onPositionAction === undefined || orderAction === undefined
                  ? {}
                  : { onAction: (action: 'close' | 'protect') => onPositionAction(position, action) }),
                ...(orderAction?.capabilities?.supportsTpSl === false ? { canProtect: false } : {}),
              });
            })}
          </section>
        );
      })}
    </div>
  );
}

function orderRows(view: ExecutorSessionView, ui: SessionUiState, onSubmitTicket?: (call: ActionCall) => void): ReactNode {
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
        const account = view.accounts.find((entry) => entry.accountId === order.accountId);
        const plugin = executor === undefined ? undefined : resolveExecutorUi(executor.pluginId, executor.kind).OrderCard;
        const cancelAction = view.actions.find((action) => action.name === 'order.cancel'
          && action.available
          && action.target.kind === 'executor'
          && action.target.executorId === order.executorId
          && action.target.accountId === order.accountId);
        const onCancel = onSubmitTicket === undefined || cancelAction === undefined || cancelAction.target.kind !== 'executor'
          ? undefined
          : (intent: { readonly kind: 'cancel'; readonly actionName?: string; readonly args?: Readonly<Record<string, unknown>> }) => {
            if (intent.kind !== 'cancel') return;
            const name = intent.actionName ?? cancelAction.name;
            const selected = name === cancelAction.name
              ? cancelAction
              : view.actions.find((entry) => entry.name === name && entry.available
                && entry.target.kind === 'executor' && entry.target.executorId === order.executorId);
            if (selected === undefined || selected.target.kind !== 'executor') return;
            onSubmitTicket({
              actionId: nextActionId(),
              name,
              actor: 'human',
              admission: 'next-step',
              target: selected.target,
              args: intent.args ?? { clientOrderId: order.clientOrderId },
            });
          };
        if (plugin !== undefined && executor !== undefined && account !== undefined) {
          const OrderCard = plugin;
          return (
            <OrderCard
              key={order.clientOrderId}
              executor={executor}
              account={account}
              order={order}
              {...(onCancel === undefined ? {} : { onAction: onCancel })}
            />
          );
        }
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
  readonly ticketSeed?: TicketSeed;
  onPositionAction?(position: PositionView, action: 'close' | 'protect'): void;
  pickSymbol?(venue: string, current: string, kind: string): Promise<string | undefined>;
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
        ? [...capabilityInstruments]
        : [...known].map((symbol) => ({ symbol }));
      const seed = input.ticketSeed?.executorId === executorId ? input.ticketSeed : undefined;
      if (seed !== undefined && !instruments.some((instrument) => instrument.symbol === seed.instrument)) {
        instruments.push({ symbol: seed.instrument });
      }
      const enriched = { ...action, capabilities: { ...action.capabilities, instruments } };
      const accountId = action.target.kind === 'executor' ? action.target.accountId : undefined;
      const executor = view.executors.find((entry) => entry.executorId === executorId);
      const account = view.accounts.find((entry) => entry.accountId === accountId);
      const PluginTicket = resolveExecutorUi(enriched.pluginId, action.kind).Ticket;
      const ticketKey = `${executorId}:${enriched.pluginId}:${action.kind}:${instruments.map((instrument) => instrument.symbol).join('|')}:${seed?.nonce === undefined ? '' : String(seed.nonce)}`;
      if (PluginTicket !== undefined && executor !== undefined && account !== undefined) {
        orderKind = 'ticket';
        order = (
          <PluginTicketFor
            key={ticketKey}
            TicketComponent={PluginTicket}
            executor={executor}
            account={account}
            action={enriched}
            instruments={instruments}
            positions={view.positions}
            {...(seed === undefined ? {} : { seed })}
            {...(input.pickSymbol === undefined ? {} : { pickSymbol: input.pickSymbol })}
            onSubmitTicket={input.onSubmitTicket}
            loadBook={input.loadBook}
          />
        );
      } else {
        try {
          const model = createTicketModel(enriched, undefined, { allowEmptyInstruments: true });
          orderKind = 'ticket';
          order = (
            <TicketFor
              key={ticketKey}
              model={model}
              positions={view.positions}
              {...(seed === undefined ? {} : { seed })}
              {...(input.pickSymbol === undefined ? {} : { pickSymbol: input.pickSymbol })}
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
  }
  return {
    orderKind,
    ...(orderPrompt === undefined ? {} : { orderPrompt }),
    order,
    positions: positionRows(view, ui, input.onPositionAction),
    orders: orderRows(view, ui, input.onSubmitTicket),
  };
}

function PluginTicketFor({ TicketComponent, executor, account, action, instruments, positions, seed, pickSymbol, onSubmitTicket, loadBook }: {
  readonly TicketComponent: import('react').ComponentType<import('dsh-invest-executor-ui').TicketUiProps>;
  readonly executor: ExecutorView;
  readonly account: AccountView;
  readonly action: import('dsh-invest-executor-api').ActionView;
  readonly instruments: readonly { readonly symbol: string; readonly label?: string }[];
  readonly positions: readonly PositionView[];
  readonly seed?: TicketSeed;
  pickSymbol?(venue: string, current: string, kind: string): Promise<string | undefined>;
  onSubmitTicket(call: ActionCall): void;
  loadBook?: (venue: string, instrument: string) => Promise<readonly import('dsh-invest-executor-ticket').OrderBookLevel[]>;
}): ReactElement {
  const instrument = seed?.instrument ?? instruments[0]?.symbol ?? '';
  const position = positions.find((entry) => entry.executorId === executor.executorId && entry.instrument === instrument);
  const submitIntent = (intent: TicketIntent): void => {
    onSubmitTicket({
      actionId: nextActionId(),
      name: intent.actionName,
      actor: 'human',
      admission: 'next-step',
      target: { kind: 'executor', executorId: executor.executorId, accountId: account.accountId },
      args: intent.args,
    });
  };
  return (
    <TicketComponent
      executor={executor}
      account={account}
      action={action}
      instruments={instruments}
      {...(seed === undefined ? {} : { seed })}
      {...(position === undefined ? {} : { position: { instrument: position.instrument, qty: position.qty } })}
      {...(pickSymbol === undefined ? {} : { onPickSymbol: (current: string) => pickSymbol(action.pluginId, current, action.kind) })}
      submit={submitIntent}
      {...(loadBook === undefined ? {} : { loadBook })}
    />
  );
}

function TicketFor({ model, positions, seed, pickSymbol, onSubmitTicket, loadBook }: {
  readonly model: TicketModel;
  readonly positions: readonly PositionView[];
  readonly seed?: TicketSeed;
  pickSymbol?(venue: string, current: string, kind: string): Promise<string | undefined>;
  onSubmitTicket(call: ActionCall): void;
  loadBook?: (venue: string, instrument: string) => Promise<readonly import('dsh-invest-executor-ticket').OrderBookLevel[]>;
}): ReactElement {
  const [draft, setDraft] = useState(() => {
    const base = createTicketDraft(model);
    if (seed === undefined) return base;
    return {
      ...base,
      instrument: model.instruments.some((instrument) => instrument.symbol === seed.instrument) ? seed.instrument : base.instrument,
      side: seed.side,
      type: seed.type,
      qty: seed.qty,
      price: seed.price ?? base.price,
      reduceOnly: seed.reduceOnly === true,
      tpSlOpen: seed.tpSlOpen === true,
    };
  });
  const position = positions.find((entry) => entry.executorId === model.executorId && entry.instrument === draft.instrument);
  const Renderer = resolveTicketVariant(model.pluginId, model.kind) ?? Ticket;
  return (
    <Renderer
      model={model}
      draft={draft}
      book={[]}
      {...(position === undefined ? {} : { position: { instrument: position.instrument, qty: position.qty } })}
      {...(pickSymbol === undefined ? {} : { onPickSymbol: (current: string) => pickSymbol(model.pluginId, current, model.kind) })}
      onChange={setDraft}
      onSubmit={onSubmitTicket}
      {...(loadBook === undefined ? {} : { loadBook })}
    />
  );
}
