import type { ActionCall } from 'dsh-invest-executor-api';
import { useEffect, useState, type ReactElement } from 'react';
import { createTicketDraft, ticketActionCall, type TicketDraft } from './call.ts';
import type { TicketModel } from './model.ts';
import { validateTicket, type TicketInput } from './validate.ts';
import { OrderBook, type OrderBookLevel } from './OrderBook.tsx';

export interface TicketProps {
  readonly model: TicketModel;
  readonly draft: TicketDraft;
  readonly book?: React.ComponentProps<typeof OrderBook>['levels'];
  readonly disabled?: boolean;
  onChange(next: TicketDraft): void;
  onSubmit(call: ActionCall): void;
  readonly newActionId?: () => string;
  readonly loadBook?: (venue: string, instrument: string) => Promise<readonly OrderBookLevel[]>;
  /** 本会话当前仓位（同标的）；只用于摘要，不参与下单校验。 */
  readonly position?: { readonly qty: string; readonly instrument: string };
  /**
   * 覆盖内置的标的 select：点击标的行时由调用方打开自己的搜索弹窗并返回选中的
   * ticker。返回 undefined 表示取消。缺席时保留原生 select（测试/旧调用方）。
   */
  readonly onPickSymbol?: (current: string) => Promise<string | undefined>;
}

const UNIT_LABEL: Readonly<Record<TicketModel['quantityUnit'], string>> = {
  coin: '币', quote: 'USDT', share: '股', lot: '手',
};

const KIND_LABEL: Readonly<Record<TicketModel['kind'], string>> = {
  perp: '永续', spot: '现货', hk: '港股', ashare: 'A 股',
  stock: '股票', etf: 'ETF', prediction: '预测市场',
};

const ERROR_LABEL: Readonly<Record<string, string>> = {
  'missing-instrument': '请选择标的',
  'unsupported-type': '这个执行器不支持该订单类型',
  'bad-qty': '数量格式不对',
  'lot-size': '数量不符合整手规则',
  'missing-price': '请输入价格',
  'bad-price': '价格无效',
  'price-limit': '价格超出涨跌停',
  'bad-tp-sl': '止盈止损价格无效',
  'tp-sl-not-supported': '该品种不支持止盈止损',
};

function glyphOf(pluginId: string): string {
  return pluginId.slice(0, 1).toUpperCase();
}

function sideWord(kind: TicketModel['kind'], side: 'buy' | 'sell'): string {
  if (kind === 'perp') return side === 'buy' ? '做多' : '做空';
  return side === 'buy' ? '买入' : '卖出';
}

function typeWord(type: 'limit' | 'market'): string {
  return type === 'limit' ? '限价' : '市价';
}

function displayInstrument(symbol: string): string {
  // 目录 ticker 可能带市场键前缀（spot:ETH/BTC、binance:spot:BTC/USDT），显示时只留品种。
  return symbol.replace(/^(?:[a-z][a-z0-9-]*(?::|\.))+/, '');
}

