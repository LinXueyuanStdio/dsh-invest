/**
 * 没有专属票据排版的执行器共用的三件套：下单票据、持仓卡、订单卡。
 *
 * 票据优先使用 `createTicketModel` 的通用模型；模型还不认识的品种（例如旧宿主的
 * 外汇）退到最小表单。卡片都走共享骨架，只换场馆标记与配色。
 *
 * @module dsh-invest-executor-ui/provider-ui
 */

import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { createTicketDraft, createTicketModel, OrderBook, Ticket, type TicketModel } from 'dsh-invest-executor-ticket';
import type { OrderCardUiProps, PositionCardUiProps, TicketUiProps } from './types.ts';
import { InstrumentDetailButton } from './instrument-detail-button.tsx';
import { useOrderBookFeed } from './order-book.ts';
import { OrderCardFrame } from './order-card-frame.tsx';
import { PositionCardFrame } from './position-card-frame.tsx';
import { registerExecutorUi } from './registry.ts';

const row: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap', minWidth: 0 };
const strong: CSSProperties = { color: 'var(--dsw-alias-label-primary, #101827)', fontSize: 12, fontWeight: 600 };
const sub: CSSProperties = {
  color: 'var(--dsw-alias-label-tertiary, #8794a6)', fontSize: 9, fontFamily: 'ui-monospace, monospace',
};
const field: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, padding: '5px 8px',
  border: '1px solid var(--dsw-alias-border-l2, #dde5ee)', borderRadius: 7,
  background: 'var(--dsw-alias-bg-layer-1, #fff)',
};
const input: CSSProperties = {
  flex: 1, minWidth: 0, border: 0, outline: 0, background: 'transparent',
  color: 'var(--dsw-alias-label-primary, #101827)', fontFamily: 'ui-monospace, monospace', fontSize: 13, textAlign: 'right',
};
const button: CSSProperties = {
  height: 24, padding: '0 9px', border: '1px solid var(--dsw-alias-border-l2, #dde5ee)', borderRadius: 6,
  background: 'transparent', color: 'var(--dsw-alias-label-secondary, #5d6b7e)', fontSize: 10, cursor: 'pointer',
};

export interface ProviderExecutorUiOptions {
  /** 卡片与 `data-executor-ui` 用的场馆短 id。 */
  readonly provider: string;
  readonly mark: string;
  readonly accent: string;
  readonly name: string | ((pluginId: string) => string);
  readonly canProtect?: boolean;
  /** 缺省按市场种类判断：stock / etf / hk / ashare 以「股」计。 */
  readonly quantityUnit?: 'shares' | ((kind: string) => 'shares' | undefined);
}

export interface ProviderExecutorUiRegistration extends ProviderExecutorUiOptions {
  /** 精确 pluginId 或 `xxx.*` 前缀，按注册表规则解析。 */
  readonly patterns: readonly string[];
  readonly effectLabel: string;
}

interface TicketRenderProps extends TicketUiProps {
  readonly options: ProviderExecutorUiOptions;
}

function nameOf(options: ProviderExecutorUiOptions, pluginId: string): string {
  return typeof options.name === 'function' ? options.name(pluginId) : options.name;
}

function sharesOf(options: ProviderExecutorUiOptions, kind: string): boolean {
  if (typeof options.quantityUnit === 'function') return options.quantityUnit(kind) === 'shares';
  if (options.quantityUnit === 'shares') return true;
  return kind === 'stock' || kind === 'etf' || kind === 'hk' || kind === 'ashare';
}

function modeLabelOf(props: TicketUiProps): string {
  const mode = props.executor.mode;
  return props.t?.(`executor.ticket.mode.${mode}`)
    ?? (mode === 'live' ? '实盘' : mode === 'paper' ? '模拟' : mode === 'testnet' ? '测试网' : '回测');
}

function ProviderHeader({ props, options }: { readonly props: TicketUiProps; readonly options: ProviderExecutorUiOptions }): ReactElement {
  const equity = props.account.equity === null
    ? (props.t?.locale === 'en' ? 'Equity not loaded' : '尚未读到权益')
    : `${props.account.equity} ${props.account.currency ?? ''}`;
  return (
    <div style={row} data-executor-ui-header>
      <span
        style={{
          width: 18, height: 18, display: 'grid', placeItems: 'center', borderRadius: 5,
          background: `color-mix(in srgb, ${options.accent} 15%, transparent)`, color: options.accent,
          fontSize: 9, fontWeight: 700,
        }}
        aria-hidden="true"
      >
        {options.mark}
      </span>
      <strong style={strong}>{nameOf(options, props.executor.pluginId)}</strong>
      <span style={sub}>{props.account.label} · {modeLabelOf(props)}</span>
      <span style={{ ...sub, marginLeft: 'auto' }}>{equity}</span>
    </div>
  );
}

