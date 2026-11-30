/**
 * CCXT 的通用 executor UI。
 *
 * CCXT 的 venue id 是 `ccxt.<exchange>`，执行器还会按市场分成 spot/perp/
 * prediction/fx 等 kind；逐个交易所注册不现实，所以用契约的 provider 前缀
 * `ccxt.*` 一次覆盖 curated 与运行时发现的长尾。
 *
 * @module dsh-invest-provider-ccxt/client/executor-ui
 */

import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { InstrumentDetailButton, OrderBook, OrderCardFrame, registerExecutorUi, useOrderBookFeed, type OrderBookLevel, type OrderCardUiProps, type PositionCardUiProps, type TicketUiProps } from 'dsh-invest-executor-ui';
import { createTicketDraft, createTicketModel, Ticket, type TicketKind } from 'dsh-invest-executor-ticket';
import { exchangeIdOfVenue } from '../shared/descriptor.ts';

const panel: CSSProperties = {
  display: 'grid', gap: 6, padding: '8px 10px',
  border: '1px solid var(--dsw-alias-border-l2, #dde5ee)', borderRadius: 9,
  background: 'var(--dsw-alias-bg-layer-2, #f6f8fb)',
};
const row: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap', minWidth: 0 };
const strong: CSSProperties = { color: 'var(--dsw-alias-label-primary, #101827)', fontSize: 12, fontWeight: 600 };
const sub: CSSProperties = { color: 'var(--dsw-alias-label-tertiary, #8794a6)', fontSize: 9, fontFamily: 'ui-monospace, monospace' };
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

function exchangeOf(pluginId: string): string {
  return exchangeIdOfVenue(pluginId) ?? pluginId;
}

/**
 * 市场键 → 通用票据的品种；没有品种表的留给最小表单。
 *
 * `inverse-*`（币本位）故意不进来：ccxt 的委托量是「张」，而通用票据的永续默认
 * 单位是「币」—— 宁可用不带单位的表单，也不要在票面上写错单位。
 */
function ticketKindOf(market: string | undefined): TicketKind | undefined {
  if (market === undefined) return undefined;
  if (market === 'spot') return 'spot';
  if (market === 'prediction') return 'prediction';
  if (market === 'perp' || /^linear-[a-z0-9]+$/i.test(market)) return 'perp';
  return undefined;
}

/** 市场键 → 账户条上的名字（`linear-usdt` → `USDT 永续`）。 */
function marketLabelOf(market: string | undefined): string {
  if (market === undefined) return '';
  if (market === 'spot') return '现货';
  if (market === 'prediction') return '预测';
  if (market === 'fx') return '外汇';
  const perp = /^(?:linear|inverse)-([a-z0-9]+)$/i.exec(market);
  return perp === null ? market : `${(perp[1] ?? '').toUpperCase()} 永续`;
}

function CcxtHeader({ props, market }: { props: TicketUiProps; market: string | undefined }): ReactElement {
  const exchange = exchangeOf(props.executor.pluginId);
  return (
    <div style={row}>
      <span style={{ width: 18, height: 18, display: 'grid', placeItems: 'center', borderRadius: 5, background: 'color-mix(in srgb, #5b9dff 15%, transparent)', color: '#2f6fce', fontSize: 9, fontWeight: 700 }} aria-hidden="true">C</span>
      <strong style={strong}>{exchange}</strong>
      <span style={sub}>{[marketLabelOf(market), props.executor.mode === 'live' ? '实盘' : '模拟'].filter((part) => part !== '').join(' · ')}</span>
      <span style={{ ...sub, marginLeft: 'auto' }}>{props.account.equity === null ? '尚未读到权益' : `${props.account.equity} ${props.account.currency ?? ''}`}</span>
    </div>
  );
}

