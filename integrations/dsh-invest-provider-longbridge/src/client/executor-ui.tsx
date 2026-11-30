/**
 * 长桥的 executor UI 参考实现（港股）。
 *
 * 与 Binance 不同，长桥的执行器 kind 是 `stock`，通用 Ticket 的
 * `createTicketModel` 没有这个品种；正好用插件契约自己的 model/表单。
 * 表单只产出 `order.place` 的 intent，提交仍由 session-ui 统一完成。
 *
 * @module dsh-invest-provider-longbridge/client/executor-ui
 */

import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import {
  InstrumentDetailButton,
  OrderBook,
  OrderCardFrame,
  registerExecutorUi,
  useOrderBookFeed,
  type OrderCardUiProps,
  type PositionCardUiProps,
  type TicketUiProps,
} from 'dsh-invest-executor-ui';

const PLUGIN_ID = 'longbridge';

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
const field: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, minWidth: 0,
  padding: '5px 8px', border: '1px solid var(--dsw-alias-border-l2, #dde5ee)', borderRadius: 7,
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

function LongbridgeHeader({ account }: { account: TicketUiProps['account'] }): ReactElement {
  return (
    <div style={row}>
      <span style={{ width: 18, height: 18, display: 'grid', placeItems: 'center', borderRadius: 5, background: 'color-mix(in srgb, #e08a3c 14%, transparent)', color: '#a45f1f', fontSize: 9, fontWeight: 700 }} aria-hidden="true">L</span>
      <strong style={strong}>{account.label}</strong>
      <span style={sub}>港股 · T+0</span>
      <span style={{ ...sub, marginLeft: 'auto' }}>{account.equity === null ? '尚未读到权益' : `${account.equity} ${account.currency ?? 'HKD'}`}</span>
    </div>
  );
}

function LongbridgeTicket(props: TicketUiProps): ReactElement {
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
  const lot = props.action.capabilities?.lotSize ?? 100;
  const qtyNumber = Number(qty);
  const priceNumber = Number(price);
  const lotOk = Number.isFinite(qtyNumber) && qtyNumber > 0 && qtyNumber % lot === 0;
  const priceOk = type === 'market' || (Number.isFinite(priceNumber) && priceNumber > 0);
  const valid = instrument !== '' && lotOk && priceOk;
  const submit = (): void => {
    if (!valid) return;
    props.submit({
      actionName: props.action.name,
      args: {
        instrument,
        side,
        type,
        qty,
        ...(type === 'limit' ? { price } : {}),
      },
    });
  };
  return (
    <div data-ticket data-executor-ui="longbridge" data-executor-ui-slot="ticket" style={{ display: 'grid', gap: 6 }}>
      <LongbridgeHeader account={props.account} />
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 6 }}>
        <label style={{ ...field, flex: 1, minWidth: 0 }}>
          <span style={sub}>标的</span>
            {props.instruments.length === 0 ? (
            <input style={input} value={instrument} placeholder="700.HK" onChange={(event) => setInstrument(event.target.value)} aria-label="标的" />
          ) : (
            <select style={input} value={instrument} onChange={(event) => setInstrument(event.target.value)} aria-label="标的">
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
          <button key={value} type="button" data-longbridge-side={value} aria-pressed={side === value}
            style={{ ...button, height: 28, color: side === value ? (value === 'buy' ? '#079b62' : '#d92d4a') : undefined, background: side === value ? 'color-mix(in srgb, currentColor 9%, transparent)' : undefined }}
            onClick={() => setSide(value)}>
            {value === 'buy' ? '买入' : '卖出'}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {(['limit', 'market'] as const).map((value) => (
          <button key={value} type="button" data-longbridge-type={value} aria-pressed={type === value}
            style={{ ...button, background: type === value ? 'var(--dsw-alias-bg-layer-3, #eef3f9)' : undefined }}
            onClick={() => setType(value)}>
            {value === 'limit' ? '限价' : '市价'}
          </button>
        ))}
        <span style={{ ...sub, marginLeft: 'auto' }}>整手 {lot} 股</span>
      </div>
      <label style={field}>
        <span style={sub}>数量</span>
        <input style={input} value={qty} inputMode="decimal" aria-label="数量" onChange={(event) => setQty(event.target.value)} />
        <span style={sub}>股</span>
      </label>
      {type === 'limit' ? (
        <label style={field}>
          <span style={sub}>价格</span>
          <input style={input} value={price} inputMode="decimal" aria-label="价格" onChange={(event) => setPrice(event.target.value)} />
          <span style={sub}>HKD</span>
        </label>
      ) : null}
      {valid ? null : <p style={{ ...sub, color: '#d92d4a' }} data-longbridge-error>请填写整手数量{type === 'limit' ? '和有效价格' : ''}</p>}
      <button type="button" data-longbridge-submit disabled={!valid} onClick={submit}
        style={{ height: 34, border: 0, borderRadius: 8, background: side === 'buy' ? '#0a9b62' : '#d92d4a', color: '#fff', fontSize: 12, fontWeight: 650, opacity: valid ? 1 : .5 }}>
        {side === 'buy' ? '买入' : '卖出'} {instrument}
      </button>
      <OrderBook t={props.t} levels={book.levels} loading={book.loading} priceUnit="HKD" quantityUnit="股" instrument={instrument} />
    </div>
  );
}

function LongbridgePositionCard({ position, account, onAction, readOnly }: PositionCardUiProps): ReactElement {
  const pnl = Number(position.unrealizedPnl);
  const notional = Number(position.notional);
  const equity = account.equity === null ? Number.NaN : Number(account.equity);
  const ratio = Number.isFinite(notional) && Number.isFinite(equity) && equity > 0 ? Math.min(100, (notional / equity) * 100) : undefined;
  return (
    <div data-pos-row data-executor-ui="longbridge" data-executor-ui-slot="position" style={panel}>
      <div style={row}>
        <strong style={strong}>{position.instrument}</strong>
        <span style={sub}>{position.qty} 股</span>
        <span style={{ ...sub, marginLeft: 'auto' }}>{account.label} · {account.currency ?? 'HKD'}</span>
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

function LongbridgeOrderCard(props: OrderCardUiProps): ReactElement {
  return <OrderCardFrame {...props} provider="longbridge" venue={{ mark: 'L', accent: '#e08a3c', name: '长桥' }} />;
}

/** 注册长桥的 stock（以及界面上常用的 hk 别名）三件套。 */
let activeRegistration: (() => void) | undefined;

export function registerLongbridgeExecutorUi(ctx: { effect?: (fn: () => () => void, label?: string) => void }): void {
  const register = (): (() => void) => {
    if (activeRegistration !== undefined) return activeRegistration;
    const disposers = ['stock', 'hk'].map((kind) => registerExecutorUi({
      pluginId: PLUGIN_ID, kind,
      Ticket: LongbridgeTicket,
      PositionCard: LongbridgePositionCard,
      OrderCard: LongbridgeOrderCard,
    }));
    activeRegistration = () => {
      activeRegistration = undefined;
      for (const dispose of disposers) dispose();
    };
    return activeRegistration;
  };
  if (typeof ctx.effect === 'function') {
    ctx.effect(register, 'longbridge:executor-ui');
    return;
  }
  register();
}
