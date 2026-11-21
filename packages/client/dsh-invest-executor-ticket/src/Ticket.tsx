import type { ActionCall } from 'dsh-invest-executor-api';
import { useEffect, useState, type ReactElement } from 'react';
import { createTicketDraft, ticketActionCall, type TicketDraft } from './call.ts';
import type { TicketModel } from './model.ts';
import { validateTicket, type TicketInput } from './validate.ts';
import { OrderBook } from './OrderBook.tsx';

export interface TicketProps {
  readonly model: TicketModel;
  readonly draft: TicketDraft;
  readonly book?: React.ComponentProps<typeof OrderBook>['levels'];
  readonly disabled?: boolean;
  onChange(next: TicketDraft): void;
  onSubmit(call: ActionCall): void;
  readonly newActionId?: () => string;
  readonly loadBook?: (venue: string, instrument: string) => Promise<readonly import('./OrderBook.tsx').OrderBookLevel[]>;
}

const UNIT_LABEL: Readonly<Record<TicketModel['quantityUnit'], string>> = {
  coin: '币', quote: 'USDT', share: '股', lot: '手',
};

export function Ticket(props: TicketProps): ReactElement {
  const { model, draft, disabled, onChange, onSubmit } = props;
  const [loadedBook, setLoadedBook] = useState<readonly import('./OrderBook.tsx').OrderBookLevel[] | undefined>(undefined);
  useEffect(() => {
    if (props.loadBook === undefined || draft.instrument === '') { setLoadedBook(undefined); return; }
    let alive = true;
    void props.loadBook(model.pluginId, draft.instrument).then((levels) => { if (alive) setLoadedBook(levels); }).catch(() => { if (alive) setLoadedBook([]); });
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

  function update(patch: Partial<TicketDraft>): void {
    onChange({ ...draft, ...patch });
  }

  function submit(): void {
    if (submitDisabled) return;
    const actionId = generator?.();
    if (actionId === undefined) return;
    const result = ticketActionCall(model, input, actionId);
    if (result.ok) onSubmit(result.call);
  }

  return (
    <div className="dsh-invest-ticket" data-ticket>
      <form className="dsh-invest-ticket-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <label className="dsh-invest-ticket-field">
          <span>标的</span>
          {model.instruments.length === 0 ? (
            <input data-ticket-instrument value={draft.instrument} placeholder="标的代码（如 BTCUSDT）" onChange={(event) => update({ instrument: event.target.value })} />
          ) : (
            <select data-ticket-instrument value={draft.instrument} onChange={(event) => update({ instrument: event.target.value })}>
              {model.instruments.map((instrument) => (
                <option key={instrument.symbol} value={instrument.symbol}>{instrument.label ?? instrument.symbol}</option>
              ))}
            </select>
          )}
        </label>
        <div className="dsh-invest-ticket-side">
          <button type="button" data-ticket-side-buy aria-pressed={draft.side === 'buy'} onClick={() => update({ side: 'buy' })}>买入</button>
          <button type="button" data-ticket-side-sell aria-pressed={draft.side === 'sell'} onClick={() => update({ side: 'sell' })}>卖出</button>
        </div>
        <label className="dsh-invest-ticket-field">
          <span>类型</span>
          <select data-ticket-type value={draft.type} onChange={(event) => update({ type: event.target.value as TicketDraft['type'] })}>
            {model.orderTypes.map((type) => <option key={type} value={type}>{type === 'limit' ? '限价' : '市价'}</option>)}
          </select>
        </label>
        <label className="dsh-invest-ticket-field">
          <span>数量</span>
          <input data-ticket-qty inputMode="decimal" value={draft.qty} onChange={(event) => update({ qty: event.target.value })} />
          <span data-ticket-unit>{UNIT_LABEL[model.quantityUnit]}</span>
        </label>
        {draft.type === 'limit' ? (
          <label className="dsh-invest-ticket-field">
            <span>价格</span>
            <input data-ticket-price inputMode="decimal" value={draft.price} onChange={(event) => update({ price: event.target.value })} />
            <span>{model.priceUnit}</span>
          </label>
        ) : null}
        <label className="dsh-invest-ticket-field dsh-invest-ticket-toggle">
          <span>止盈止损</span>
          <input data-ticket-tpsl-toggle type="checkbox" checked={draft.tpSlOpen} onChange={(event) => update({ tpSlOpen: event.target.checked })} />
        </label>
        {draft.tpSlOpen ? (
          <>
            <label className="dsh-invest-ticket-field">
              <span>止盈</span>
              <input data-ticket-tp inputMode="decimal" value={draft.takeProfit} onChange={(event) => update({ takeProfit: event.target.value })} />
            </label>
            <label className="dsh-invest-ticket-field">
              <span>止损</span>
              <input data-ticket-sl inputMode="decimal" value={draft.stopLoss} onChange={(event) => update({ stopLoss: event.target.value })} />
            </label>
          </>
        ) : null}
        <div className="dsh-invest-ticket-summary" data-ticket-summary>
          <span>{model.mode === 'live' ? '实盘' : '模拟'} · {model.pluginId} {model.kind}</span>
          {validation.ok ? null : <span data-ticket-error>{{
            'missing-instrument': '请选择标的', 'unsupported-type': '不支持该订单类型', 'bad-qty': '数量格式不对',
            'lot-size': '数量不符合整手规则', 'missing-price': '请输入价格', 'bad-price': '价格无效',
            'price-limit': '价格超出涨跌停', 'bad-tp-sl': '止盈止损价格无效', 'tp-sl-not-supported': '该品种不支持止盈止损',
          }[validation.code] ?? '请检查输入'}</span>}
        </div>
        <button className="dsh-invest-ticket-submit" data-ticket-submit type="submit" disabled={submitDisabled}>下单</button>
      </form>
      {book === undefined ? null : (
        <OrderBook levels={book} priceUnit={model.priceUnit} quantityUnit={UNIT_LABEL[model.quantityUnit]} />
      )}
    </div>
  );
}
