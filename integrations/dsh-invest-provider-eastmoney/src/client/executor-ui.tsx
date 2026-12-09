/**
 * 东方财富 A 股 / ETF 的 executor UI。
 *
 * venue 是 `eastmoney.sh.etf` / `eastmoney.sz.stock` 这种前缀，kind 是 etf/stock；
 * 两者都不在通用 Ticket 的品种表里，所以表单由 provider 自己拥有。
 *
 * @module dsh-invest-provider-eastmoney/client/executor-ui
 */

import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { InstrumentDetailButton, MarketRail, OrderCardFrame, PositionCardFrame, registerExecutorUi, useOrderBookFeed, useTickerFeed, type OrderCardUiProps, type PositionCardUiProps, type TicketUiProps } from 'dsh-invest-executor-ui';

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

function marketOf(pluginId: string): string {
  if (pluginId.includes('.sh.')) return '沪市';
  if (pluginId.includes('.sz.')) return '深市';
  return 'A 股';
}

function EastmoneyHeader({ props }: { props: TicketUiProps }): ReactElement {
  return (
    <div style={row}>
      <span style={{ width: 18, height: 18, display: 'grid', placeItems: 'center', borderRadius: 5, background: 'color-mix(in srgb, #d95c5c 14%, transparent)', color: '#b03d3d', fontSize: 9, fontWeight: 700 }} aria-hidden="true">东</span>
      <strong style={strong}>{props.account.label}</strong>
      <span style={sub}>{marketOf(props.executor.pluginId)} · {props.executor.kind === 'etf' ? 'ETF' : '股票'} · T+1</span>
      <span style={{ ...sub, marginLeft: 'auto' }}>{props.account.equity === null ? '尚未读到权益' : `${props.account.equity} ${props.account.currency ?? 'CNY'}`}</span>
    </div>
  );
}