function numeric(value: string): number | undefined {
  if (value === '') return undefined;
  const parsed = Number(value.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function currencyMark(unit: string): string {
  if (unit === 'USDT' || unit === 'USDC' || unit === 'USD') return '$';
  if (unit === 'HKD') return 'HK$';
  if (unit === 'CNY') return '¥';
  return unit;
}

function positionWord(kind: TicketModel['kind'], qty: string): string {
  if (kind !== 'perp') return '持有';
  return Number(qty) < 0 ? '空头' : '多头';
}

/**
 * 数量单位：币本位用标的的 base（BTC/USDT → BTC），股票用手/股，报价单位用计价币。
 * 目录 ticker 可能是 BTC/USDT、BTCUSDT 或带市场前缀，统一只认展示形态。
 */
function unitOf(model: TicketModel, instrument: string): string {
  if (model.quantityUnit === 'share') return '股';
  if (model.quantityUnit === 'lot') return '手';
  if (model.quantityUnit === 'quote') return model.priceUnit;
  const clean = displayInstrument(instrument);
  const slash = clean.indexOf('/');
  if (slash > 0) return clean.slice(0, slash);
  for (const quote of ['USDT', 'USDC', 'BUSD', 'USD', 'HKD', 'CNY']) {
    if (clean.endsWith(quote) && clean.length > quote.length) return clean.slice(0, -quote.length);
  }
  return UNIT_LABEL[model.quantityUnit];
}

export function Ticket(props: TicketProps): ReactElement {
  const { model, draft, disabled, onChange, onSubmit } = props;
  const [loadedBook, setLoadedBook] = useState<readonly OrderBookLevel[] | undefined>(undefined);
  const [touched, setTouched] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (props.loadBook === undefined || draft.instrument === '') { setLoadedBook(undefined); return; }
    let alive = true;
    void props.loadBook(model.pluginId, draft.instrument)
      .then((levels) => { if (alive) setLoadedBook(levels); })
      .catch(() => { if (alive) setLoadedBook([]); });
    return () => { alive = false; };
  }, [draft.instrument, model.pluginId, props.loadBook]);
  const book = loadedBook ?? props.book;
  const input: TicketInput = {
    instrument: draft.instrument,
    side: draft.side,
    type: draft.type,
    qty: draft.qty,
    price: draft.type === 'limit' ? draft.price : undefined,
    ...(draft.tpSlOpen && draft.takeProfit !== '' ? { takeProfit: draft.takeProfit } : {}),
    ...(draft.tpSlOpen && draft.stopLoss !== '' ? { stopLoss: draft.stopLoss } : {}),
  };
  const validation = validateTicket(model, input);
  const generator = props.newActionId ?? (typeof globalThis.crypto?.randomUUID === 'function'
    ? () => globalThis.crypto.randomUUID()
    : undefined);
  const submitDisabled = disabled === true || !validation.ok || generator === undefined;
  const unit = unitOf(model, draft.instrument);
  const orderValue = draft.type === 'limit'
    ? (numeric(draft.qty) !== undefined && numeric(draft.price) !== undefined ? (numeric(draft.qty)! * numeric(draft.price)!) : undefined)
    : undefined;
  const quickPrice = numeric(draft.price);
  const quickEnabled = (model.kind === 'perp' || model.kind === 'spot') && draft.type === 'limit' && quickPrice !== undefined && quickPrice > 0;
  const quickAmounts = [25, 50, 100, 250] as const;
  function applyQuick(amount: number): void {
    if (quickPrice === undefined || quickPrice <= 0) return;
    const raw = model.quantityUnit === 'quote' ? amount : amount / quickPrice;
    const rounded = Math.floor(raw * 1_000_000) / 1_000_000;
    update({ qty: String(rounded) });
  }

  function update(patch: Partial<TicketDraft>): void {
    setTouched(true);
    onChange({ ...draft, ...patch });
  }

  async function pickSymbol(): Promise<void> {
    if (props.onPickSymbol === undefined || picking) return;
    setPicking(true);
    try {
      const next = await props.onPickSymbol(draft.instrument);
      if (next !== undefined && next !== '') update({ instrument: next });
    } finally {
      setPicking(false);
    }
  }

  function submit(): void {
    if (submitDisabled) return;
    const actionId = generator?.();
    if (actionId === undefined) return;
    const result = ticketActionCall(model, input, actionId);
    if (result.ok) onSubmit(result.call);
  }

  return (
    <div className="dsh-invest-ticket" data-ticket data-ticket-kind={model.kind} data-book={book === undefined ? 'none' : 'ready'} data-side={draft.side}>
      <div className="dsh-invest-ticket-layout">
        <form className="dsh-invest-ticket-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div className="dsh-invest-ticket-symbol">
            {props.onPickSymbol === undefined ? (
              <label className="dsh-invest-ticket-symbol-trigger">
                <span className="dsh-invest-ticket-symbol-venue" aria-hidden="true">{glyphOf(model.pluginId)}</span>
                {model.instruments.length === 0 ? (
                  <input
                    className="dsh-invest-ticket-symbol-input"
                    data-ticket-instrument
                    aria-label="标的"
                    value={draft.instrument}
                    placeholder="标的代码，如 BTCUSDT"
                    onChange={(event) => update({ instrument: event.target.value })}
                  />
                ) : (
                  <select
                    className="dsh-invest-ticket-symbol-input"
                    data-ticket-instrument
                    aria-label="标的"
                    value={draft.instrument}
                    onChange={(event) => update({ instrument: event.target.value })}
                  >
                    {model.instruments.map((instrument) => (
                      <option key={instrument.symbol} value={instrument.symbol}>{instrument.label ?? instrument.symbol}</option>
                    ))}
                  </select>
                )}
                {model.instruments.length === 0 ? null : (
                  <svg className="dsh-invest-ticket-symbol-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                )}
              </label>
            ) : (
              <button
                className="dsh-invest-ticket-symbol-trigger dsh-invest-ticket-symbol-picker"
                type="button"
                data-ticket-instrument-picker
                aria-haspopup="dialog"
                aria-busy={picking}
                aria-label={`选择标的：${draft.instrument === '' ? '未选择' : displayInstrument(draft.instrument)}`}
                disabled={picking}
                onClick={() => { void pickSymbol(); }}
              >
                <span className="dsh-invest-ticket-symbol-venue" aria-hidden="true">{glyphOf(model.pluginId)}</span>
                <span className="dsh-invest-ticket-symbol-picked">{draft.instrument === '' ? '选择标的' : displayInstrument(draft.instrument)}</span>
                <svg className="dsh-invest-ticket-symbol-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            )}
            <div className="dsh-invest-ticket-product">
              <span className="dsh-invest-ticket-product-badge">{KIND_LABEL[model.kind]}</span>
              <span>{model.mode === 'live' ? '实盘' : '模拟'} · {model.priceUnit} 结算</span>
              {model.priceLimit === undefined ? null : <span>涨停 {model.priceLimit.up} · 跌停 {model.priceLimit.down}</span>}
            </div>
          </div>
          <div className="dsh-invest-ticket-type" role="group" aria-label="订单类型" data-ticket-type={draft.type}>
            {model.orderTypes.map((type) => (
              <button
                key={type}
                className="dsh-invest-ticket-type-option"
                type="button"
                data-ticket-type-option={type}
                aria-pressed={draft.type === type}
                onClick={() => update({ type })}
              >
                {typeWord(type)}
              </button>
            ))}
          </div>
          <div className="dsh-invest-ticket-side" role="group" aria-label="方向">
            <button className="dsh-invest-ticket-side-buy" type="button" data-ticket-side-buy aria-pressed={draft.side === 'buy'} onClick={() => update({ side: 'buy' })}>
              {sideWord(model.kind, 'buy')}
            </button>
            <button className="dsh-invest-ticket-side-sell" type="button" data-ticket-side-sell aria-pressed={draft.side === 'sell'} onClick={() => update({ side: 'sell' })}>
              {sideWord(model.kind, 'sell')}
            </button>
          </div>
          {draft.type === 'limit' ? (
            <label className="dsh-invest-ticket-price">
              <span className="dsh-invest-ticket-price-label">限价</span>
              <input data-ticket-price inputMode="decimal" value={draft.price} aria-label="价格" onChange={(event) => update({ price: event.target.value })} />
              <span className="dsh-invest-ticket-price-unit">{model.priceUnit}</span>
            </label>
          ) : null}
          <label className="dsh-invest-ticket-size">
            <span className="dsh-invest-ticket-size-top">
              <span className="dsh-invest-ticket-size-label">订单数量</span>
            </span>
            <span className="dsh-invest-ticket-size-input">
              <input data-ticket-qty inputMode="decimal" value={draft.qty} aria-label="订单数量" onChange={(event) => update({ qty: event.target.value })} />
              <span data-ticket-unit>{unit}</span>
            </span>
            <span className="dsh-invest-ticket-size-sub">
              {orderValue === undefined ? null : <span data-ticket-value>≈ {orderValue.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} {model.priceUnit}</span>}
              <span>{model.kind === 'hk' || model.kind === 'ashare' ? `整手 ${model.lotSize} 股` : `最小价格变动 ${model.tickSize} ${model.priceUnit}`}</span>
            </span>
            {quickEnabled ? (
              <span className="dsh-invest-ticket-quick" data-ticket-quick>
                {quickAmounts.map((amount) => (
                  <button key={amount} type="button" onClick={() => applyQuick(amount)}>{currencyMark(model.priceUnit)}{amount}</button>
                ))}
              </span>
            ) : null}
          </label>
          <div className="dsh-invest-ticket-tpsl" data-tpsl>
            <button
              className="dsh-invest-ticket-tpsl-head"
              type="button"
              role="switch"
              data-ticket-tpsl-toggle
              aria-checked={draft.tpSlOpen}
              disabled={!model.supportsTpSl}
              onClick={() => update({ tpSlOpen: !draft.tpSlOpen })}
            >
              <span className="dsh-invest-ticket-tpsl-title">止盈止损</span>
              <span className="dsh-invest-ticket-tpsl-state">{model.supportsTpSl ? (draft.tpSlOpen ? '已开启' : '关闭') : '该品种不支持'}</span>
              <span className="dsh-invest-ticket-switch" aria-hidden="true"><i /></span>
            </button>
            {draft.tpSlOpen && model.supportsTpSl ? (
              <div className="dsh-invest-ticket-tpsl-panel">
                <div className="dsh-invest-ticket-tpsl-note">触发后用市价平仓</div>
                <div className="dsh-invest-ticket-tpsl-fields">
                  <label className="dsh-invest-ticket-tpsl-field">
                    <span>止盈</span>
                    <input data-ticket-tp inputMode="decimal" value={draft.takeProfit} aria-label="止盈价" onChange={(event) => update({ takeProfit: event.target.value })} />
                    <span className="dsh-invest-ticket-tpsl-unit">{model.priceUnit}</span>
                  </label>
                  <label className="dsh-invest-ticket-tpsl-field">
                    <span>止损</span>
                    <input data-ticket-sl inputMode="decimal" value={draft.stopLoss} aria-label="止损价" onChange={(event) => update({ stopLoss: event.target.value })} />
                    <span className="dsh-invest-ticket-tpsl-unit">{model.priceUnit}</span>
                  </label>
                </div>
              </div>
            ) : null}
          </div>
          {model.supportsReduceOnly ? (
            <button
              className="dsh-invest-ticket-option"
              type="button"
              role="switch"
              data-ticket-reduce-only
              aria-checked={draft.reduceOnly}
              onClick={() => update({ reduceOnly: !draft.reduceOnly })}
            >
              <span className="dsh-invest-ticket-option-title">订单选项</span>
              <span className="dsh-invest-ticket-option-key">reduceOnly</span>
              <span className="dsh-invest-ticket-switch" aria-hidden="true"><i /></span>
            </button>
          ) : null}
          <div className="dsh-invest-ticket-footer">
            <div className="dsh-invest-ticket-summary" data-ticket-summary>
              <span className="dsh-invest-ticket-summary-key">订单价值</span>
              <span className="dsh-invest-ticket-summary-value">{draft.type === 'market' ? '按市价成交' : orderValue === undefined ? '—' : `${orderValue.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} ${model.priceUnit}`}</span>
              <span className="dsh-invest-ticket-summary-key">当前仓位</span>
              <span className="dsh-invest-ticket-summary-value" data-ticket-position>
                {props.position === undefined || props.position.instrument !== draft.instrument
                  ? '—'
                  : `${Number.isFinite(Number(props.position.qty)) ? String(Math.abs(Number(props.position.qty))) : props.position.qty} · ${positionWord(model.kind, props.position.qty)}`}
              </span>
              <span className="dsh-invest-ticket-summary-key">执行器</span>
              <span className="dsh-invest-ticket-summary-value">{model.pluginId} · {KIND_LABEL[model.kind]}</span>
              <span className="dsh-invest-ticket-summary-key">模式</span>
              <span className="dsh-invest-ticket-summary-value">{model.mode === 'live' ? '实盘' : '模拟'}</span>
            </div>
            {!validation.ok && touched ? (
              <p className="dsh-invest-ticket-error" data-ticket-error role="status">{ERROR_LABEL[validation.code] ?? '请检查输入'}</p>
            ) : null}
            <button className="dsh-invest-ticket-submit" data-ticket-submit type="submit" disabled={submitDisabled}>
              {model.kind === 'perp'
                ? (draft.side === 'buy' ? '买入 / 做多' : '卖出 / 做空')
                : sideWord(model.kind, draft.side)}
              {draft.instrument === '' ? '' : ` ${displayInstrument(draft.instrument)}`}
            </button>
          </div>
        </form>
        {book === undefined ? null : (
          <OrderBook levels={book} priceUnit={model.priceUnit} quantityUnit={unit} instrument={draft.instrument} />
        )}
      </div>
    </div>
  );
}
