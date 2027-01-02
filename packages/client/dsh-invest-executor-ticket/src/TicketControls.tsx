import type { OrderForm, OrderFormEntry } from 'dsh-invest-executor-api';
import { useEffect, useState } from 'react';
import { numberLocale, type Translate } from './i18n.ts';
import { OrderBookPrice } from './OrderBook.tsx';
import { executorText, priceAtTick, type OrderFormDraft } from './order-form.ts';
import type { OrderFormTicketProps } from './OrderFormTicket.tsx';

type Subscribe<T> = (venue: string, instrument: string, market: string, push: (value: T) => void) => () => void;

export interface TicketFeatures {
  /** YES 单边簿、按结果交易的份额、仅盯市的模拟份额。 */
  readonly prediction?: 'yes' | 'outcome' | 'mark';
  readonly subscribeMarkPrice?: Subscribe<{ readonly markPrice: number }>;
  readonly subscribeFundingRate?: Subscribe<{ readonly fundingRate: number }>;
}

interface Controls {
  readonly t: Translate;
  readonly draft: OrderFormDraft;
  update(patch: Partial<OrderFormDraft>): void;
}

export function ExecutionOptions({ t, draft, entry, update }: Controls & { entry: OrderFormEntry }) {
  const tifs = entry.fields.includes('timeInForce') ? entry.timeInForces : undefined;
  const sessions = entry.fields.includes('session') ? entry.sessions : undefined;
  const switches = entry.fields.filter(field => field === 'postOnly' || field === 'reduceOnly');
  return (
    <>
      {sessions?.length === 2 ? (
        <div className="dsh-invest-ticket-segments" data-ticket-session role="group" aria-label={t('executor.ticket.session')}>
          {sessions.map(option => (
            <button type="button" key={option.value} value={option.value} aria-pressed={draft.session === option.value}
              onClick={() => update({ session: option.value })}>{executorText(option.label, t.locale ?? 'zh')}</button>
          ))}
        </div>
      ) : sessions && sessions.length > 2 ? (
        <label className="dsh-invest-ticket-choice">
          <span>{t('executor.ticket.session')}</span>
          <select data-ticket-session value={draft.session} onChange={event => update({ session: event.target.value })}>
            {sessions.map(option => <option key={option.value} value={option.value}>{executorText(option.label, t.locale ?? 'zh')}</option>)}
          </select>
        </label>
      ) : null}
      {tifs && tifs.length > 1 ? (
        <label className="dsh-invest-ticket-choice">
          <span>{t('executor.ticket.timeInForce')}</span>
          <select data-ticket-tif value={draft.timeInForce}
            onChange={event => update({ timeInForce: event.target.value as OrderFormDraft['timeInForce'] })}>
            {tifs.map(value => {
              const label = t(`executor.ticket.tif.${value}`);
              const prefix = (entry.requiredTimeInForce || value === 'GTD') && label !== value ? value + ' · ' : '';
              return <option key={value} value={value}>{prefix}{label}</option>;
            })}
          </select>
        </label>
      ) : null}
      {draft.timeInForce === 'GTD' && tifs?.includes('GTD') ? (
        <label className="dsh-invest-ticket-choice">
          <span>{t('executor.ticket.expiryLocal')}</span>
          <input data-ticket-expiry type="datetime-local" step="1" value={draft.expiryLocal ?? ''}
            onChange={event => update({ expiryLocal: event.target.value })} />
          {entry.minExpirySeconds ? <small>{t('executor.ticket.minExpiry', { seconds: entry.minExpirySeconds })}</small> : null}
        </label>
      ) : null}
      {switches.length ? (
        <div className="dsh-invest-ticket-switches">
          {switches.map(field => {
            const required = entry.requiredTimeInForce?.[field];
            const mismatch = required !== undefined && draft.timeInForce !== required;
            return (
              <button key={field} className="dsh-invest-ticket-option" type="button" role="switch"
                disabled={mismatch && !draft[field]} aria-invalid={mismatch && draft[field] ? true : undefined}
                data-ticket-post-only={field === 'postOnly' ? '' : undefined}
                data-ticket-reduce-only={field === 'reduceOnly' ? '' : undefined}
                aria-checked={draft[field]} onClick={() => update({ [field]: !draft[field] })}>
                <span className="dsh-invest-ticket-option-title">{t(field === 'postOnly' ? 'executor.ticket.postOnly' : 'executor.ticket.reduceOnly')}
                  {required ? <small>{required}</small> : null}
                </span>
                <span className="dsh-invest-ticket-switch" aria-hidden="true"><i /></span>
              </button>
            );
          })}
        </div>
      ) : null}
    </>
  );
}

function useFact<T>(subscribe: Subscribe<T> | undefined, venue: string, instrument: string, market?: string) {
  const [fact, setFact] = useState<T>();
  useEffect(() => {
    setFact(undefined);
    if (!subscribe || !market || !instrument) return;
    let active = true;
    let off: () => void;
    try {
      off = subscribe(venue, instrument, market, value => { if (active) setFact(value); });
    } catch {
      // Optional streams are not available for every contract.
      return;
    }
    return () => { active = false; off(); };
  }, [subscribe, venue, instrument, market]);
  return fact;
}