/** 通用票据支持的市场（spot / 各档永续 / prediction）走它：盘口、TP/SL、reduceOnly 都齐全。 */
function CcxtModelTicket({ market, kind, ...props }: TicketUiProps & { readonly market: string | undefined; readonly kind: TicketKind }): ReactElement {
  /*
   * kind 只决定票据的品种表（`perp`/`spot`/`prediction`），盘口要的是市场键：
   * `linear-usdt` 才带得住合约条款，而 kind 归成 `perp` 后就没有 settle 了。
   */
  const model = createTicketModel({ ...props.action, kind }, undefined, { allowEmptyInstruments: true });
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
  const load = props.loadBook;
  const subscribe = props.subscribeBook;
  const loadBook = load === undefined || market === undefined
    ? undefined
    : (venue: string, instrument: string): Promise<readonly OrderBookLevel[]> => load(venue, instrument, market);
  const subscribeBook = subscribe === undefined || market === undefined
    ? undefined
    : (venue: string, instrument: string, _market: string, onLevels: (levels: readonly OrderBookLevel[]) => void): (() => void) => subscribe(venue, instrument, market, onLevels);
  return (
    <div data-ticket data-executor-ui="ccxt" data-executor-ui-slot="ticket" style={{ display: 'grid', gap: 6 }}>
      <CcxtHeader props={props} market={market} />
      <Ticket
        t={props.t}
        model={model}
        draft={draft}
        book={props.book}
        {...(props.position === undefined ? {} : { position: props.position })}
        {...(props.disabled === undefined ? {} : { disabled: props.disabled })}
        {...(loadBook === undefined ? {} : { loadBook })}
        {...(subscribeBook === undefined ? {} : { subscribeBook })}
        {...(props.onInstrumentChange === undefined ? {} : { onInstrumentChange: props.onInstrumentChange })}
        {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
        onChange={setDraft}
        onSubmit={(call) => { props.submit({ actionName: call.name, args: call.args as Readonly<Record<string, unknown>> }); }}
      />
    </div>
  );
}

/** 通用票据没有品种表的市场（fx 等）按 action 的 capabilities 画最小表单，盘口照给。 */
function CcxtLooseTicket({ market, ...props }: TicketUiProps & { readonly market: string | undefined }): ReactElement {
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
    market,
    ...(props.book === undefined ? {} : { book: props.book }),
    ...(props.loadBook === undefined ? {} : { loadBook: props.loadBook }),
    ...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook }),
  });
  const hasFeed = props.book !== undefined || props.loadBook !== undefined || props.subscribeBook !== undefined;
  const qtyNumber = Number(qty);
  const priceNumber = Number(price);
  const valid = instrument !== '' && Number.isFinite(qtyNumber) && qtyNumber > 0
    && (type === 'market' || (Number.isFinite(priceNumber) && priceNumber > 0));
  return (
    <div data-ticket data-executor-ui="ccxt" data-executor-ui-slot="ticket" style={{ display: 'grid', gap: 6 }}>
      <CcxtHeader props={props} market={market} />
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 6 }}>
        <label style={{ ...field, flex: 1, minWidth: 0 }}>
          <span style={sub}>标的</span>
          {props.instruments.length === 0 ? (
            <input style={input} value={instrument} aria-label="标的" onChange={(event) => setInstrument(event.target.value)} />
          ) : (
            <select style={input} value={instrument} aria-label="标的" onChange={(event) => setInstrument(event.target.value)}>
              {props.instruments.map((entry) => <option key={entry.symbol} value={entry.symbol}>{entry.label ?? entry.symbol}</option>)}
            </select>
          )}
        </label>
        {props.onOpenInstrument === undefined ? null : (
          <InstrumentDetailButton disabled={instrument === ''} label={props.t?.('executor.ticket.openDetail') ?? '打开标的详情'} onOpen={() => { props.onOpenInstrument!(instrument); }} />
        )}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {(['buy', 'sell'] as const).map((value) => (
          <button key={value} type="button" style={{ ...button, height: 28, flex: 1, color: side === value ? (value === 'buy' ? '#079b62' : '#d92d4a') : undefined }} aria-pressed={side === value} onClick={() => setSide(value)}>
            {value === 'buy' ? '买入' : '卖出'}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {(['limit', 'market'] as const).map((value) => (
          <button key={value} type="button" style={{ ...button, background: type === value ? 'var(--dsw-alias-bg-layer-3, #eef3f9)' : undefined }} aria-pressed={type === value} onClick={() => setType(value)}>
            {value === 'limit' ? '限价' : '市价'}
          </button>
        ))}
      </div>
      <label style={field}><span style={sub}>数量</span><input style={input} value={qty} inputMode="decimal" aria-label="数量" onChange={(event) => setQty(event.target.value)} /></label>
      {type === 'limit' ? <label style={field}><span style={sub}>价格</span><input style={input} value={price} inputMode="decimal" aria-label="价格" onChange={(event) => setPrice(event.target.value)} /></label> : null}
      <button type="button" disabled={!valid} style={{ height: 34, border: 0, borderRadius: 8, background: side === 'buy' ? '#0a9b62' : '#d92d4a', color: '#fff', fontSize: 12, fontWeight: 650, opacity: valid ? 1 : .5 }}
        onClick={() => { props.submit({ actionName: props.action.name, args: { instrument, side, type, qty, ...(type === 'limit' ? { price } : {}) } }); }}>
        {side === 'buy' ? '买入' : '卖出'} {instrument}
      </button>
      {hasFeed ? (
        <OrderBook t={props.t} levels={feed.levels} loading={feed.loading} priceUnit={props.account.currency ?? ''} instrument={instrument} />
      ) : null}
    </div>
  );
}

function CcxtTicket(props: TicketUiProps): ReactElement {
  /*
   * 市场身份取执行器自带的 `marketType`（`spot` / `linear-usdt` / `prediction`…），
   * 不从 id 里拆。缺席（执行器已不在注册表）时按「市场未知」画最小表单。
   */
  const market = props.executor.marketType;
  const kind = ticketKindOf(market);
  return kind === undefined
    ? <CcxtLooseTicket {...props} market={market} />
    : <CcxtModelTicket {...props} market={market} kind={kind} />;
}

function CcxtPositionCard({ position, account, onAction, readOnly }: PositionCardUiProps): ReactElement {
  const pnl = Number(position.unrealizedPnl);
  const notional = Number(position.notional);
  const equity = account.equity === null ? Number.NaN : Number(account.equity);
  const ratio = Number.isFinite(notional) && Number.isFinite(equity) && equity > 0 ? Math.min(100, (notional / equity) * 100) : undefined;
  return (
    <div data-pos-row data-executor-ui="ccxt" data-executor-ui-slot="position" style={panel}>
      <div style={row}>
        <strong style={strong}>{position.instrument}</strong>
        <span style={sub}>{position.qty}</span>
        <span style={{ ...sub, marginLeft: 'auto' }}>{account.label} · {account.currency ?? '—'}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 4 }}>
        <span><span style={sub}>均价</span><br /><b style={strong}>{position.avg}</b></span>
        <span><span style={sub}>标记</span><br /><b style={strong}>{position.mark ?? '—'}</b></span>
        <span><span style={sub}>市值</span><br /><b style={strong}>{Number.isFinite(notional) ? notional.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—'}</b></span>
        <span><span style={sub}>盈亏</span><br /><b style={{ ...strong, color: pnl < 0 ? '#d92d4a' : '#079b62' }}>{Number.isFinite(pnl) ? `${pnl > 0 ? '+' : ''}${pnl.toFixed(2)}` : '—'}</b></span>
        <span><span style={sub}>占仓</span><br /><b style={strong}>{ratio === undefined ? '—' : `${ratio.toFixed(1)}%`}</b></span>
      </div>
      {readOnly === true ? null : <div style={{ ...row, justifyContent: 'flex-end' }}>
        <button type="button" style={button} data-pos-action="close" onClick={() => { onAction?.({ kind: 'close', position }); }}>平仓</button>
        <button type="button" style={button} data-pos-action="protect" onClick={() => { onAction?.({ kind: 'protect', position }); }}>保护单</button>
      </div>}
    </div>
  );
}

function CcxtOrderCard(props: OrderCardUiProps): ReactElement {
  return <OrderCardFrame {...props} provider="ccxt" venue={{ mark: 'C', accent: '#5b9dff', name: exchangeOf(props.executor.pluginId) }} />;
}

let activeRegistration: (() => void) | undefined;

/** 注册 `ccxt.*` 的全部 venue；kind 由组件按 executor.kind 分派。 */
export function registerCcxtExecutorUi(ctx: { effect?: (fn: () => () => void, label?: string) => void }): void {
  const register = (): (() => void) => {
    if (activeRegistration !== undefined) return activeRegistration;
    const dispose = registerExecutorUi({
      pluginId: 'ccxt.*',
      Ticket: CcxtTicket,
      PositionCard: CcxtPositionCard,
      OrderCard: CcxtOrderCard,
    });
    activeRegistration = () => { activeRegistration = undefined; dispose(); };
    return activeRegistration;
  };
  if (typeof ctx.effect === 'function') { ctx.effect(register, 'ccxt:executor-ui'); return; }
  register();
}
