import type { AccountView, ActionView, ExecutorView, OrderForm, OrderFormPreview, OrderFormPreviewRequest } from 'dsh-invest-executor-api';
import { useEffect, useState, type ReactElement } from 'react';
import type { Translate } from './i18n.ts';
import type { OrderBookLevel } from './OrderBook.tsx';
import type { TicketTicker } from './MarketRail.tsx';
import { OrderFormTicket, type OrderFormAmend, type OrderFormTicketProps } from './OrderFormTicket.tsx';
import type { SymbolIdentityOf } from './symbol-identity.ts';
import {
  createOrderFormDraft, orderFormEntries, orderFormEntryOf, type OrderFormDraft,
} from './order-form.ts';

/** 与 TicketUiProps.seed 同形；provider 组件透传可选种子。 */
export interface ProviderOrderFormTicketSeed {
  readonly instrument: string;
  readonly side: 'buy' | 'sell';
  readonly type: 'limit' | 'market';
  readonly qty: string;
  readonly price?: string;
  readonly reduceOnly?: boolean;
  readonly tpSlOpen?: boolean;
  readonly nonce: number;
}

export interface ProviderOrderFormTicketProps extends Pick<OrderFormTicketProps, 'pendingInstrument' | 'prediction' | 'subscribeFundingRate' | 'subscribeMarkPrice'> {
  readonly t?: Translate;
  readonly form: OrderForm;
  readonly executor: ExecutorView;
  readonly account: AccountView;
  readonly action: ActionView;
  readonly instruments: readonly { readonly symbol: string; readonly label?: string }[];
  /** 当前 executor 对旗下标的的标识实现。 */
  readonly symbolIdentity?: SymbolIdentityOf;
  readonly seed?: ProviderOrderFormTicketSeed;
  readonly position?: { readonly instrument: string; readonly qty: string; readonly sellable?: string };
  readonly book?: readonly OrderBookLevel[];
  readonly loadBook?: (venue: string, instrument: string, market: string) => Promise<readonly OrderBookLevel[]>;
  readonly subscribeBook?: (venue: string, instrument: string, market: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => () => void;
  readonly subscribeTicker?: (venue: string, instrument: string, market: string, onTick: (tick: TicketTicker) => void) => () => void;
  readonly disabled?: boolean;
  readonly onPickSymbol?: (current: string) => Promise<string | undefined>;
  readonly onInstrumentChange?: (instrument: string) => void;
  readonly onOpenInstrument?: (instrument: string) => void;
  readonly loadOrderPreview?: (request: OrderFormPreviewRequest) => Promise<OrderFormPreview | null>;
  readonly amend?: OrderFormAmend;
  submit(intent: { readonly actionName: string; readonly args: Readonly<Record<string, unknown>> }): void;
}

/**
 * provider 自定义票据的公共壳：草稿仍然由组件自己持有，但字段、校验、提交映射与
 * 默认票据完全共用同一份 `OrderForm`。
 */
export function ProviderOrderFormTicket(props: ProviderOrderFormTicketProps): ReactElement {
  const { form } = props;
  const firstSymbol = props.instruments[0]?.symbol ?? '';
  const [draft, setDraft] = useState<OrderFormDraft>(() => {
    const base = createOrderFormDraft(form);
    const seed = props.seed;
    if (seed === undefined) return { ...base, instrument: firstSymbol };
    const available = orderFormEntries(form).map((entry) => entry.type);
    const type = available.includes(seed.type) ? seed.type : base.type;
    const entry = orderFormEntryOf(form, type);
    const tifs = entry?.timeInForces ?? ['GTC'];
    return {
      ...base,
      instrument: seed.instrument === '' ? firstSymbol : seed.instrument,
      side: seed.side,
      type,
      qty: seed.qty,
      price: seed.price ?? base.price,
      reduceOnly: seed.reduceOnly === true,
      timeInForce: tifs[0]!,
    };
  });
  useEffect(() => {
    setDraft((current) => {
      if (orderFormEntryOf(form, current.type) !== undefined) return current;
      const base = createOrderFormDraft(form);
      return { ...current, type: base.type, timeInForce: base.timeInForce };
    });
  }, [form]);

  return (
    <OrderFormTicket
      t={props.t}
      form={form}
      draft={draft}
      {...(props.pendingInstrument === undefined ? {} : { pendingInstrument: props.pendingInstrument })}
      {...(props.onInstrumentChange === undefined ? {} : { onInstrumentChange: props.onInstrumentChange })}
      {...(props.loadOrderPreview === undefined ? {} : { loadOrderPreview: props.loadOrderPreview })}
      executor={props.executor}
      account={props.account}
      action={props.action}
      instruments={props.instruments}
      book={props.book}
      prediction={props.prediction}
      subscribeFundingRate={props.subscribeFundingRate}
      subscribeMarkPrice={props.subscribeMarkPrice}
      {...(props.symbolIdentity === undefined ? {} : { symbolIdentity: props.symbolIdentity })}
      disabled={props.disabled === true}
      onChange={(next) => { setDraft(next); }}
      submit={props.submit}
      {...(props.position === undefined ? {} : { position: props.position })}
      {...(props.loadBook === undefined ? {} : { loadBook: props.loadBook })}
      {...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook })}
      {...(props.subscribeTicker === undefined ? {} : { subscribeTicker: props.subscribeTicker })}
      {...(props.onPickSymbol === undefined ? {} : { onPickSymbol: props.onPickSymbol })}
      {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
      {...(props.amend === undefined ? {} : { amend: props.amend })}
    />
  );
}
