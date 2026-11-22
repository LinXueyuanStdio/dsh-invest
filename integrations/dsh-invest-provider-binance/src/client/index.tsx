/**
 * Binance 的 executor UI 参考实现。
 *
 * 这里只做两件事：
 * 1. 把 Binance 的 ticket / 持仓卡 / 挂单卡注册进 `dsh-invest-executor-ui`；
 * 2. 组件只产出 action intent，不下单、不撤单、不碰凭据。
 *
 * 通用 ticket 仍由 `dsh-invest-executor-ticket` 提供；Binance 的差异先体现在
 * 账户条与卡片字段上，后续 provider 可以替换成完全自定义的表单。
 *
 * @module dsh-invest-provider-binance/client
 */

import { useState, type CSSProperties, type ReactElement } from 'react';
import { createTicketDraft, createTicketModel, Ticket, translatorFor } from 'dsh-invest-executor-ticket';
import {
  registerExecutorUi,
  type OrderCardUiProps,
  type PositionCardUiProps,
  type TicketUiProps,
} from 'dsh-invest-executor-ui';

/** 插件名（宿主 loader 诊断用，必须与包名一致）。 */
export const name = 'dsh-invest-provider-binance';

const panel: CSSProperties = {
  display: 'grid',
  gap: 6,
  padding: '8px 10px',
  border: '1px solid var(--dsw-alias-border-l2, #dde5ee)',
  borderRadius: 9,
  background: 'var(--dsw-alias-bg-layer-2, #f6f8fb)',
};

const row: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap', minWidth: 0 };
const strong: CSSProperties = { color: 'var(--dsw-alias-label-primary, #101827)', fontSize: 12, fontWeight: 600 };
const sub: CSSProperties = { color: 'var(--dsw-alias-label-tertiary, #8794a6)', fontSize: 9, fontFamily: 'ui-monospace, monospace' };
const button: CSSProperties = {
  height: 22,
  padding: '0 8px',
  border: '1px solid var(--dsw-alias-border-l2, #dde5ee)',
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--dsw-alias-label-secondary, #5d6b7e)',
  fontSize: 10,
  cursor: 'pointer',
};

/*
 * provider 自己的文案：不依赖核心字典（provider 不该知道核心的 key），只按
 * 调用方给的 `t.locale` 选一份。没有语言面时退回中文——与本文件的历史文案一致。
 */
interface BinanceCopy {
  readonly perp: string;
  readonly spot: string;
  readonly unreadEquity: string;
  readonly avg: string;
  readonly mark: string;
  readonly value: string;
  readonly pnl: string;
  readonly share: string;
  readonly close: string;
  readonly protect: string;
  readonly orderFallback: string;
  readonly buy: string;
  readonly sell: string;
  readonly cancel: string;
  readonly statusOther: string;
  readonly status: Readonly<Record<string, string>>;
}

const ZH_COPY: BinanceCopy = {
  perp: 'U 本位 · 永续', spot: '现货', unreadEquity: '尚未读到权益',
  avg: '均价', mark: '标记', value: '市值', pnl: '盈亏', share: '占仓', close: '平仓', protect: '保护单',
  orderFallback: '委托', buy: '买入', sell: '卖出', cancel: '撤单', statusOther: '状态更新',
  status: {
    new: '新单', intent: '待提交', submitted: '已提交', ack: '已受理',
    partial: '部分成交', filled: '已成交', canceled: '已撤销', cancelled: '已撤销',
    rejected: '已拒绝', expired: '已过期', unknown: '待核对',
  },
};

const EN_COPY: BinanceCopy = {
  perp: 'USDⓈ-M · Perp', spot: 'Spot', unreadEquity: 'Equity not loaded',
  avg: 'Avg price', mark: 'Mark', value: 'Value', pnl: 'PnL', share: 'Share', close: 'Close', protect: 'Protect',
  orderFallback: 'Order', buy: 'Buy', sell: 'Sell', cancel: 'Cancel', statusOther: 'Status updated',
  status: {
    new: 'New', intent: 'Pending submit', submitted: 'Submitted', ack: 'Acknowledged',
    partial: 'Partially filled', filled: 'Filled', canceled: 'Canceled', cancelled: 'Canceled',
    rejected: 'Rejected', expired: 'Expired', unknown: 'Checking',
  },
};

function copyOf(locale: string | undefined): BinanceCopy {
  return locale === 'en' ? EN_COPY : ZH_COPY;
}

function numberLocale(locale: string | undefined): string {
  return locale === 'en' ? 'en-US' : 'zh-CN';
}

function BinanceHeader({ label, kind, equity, currency, copy }: { label: string; kind: string; equity: string | null; currency: string | null; copy: BinanceCopy }): ReactElement {
  return (
    <div style={row} data-binance-account>
      <span style={{ width: 18, height: 18, display: 'grid', placeItems: 'center', borderRadius: 5, background: 'color-mix(in srgb, #f0b90b 14%, transparent)', color: '#b17d00', fontSize: 9, fontWeight: 700 }} aria-hidden="true">B</span>
      <strong style={strong}>{label}</strong>
      <span style={sub}>{kind === 'perp' ? copy.perp : copy.spot}</span>
      <span style={{ ...sub, marginLeft: 'auto' }}>{equity === null ? copy.unreadEquity : `${equity} ${currency ?? ''}`}</span>
    </div>
  );
}

