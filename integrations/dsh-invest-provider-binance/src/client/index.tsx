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
  OrderCardFrame,
  PositionCardFrame,
  registerExecutorUi,
  type OrderCardUiProps,
  type PositionCardUiProps,
  type TicketUiProps,
} from 'dsh-invest-executor-ui';

/** 插件名（宿主 loader 诊断用，必须与包名一致）。 */
export const name = 'dsh-invest-provider-binance';

const row: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap', minWidth: 0 };
const strong: CSSProperties = { color: 'var(--dsw-alias-label-primary, #101827)', fontSize: 12, fontWeight: 600 };
const sub: CSSProperties = { color: 'var(--dsw-alias-label-tertiary, #8794a6)', fontSize: 9, fontFamily: 'ui-monospace, monospace' };

/*
 * provider 自己的文案：不依赖核心字典（provider 不该知道核心的 key），只按
 * 调用方给的 `t.locale` 选一份。没有语言面时退回中文——与本文件的历史文案一致。
 */
interface BinanceCopy {
  readonly perp: string;
  readonly spot: string;
  readonly unreadEquity: string;
}

const ZH_COPY: BinanceCopy = {
  perp: 'U 本位 · 永续', spot: '现货', unreadEquity: '尚未读到权益',
};

const EN_COPY: BinanceCopy = {
  perp: 'USDⓈ-M · Perp', spot: 'Spot', unreadEquity: 'Equity not loaded',
};

function copyOf(locale: string | undefined): BinanceCopy {
  return locale === 'en' ? EN_COPY : ZH_COPY;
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
        {...(props.executor.marketType === undefined ? {} : { market: props.executor.marketType })}
        book={props.book}
        {...(props.position === undefined ? {} : { position: props.position })}
        {...(props.disabled === undefined ? {} : { disabled: props.disabled })}
        {...(props.loadBook === undefined ? {} : { loadBook: props.loadBook })}
        {...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook })}
        {...(props.onPickSymbol === undefined ? {} : { onPickSymbol: props.onPickSymbol })}
        {...(props.onInstrumentChange === undefined ? {} : { onInstrumentChange: props.onInstrumentChange })}
        {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
        onChange={setDraft}
        onSubmit={(call) => { props.submit({ actionName: call.name, args: call.args as Readonly<Record<string, unknown>> }); }}
      />
    </div>
  );
}

function BinancePositionCard(props: PositionCardUiProps): ReactElement {
  return <PositionCardFrame {...props} provider="binance" venue={{ mark: 'B', accent: '#f0b90b', name: 'Binance' }} />;
}

function BinanceOrderCard(props: OrderCardUiProps): ReactElement {
  return <OrderCardFrame {...props} provider="binance" venue={{ mark: 'B', accent: '#f0b90b', name: 'Binance' }} />;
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