function seededDraft(model: TicketModel, seed: TicketUiProps['seed']) {
  const base = createTicketDraft(model);
  if (seed === undefined) return base;
  return {
    ...base,
    instrument: model.instruments.some((entry) => entry.symbol === seed.instrument) ? seed.instrument : base.instrument,
    side: seed.side,
    type: seed.type,
    qty: seed.qty,
    price: seed.price ?? base.price,
    reduceOnly: seed.reduceOnly === true,
    tpSlOpen: seed.tpSlOpen === true,
  };
}

function ModelTicket(props: TicketRenderProps & { readonly model: TicketModel }): ReactElement {
  const { model, options } = props;
  const [draft, setDraft] = useState(() => seededDraft(model, props.seed));
  const availableCash = props.account.availableCash ?? props.account.cash;
  return (
    <div data-ticket data-executor-ui={options.provider} data-executor-ui-slot="ticket" style={{ display: 'grid', gap: 6 }}>
      <ProviderHeader props={props} options={options} />
      <Ticket
        t={props.t}
        model={model}
        draft={draft}
        book={props.book}
        market={props.executor.marketType}
        {...(props.position === undefined ? {} : { position: props.position })}
        {...(props.disabled === undefined ? {} : { disabled: props.disabled })}
        {...(availableCash === undefined ? {} : { availableCash })}
        {...(props.loadBook === undefined ? {} : { loadBook: props.loadBook })}
        {...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook })}
        {...(props.subscribeTicker === undefined ? {} : { subscribeTicker: props.subscribeTicker })}
        {...(props.onPickSymbol === undefined ? {} : { onPickSymbol: props.onPickSymbol })}
        {...(props.onInstrumentChange === undefined ? {} : { onInstrumentChange: props.onInstrumentChange })}
        {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
        onChange={setDraft}
        onSubmit={(call) => { props.submit({ actionName: call.name, args: call.args as Readonly<Record<string, unknown>> }); }}
      />
    </div>
  );
}