export function ContractFacts({ t, source, instrument, update, onPickPrice }: Omit<Controls, 'draft'> & {
  source: OrderFormTicketProps; instrument: string; onPickPrice?: (value: string) => void;
}) {
  const { form, draft, executor, subscribeMarkPrice, subscribeFundingRate } = source;
  const { pluginId, marketType } = executor;
  const mark = useFact(form.feeds?.includes('markPrice') ? subscribeMarkPrice : undefined, pluginId, instrument, marketType)?.markPrice;
  const markText = mark?.toLocaleString(numberLocale(t), { maximumFractionDigits: 8 }) ?? '—';
  const funding = useFact(form.feeds?.includes('fundingRate') ? subscribeFundingRate : undefined, pluginId, instrument, marketType)?.fundingRate;
  const range = form.leverage;
  const presets = range ? [...new Set([range.min, 2, 5, 10, 20])].filter(x => x >= range.min && x <= range.max
    && (range.step <= 0 || Number.isInteger((x - range.min) / range.step))).slice(0, 4) : [];
  return (
    <div className="dsh-invest-ticket-contract">
      {range && <label>
        <span>{t('executor.ticket.leverage')}</span>
        <small>{range.min}–{range.max}×</small>
        <input data-ticket-leverage inputMode="decimal" aria-label={t('executor.ticket.leverage')}
          value={draft.leverage} onChange={event => update({ leverage: event.target.value })} />×
      </label>}
      {presets.length > 1 ? (
        <div className="dsh-invest-ticket-segments" role="group" aria-label={t('executor.ticket.leverage')}>
          {presets.map(value => <button type="button" key={value} data-ticket-multiple={value}
            aria-pressed={Number(draft.leverage) === value} onClick={() => update({ leverage: String(value) })}>{value}×</button>)}
        </div>
      ) : null}
      {mark !== undefined && Number.isFinite(mark) && mark > 0 ? (
        <div><span>{t('executor.ticket.mark')}</span>
          <OrderBookPrice t={t} value={markText} price={priceAtTick(mark, form.price.tick)} {...(onPickPrice && { onPickPrice })}>
            <b data-ticket-mark>{markText}</b>
          </OrderBookPrice>
        </div>
      ) : null}
      {funding !== undefined && Number.isFinite(funding) ? (
        <div><span>{t('executor.ticket.funding')}</span><b data-ticket-funding>{(funding * 100).toFixed(4)}%</b></div>
      ) : null}
    </div>
  );
}

type Leg = 'takeProfitPrice' | 'stopLossPrice' | 'stopLossLimitPrice';

export function LinkedOrders({ t, form, draft, legs, update }: Controls & { form: OrderForm; legs: Leg[] }) {
  const [stop, setStop] = useState(false);
  const one = draft.type === 'oto';
  const showStop = draft.stopLossPrice !== '' || draft.stopLossLimitPrice !== '' || (!draft.takeProfitPrice && stop);
  const choose = (next: boolean) => {
    if (next === showStop) return;
    setStop(next);
    update({ takeProfitPrice: '', stopLossPrice: '', stopLossLimitPrice: '' });
  };
  return (
    <div className="dsh-invest-ticket-legs" data-ticket-legs={draft.type}>
      <strong>{t(one ? 'executor.ticket.link.one' : draft.type === 'oco' ? 'executor.ticket.link.cancel' : 'executor.ticket.link.pair')}</strong>
      {one ? (
        <div className="dsh-invest-ticket-segments">
          <button type="button" aria-pressed={!showStop} onClick={() => choose(false)}>{t('executor.ticket.takeProfit')}</button>
          <button type="button" aria-pressed={showStop} onClick={() => choose(true)}>{t('executor.ticket.stopLoss')}</button>
        </div>
      ) : null}
      {legs.map(field => {
        if (one && (field === 'takeProfitPrice') === showStop) return null;
        const name = t(`executor.ticket.${field}`);
        return (
          <label key={field} className="dsh-invest-ticket-price" data-leg={field}>
            <span className="dsh-invest-ticket-price-label">{name}</span>
            <input data-ticket-leg-price={field} inputMode="decimal" value={draft[field]} aria-label={name}
              placeholder={field === 'stopLossLimitPrice' ? t('executor.ticket.optional') : undefined}
              onChange={event => update({ [field]: event.target.value })} />
            <span className="dsh-invest-ticket-price-unit">{form.currency}</span>
          </label>
        );
      })}
    </div>
  );
}

interface PredictionProps {
  t: Translate;
  mode: NonNullable<TicketFeatures['prediction']>;
  outcome?: string;
  price?: number;
  qty?: number;
  side: OrderFormDraft['side'];
  paper: boolean;
  currency: string;
}

export function PredictionSummary({ t, mode, outcome, price, qty, side, paper, currency }: PredictionProps) {
  const valid = price !== undefined && price > 0 && price <= 1;
  const percent = (n: number) => n.toLocaleString(numberLocale(t), { style: 'percent', maximumFractionDigits: 2 });
  const scenario = mode !== 'mark' && !paper && side === 'buy' && valid && qty !== undefined && qty > 0
    ? ((1 - price) * qty).toLocaleString(numberLocale(t), { maximumFractionDigits: 4 }) : undefined;
  return (
    <div className="dsh-invest-ticket-outcome" data-ticket-outcome>
      <div><span>{mode === 'yes' ? 'YES' : outcome || t('executor.ticket.implied')}</span>
        <b>{valid ? percent(price) : '—'}</b>
        {mode === 'yes' && valid ? <span>NO {percent(1 - price)}</span> : null}
      </div>
      {valid ? <div className="dsh-invest-ticket-probability" aria-hidden="true"><i style={{ width: `${price * 100}%` }} /></div> : null}
      {mode === 'yes' && !paper && side === 'sell' ? <small>{t('executor.ticket.sellYes')}</small> : null}
      {scenario === undefined ? null : <small>{t('executor.ticket.ifPaid', { value: scenario, currency })}</small>}
      {paper ? <small>{t('executor.ticket.markOnly')}</small> : null}
    </div>
  );
}