function BinanceTicket(props: TicketUiProps): ReactElement {
  const model = createTicketModel(props.action, undefined, { allowEmptyInstruments: true });
  const [draft, setDraft] = useState(() => {
    const base = createTicketDraft(model);
    if (props.seed === undefined) return base;
    return {
      ...base,
      instrument: model.instruments.some((entry) => entry.symbol === props.seed!.instrument) ? props.seed!.instrument : base.instrument,
      side: props.seed.side,
      type: props.seed.type,
      qty: props.seed.qty,
      price: props.seed.price ?? base.price,
      reduceOnly: props.seed.reduceOnly === true,
      tpSlOpen: props.seed.tpSlOpen === true,
    };
  });
  return (
    <div data-executor-ui="binance" data-executor-ui-slot="ticket" style={{ display: 'grid', gap: 6, minWidth: 0 }}>
      <BinanceHeader label={props.account.label} kind={model.kind} equity={props.account.equity} currency={props.account.currency} copy={copyOf(props.t?.locale)} />
      <Ticket
        t={props.t ?? translatorFor('zh')}
        model={model}
        draft={draft}
        book={props.book}
        {...(props.position === undefined ? {} : { position: props.position })}
        {...(props.disabled === undefined ? {} : { disabled: props.disabled })}
        {...(props.loadBook === undefined ? {} : { loadBook: props.loadBook })}
        {...(props.onPickSymbol === undefined ? {} : { onPickSymbol: props.onPickSymbol })}
        onChange={setDraft}
        onSubmit={(call) => { props.submit({ actionName: call.name, args: call.args as Readonly<Record<string, unknown>> }); }}
      />
    </div>
  );
}

function BinancePositionCard({ t, position, account, onAction }: PositionCardUiProps): ReactElement {
  const copy = copyOf(t?.locale);
  const pnl = Number(position.unrealizedPnl);
  const pnlText = Number.isFinite(pnl) ? `${pnl > 0 ? '+' : ''}${pnl.toFixed(2)}` : '—';
  const notional = Number(position.notional);
  const equity = account.equity === null ? Number.NaN : Number(account.equity);
  const ratio = Number.isFinite(notional) && Number.isFinite(equity) && equity > 0 ? Math.min(100, (notional / equity) * 100) : undefined;
  return (
    <div data-pos-row data-executor-ui="binance" data-executor-ui-slot="position" style={panel}>
      <div style={row}>
        <strong style={strong}>{position.instrument}</strong>
        <span style={sub}>{position.qty}</span>
        <span style={{ ...sub, marginLeft: 'auto' }}>{account.label} · {account.currency ?? '—'}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 4 }}>
        <span><span style={sub}>{copy.avg}</span><br /><b style={strong}>{position.avg}</b></span>
        <span><span style={sub}>{copy.mark}</span><br /><b style={strong}>{position.mark ?? '—'}</b></span>
        <span><span style={sub}>{copy.value}</span><br /><b style={strong}>{Number.isFinite(notional) ? notional.toLocaleString(numberLocale(t?.locale), { maximumFractionDigits: 2 }) : '—'}</b></span>
        <span><span style={sub}>{copy.pnl}</span><br /><b style={{ ...strong, color: pnl < 0 ? 'var(--dsw-alias-state-error-primary, #d92d4a)' : 'var(--dsw-alias-state-success-primary, #079b62)' }}>{pnlText}</b></span>
        <span><span style={sub}>{copy.share}</span><br /><b style={strong}>{ratio === undefined ? '—' : `${ratio.toFixed(1)}%`}</b></span>
      </div>
      <div style={{ ...row, justifyContent: 'flex-end' }}>
        <span style={{ display: 'flex', gap: 4 }}>
          <button type="button" style={button} data-pos-action="close" onClick={() => { onAction?.({ kind: 'close', position }); }}>{copy.close}</button>
          <button type="button" style={button} data-pos-action="protect" onClick={() => { onAction?.({ kind: 'protect', position }); }}>{copy.protect}</button>
        </span>
      </div>
    </div>
  );
}

function BinanceOrderCard({ t, order, onAction }: OrderCardUiProps): ReactElement {
  const copy = copyOf(t?.locale);
  return (
    <div data-dock-order-row data-executor-ui="binance" data-executor-ui-slot="order" style={panel}>
      <div style={row}>
        <strong style={strong}>{order.instrument ?? copy.orderFallback}</strong>
        <span style={sub}>{order.side === 'buy' ? copy.buy : copy.sell} {order.qty} @ {order.price}</span>
        <span data-order-status={order.status} style={{ ...sub, marginLeft: 'auto' }}>{copy.status[order.status] ?? copy.statusOther}</span>
      </div>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <span style={sub}>{order.clientOrderId}</span>
        {onAction === undefined ? null : (
          <button type="button" style={button} data-binance-order-action="cancel" onClick={() => { onAction({ kind: 'cancel', order }); }}>{copy.cancel}</button>
        )}
      </div>
    </div>
  );
}

/** 浏览器半入口：注册 Binance 的三种 executor UI。 */
let activeRegistration: (() => void) | undefined;

export function apply(ctx: { effect?: (fn: () => () => void, label?: string) => void }): void {
  const register = (): (() => void) => {
    if (activeRegistration !== undefined) return activeRegistration;
    const dispose = [
      registerExecutorUi({ pluginId: 'binance', kind: 'perp', Ticket: BinanceTicket, PositionCard: BinancePositionCard, OrderCard: BinanceOrderCard }),
      registerExecutorUi({ pluginId: 'binance', kind: 'spot', Ticket: BinanceTicket, PositionCard: BinancePositionCard, OrderCard: BinanceOrderCard }),
    ];
    activeRegistration = () => {
      activeRegistration = undefined;
      for (const entry of dispose) entry();
    };
    return activeRegistration;
  };
  if (typeof ctx.effect === 'function') {
    ctx.effect(register, 'binance:executor-ui');
    return;
  }
  register();
}