function LooseTicket(props: TicketRenderProps): ReactElement {
  const { options } = props;
  const first = props.instruments[0]?.symbol ?? '';
  const [instrument, setInstrument] = useState(props.seed?.instrument ?? first);
  useEffect(() => { props.onInstrumentChange?.(instrument); }, [instrument, props.onInstrumentChange]);
  const [side, setSide] = useState<'buy' | 'sell'>(props.seed?.side ?? 'buy');
  const [type, setType] = useState<'limit' | 'market'>(props.seed?.type ?? 'limit');
  const [qty, setQty] = useState(props.seed?.qty ?? '');
  const [price, setPrice] = useState(props.seed?.price ?? '');
  const feed = useOrderBookFeed({
    venue: props.action.pluginId,
    instrument,
    market: props.executor.marketType,
    ...(props.book === undefined ? {} : { book: props.book }),
    ...(props.loadBook === undefined ? {} : { loadBook: props.loadBook }),
    ...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook }),
  });
  const text = (key: string, fallback: string): string => props.t?.(key) ?? fallback;
  const qtyNumber = Number(qty);
  const priceNumber = Number(price);
  const valid = instrument !== '' && Number.isFinite(qtyNumber) && qtyNumber > 0
    && (type === 'market' || (Number.isFinite(priceNumber) && priceNumber > 0));
  const hasFeed = props.book !== undefined || props.loadBook !== undefined || props.subscribeBook !== undefined;
  return (
    <div data-ticket data-executor-ui={options.provider} data-executor-ui-slot="ticket" style={{ display: 'grid', gap: 6 }}>
      <ProviderHeader props={props} options={options} />
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 6 }}>
        <label style={{ ...field, flex: 1, minWidth: 0 }}>
          <span style={sub}>{text('executor.ticket.symbol', '标的')}</span>
          {props.instruments.length === 0 ? (
            <input style={input} value={instrument} aria-label={text('executor.ticket.symbol', '标的')} onChange={(event) => setInstrument(event.target.value)} />
          ) : (
            <select style={input} value={instrument} aria-label={text('executor.ticket.symbol', '标的')} onChange={(event) => setInstrument(event.target.value)}>
              {props.instruments.map((entry) => <option key={entry.symbol} value={entry.symbol}>{entry.label ?? entry.symbol}</option>)}
            </select>
          )}
        </label>
        {props.onOpenInstrument === undefined ? null : (
          <InstrumentDetailButton
            disabled={instrument === ''}
            label={text('executor.ticket.openDetail', '打开标的详情')}
            onOpen={() => { props.onOpenInstrument!(instrument); }}
          />
        )}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {(['buy', 'sell'] as const).map((value) => (
          <button
            key={value}
            type="button"
            style={{ ...button, height: 28, flex: 1, color: side === value ? (value === 'buy' ? 'var(--dsh-invest-up, #d92d4a)' : 'var(--dsh-invest-down, #079b62)') : undefined }}
            aria-pressed={side === value}
            onClick={() => setSide(value)}
          >
            {value === 'buy' ? text('executor.ticket.side.buy', '买入') : text('executor.ticket.side.sell', '卖出')}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {(['limit', 'market'] as const).map((value) => (
          <button
            key={value}
            type="button"
            style={{ ...button, background: type === value ? 'var(--dsw-alias-bg-layer-3, #eef3f9)' : undefined }}
            aria-pressed={type === value}
            onClick={() => setType(value)}
          >
            {value === 'limit' ? text('executor.ticket.type.limit', '限价') : text('executor.ticket.type.market', '市价')}
          </button>
        ))}
      </div>
      <label style={field}>
        <span style={sub}>{text('executor.ticket.qty', '订单数量')}</span>
        <input style={input} value={qty} inputMode="decimal" aria-label={text('executor.ticket.qty', '订单数量')} onChange={(event) => setQty(event.target.value)} />
      </label>
      {type === 'limit' ? (
        <label style={field}>
          <span style={sub}>{text('executor.ticket.price', '价格')}</span>
          <input style={input} value={price} inputMode="decimal" aria-label={text('executor.ticket.price', '价格')} onChange={(event) => setPrice(event.target.value)} />
        </label>
      ) : null}
      <button
        type="button"
        disabled={!valid}
        style={{ height: 34, border: 0, borderRadius: 8, background: side === 'buy' ? 'var(--dsh-invest-up, #d92d4a)' : 'var(--dsh-invest-down, #0a9b62)', color: '#fff', fontSize: 12, fontWeight: 650, opacity: valid ? 1 : .5 }}
        onClick={() => {
          props.submit({
            actionName: props.action.name,
            args: { instrument, side, type, qty, ...(type === 'limit' ? { price } : {}) },
          });
        }}
      >
        {side === 'buy' ? text('executor.ticket.side.buy', '买入') : text('executor.ticket.side.sell', '卖出')} {instrument}
      </button>
      {hasFeed ? (
        <OrderBook
          t={props.t}
          levels={feed.levels}
          loading={feed.loading}
          priceUnit={props.account.currency ?? ''}
          instrument={instrument}
        />
      ) : null}
    </div>
  );
}

function ProviderTicket(props: TicketRenderProps): ReactElement {
  let model: TicketModel | undefined;
  try {
    model = createTicketModel(props.action, undefined, { allowEmptyInstruments: true });
  } catch {
    model = undefined;
  }
  return model === undefined
    ? <LooseTicket {...props} />
    : <ModelTicket {...props} model={model} />;
}

function ProviderPositionCard(props: PositionCardUiProps & { readonly options: ProviderExecutorUiOptions }): ReactElement {
  const { options, ...rest } = props;
  return (
    <PositionCardFrame
      {...rest}
      provider={options.provider}
      canProtect={options.canProtect ?? false}
      venue={{ mark: options.mark, accent: options.accent, name: nameOf(options, props.executor.pluginId) }}
      {...(sharesOf(options, props.executor.kind) ? { quantityUnit: 'shares' as const } : {})}
    />
  );
}

function ProviderOrderCard(props: OrderCardUiProps & { readonly options: ProviderExecutorUiOptions }): ReactElement {
  const { options, ...rest } = props;
  return (
    <OrderCardFrame
      {...rest}
      provider={options.provider}
      venue={{ mark: options.mark, accent: options.accent, name: nameOf(options, props.executor.pluginId) }}
      {...(sharesOf(options, props.executor.kind) ? { quantityUnit: 'shares' as const } : {})}
    />
  );
}

/**
 * 造一组按场馆配置的 Ticket / PositionCard / OrderCard。
 * @param options - 场馆标记、配色与名称。
 * @returns 三个组件。
 */
export function createProviderExecutorUi(options: ProviderExecutorUiOptions): {
  readonly Ticket: (props: TicketUiProps) => ReactElement;
  readonly PositionCard: (props: PositionCardUiProps) => ReactElement;
  readonly OrderCard: (props: OrderCardUiProps) => ReactElement;
} {
  return {
    Ticket: (props) => <ProviderTicket {...props} options={options} />,
    PositionCard: (props) => <ProviderPositionCard {...props} options={options} />,
    OrderCard: (props) => <ProviderOrderCard {...props} options={options} />,
  };
}

/**
 * 注册一个提供方的执行器界面；重复 apply 幂等，dispose 时全部撤销。
 * @param ctx - 只依赖 `effect` 的客户端上下文最小切面。
 * @param options - 解析用的 pluginId 模式与场馆配置。
 */
export function registerProviderExecutorUi(
  ctx: { readonly effect?: (fn: () => () => void, label?: string) => void },
  options: ProviderExecutorUiRegistration,
): void {
  const components = createProviderExecutorUi(options);
  let active: (() => void) | undefined;
  const register = (): (() => void) => {
    if (active !== undefined) return active;
    const disposers: Array<() => void> = [];
    for (const pluginId of options.patterns) {
      disposers.push(registerExecutorUi({
        pluginId,
        Ticket: components.Ticket,
        PositionCard: components.PositionCard,
        OrderCard: components.OrderCard,
      }));
    }
    active = () => {
      active = undefined;
      for (const dispose of disposers.reverse()) dispose();
    };
    return active;
  };
  if (typeof ctx.effect === 'function') {
    ctx.effect(register, options.effectLabel);
    return;
  }
  register();
}