function EastmoneyTicket(props: TicketUiProps): ReactElement {
  const first = props.instruments[0]?.symbol ?? '';
  const [instrument, setInstrument] = useState(props.seed?.instrument ?? first);
  useEffect(() => { props.onInstrumentChange?.(instrument); }, [instrument, props.onInstrumentChange]);
  const [side, setSide] = useState<'buy' | 'sell'>(props.seed?.side ?? 'buy');
  const [type, setType] = useState<'limit' | 'market'>(props.seed?.type ?? 'limit');
  const [qty, setQty] = useState(props.seed?.qty ?? '');
  const [price, setPrice] = useState(props.seed?.price ?? '');
  const book = useOrderBookFeed({
    venue: props.action.pluginId,
    instrument,
    market: props.executor.marketType,
    ...(props.book === undefined ? {} : { book: props.book }),
    ...(props.loadBook === undefined ? {} : { loadBook: props.loadBook }),
    ...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook }),
  });
  const ticker = useTickerFeed({
    venue: props.action.pluginId,
    instrument,
    market: props.executor.marketType,
    ...(props.subscribeTicker === undefined ? {} : { subscribeTicker: props.subscribeTicker }),
  });
  const lot = props.action.capabilities?.lotSize ?? 100;
  const qtyNumber = Number(qty);
  const priceNumber = Number(price);
  const lotOk = Number.isFinite(qtyNumber) && qtyNumber > 0 && qtyNumber % lot === 0;
  const priceOk = type === 'market' || (Number.isFinite(priceNumber) && priceNumber > 0);
  const valid = instrument !== '' && lotOk && priceOk;
  const fee = props.action.capabilities?.feeSchedule;
  const notional = Number.isFinite(qtyNumber) && Number.isFinite(priceNumber) && type === 'limit'
    ? qtyNumber * priceNumber
    : undefined;
  const commission = fee === undefined || notional === undefined
    ? undefined
    : Math.max(fee.commissionMin, notional * (fee.commissionBps / 10_000))
      + notional * ((fee.transferBps ?? 0) / 10_000)
      + (side === 'sell' && (fee.stampDutyOnSellOnly ?? true) ? notional * ((fee.stampDutyBps ?? 0) / 10_000) : 0);
  const available = props.account.availableCash ?? props.account.cash;
  const sellable = props.position?.sellable;
  const t1 = props.action.capabilities?.settlementDays === 1;
  const limitPct = props.action.capabilities?.priceLimitPct;
  return (
    <div data-ticket data-executor-ui="eastmoney" data-executor-ui-slot="ticket" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(176px, 210px)', alignItems: 'start', gap: 10 }}>
      <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
      <EastmoneyHeader props={props} />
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
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
        {(['buy', 'sell'] as const).map((value) => (
          <button key={value} type="button" aria-pressed={side === value}
            style={{ ...button, height: 28, color: side === value ? (value === 'buy' ? 'var(--dsh-invest-up, #d92d4a)' : 'var(--dsh-invest-down, #079b62)') : undefined, background: side === value ? 'color-mix(in srgb, currentColor 9%, transparent)' : undefined }}
            onClick={() => setSide(value)}>
            {value === 'buy' ? '买入' : '卖出'}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {(['limit', 'market'] as const).map((value) => (
          <button key={value} type="button" aria-pressed={type === value}
            style={{ ...button, background: type === value ? 'var(--dsw-alias-bg-layer-3, #eef3f9)' : undefined }}
            onClick={() => setType(value)}>
            {value === 'limit' ? '限价' : '市价'}
          </button>
        ))}
        <span style={{ ...sub, marginLeft: 'auto' }}>整手 {lot} 股{t1 ? ' · T+1' : ''}{limitPct === undefined ? '' : ` · 涨跌停 ±${String(limitPct.up)}%`}</span>
      </div>
      <label style={field}><span style={sub}>数量</span><input style={input} value={qty} inputMode="decimal" aria-label="数量" onChange={(event) => setQty(event.target.value)} /><span style={sub}>股</span></label>
      {type === 'limit' ? <label style={field}><span style={sub}>价格</span><input style={input} value={price} inputMode="decimal" aria-label="价格" onChange={(event) => setPrice(event.target.value)} /><span style={sub}>CNY</span></label> : null}
      {valid ? null : <p style={{ ...sub, color: '#d92d4a' }}>请填写整手数量{type === 'limit' ? '和有效价格' : ''}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 10px', padding: '2px 0' }}>
        <span style={sub}>委托金额</span><span style={{ ...sub, textAlign: 'right', color: 'var(--dsw-alias-label-secondary, #5d6b7e)' }}>{notional === undefined ? '—' : `¥${notional.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}</span>
        <span style={sub}>佣金</span><span style={{ ...sub, textAlign: 'right', color: 'var(--dsw-alias-label-secondary, #5d6b7e)' }}>{commission === undefined ? '—' : `¥${commission.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}</span>
        <span style={sub}>可用</span><span style={{ ...sub, textAlign: 'right', color: 'var(--dsw-alias-label-secondary, #5d6b7e)' }}>{available === undefined ? '—' : `¥${Number(available).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}</span>
        <span style={sub}>可卖</span><span style={{ ...sub, textAlign: 'right', color: 'var(--dsw-alias-label-secondary, #5d6b7e)' }}>{sellable === undefined ? '—' : `${sellable} 股${t1 ? ' · T+1' : ''}`}</span>
      </div>
      <button type="button" disabled={!valid} style={{ height: 34, border: 0, borderRadius: 8, background: side === 'buy' ? 'var(--dsh-invest-up, #d92d4a)' : 'var(--dsh-invest-down, #0a9b62)', color: '#fff', fontSize: 12, fontWeight: 650, opacity: valid ? 1 : .5 }}
        onClick={() => { props.submit({ actionName: props.action.name, args: { instrument, side, type, qty, ...(type === 'limit' ? { price } : {}) } }); }}>
        {side === 'buy' ? '买入' : '卖出'} {instrument}
      </button>
      </div>
      <MarketRail t={props.t} levels={book.levels} {...(ticker === undefined ? {} : { ticker })} loading={book.loading} priceUnit="CNY" quantityUnit="股" instrument={instrument} />
    </div>
  );
}

function EastmoneyPositionCard(props: PositionCardUiProps): ReactElement {
  return <PositionCardFrame {...props} provider="eastmoney" quantityUnit="shares" canProtect={false} venue={{ mark: '东', accent: '#d95c5c', name: '东方财富' }} />;
}

function EastmoneyOrderCard(props: OrderCardUiProps): ReactElement {
  return <OrderCardFrame {...props} provider="eastmoney" quantityUnit="shares" venue={{ mark: '东', accent: '#d95c5c', name: '东方财富' }} />;
}

let activeRegistration: (() => void) | undefined;

/** 注册 `eastmoney.*` 的 ETF / 股票 executor UI。 */
export function registerEastmoneyExecutorUi(ctx: { effect?: (fn: () => () => void, label?: string) => void }): void {
  const register = (): (() => void) => {
    if (activeRegistration !== undefined) return activeRegistration;
    const dispose = registerExecutorUi({
      pluginId: 'eastmoney.*',
      Ticket: EastmoneyTicket,
      PositionCard: EastmoneyPositionCard,
      OrderCard: EastmoneyOrderCard,
    });
    activeRegistration = () => { activeRegistration = undefined; dispose(); };
    return activeRegistration;
  };
  if (typeof ctx.effect === 'function') { ctx.effect(register, 'eastmoney:executor-ui'); return; }
  register();
}
