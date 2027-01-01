/**
 * 下单票据与标的详情共用的加密盘口。行情与选价回调由消费页提供。
 *
 * @module dsh-invest-executor-ticket/CryptoOrderBook
 */

import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { OrderBookPrice, type OrderBookLevel } from './OrderBook.tsx';
import { LOCAL_TRANSLATE, numberLocale, type Translate } from './i18n.ts';
import { decimalText, priceAtTick } from './order-form.ts';

export interface CryptoOrderBookProps {
  readonly t?: Translate;
  readonly levels: readonly OrderBookLevel[];
  readonly priceUnit: string;
  readonly instrument: string;
  readonly loading?: boolean;
  readonly rateLabel?: string;
  readonly countdownLabel?: string;
  readonly showMark: boolean;
  readonly tick?: number;
  readonly onPickPrice?: (price: string, source: 'book' | 'last' | 'mark') => void;
  readonly last?: number;
  readonly lastTone?: 'up' | 'down' | 'flat';
  readonly mark?: number;
  readonly funding?: { readonly fundingRate: number; readonly nextFundingTime?: number };
  readonly testIds?: {
    readonly row?: (side: Side, level: number) => string;
    readonly head?: string;
    readonly mid?: string;
    readonly bestBid?: string;
    readonly bestAsk?: string;
    readonly last?: string;
    readonly mark?: string;
  };
}

type Side = 'bid' | 'ask';

interface Row {
  readonly price: number;
  readonly qty: number;
  readonly side: Side;
}

function numeric(value: string | number | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function priceDigitsOf(levels: readonly OrderBookLevel[]): number {
  let digits = 0;
  for (const level of levels) {
    const price = /[eE]/.test(level.price) ? decimalText(Number(level.price)) : level.price;
    const fraction = price.split('.')[1];
    digits = Math.max(digits, fraction === undefined ? 0 : fraction.length);
  }
  return Math.max(0, Math.min(8, digits));
}

function stepsOf(digits: number): number[] {
  const base = 10 ** -digits;
  return [base, base * 10, base * 100].filter((value, index, all) => all.indexOf(value) === index);
}

function formatPrice(value: number, digits: number, locale: string | undefined): string {
  return value.toLocaleString(locale, { minimumFractionDigits: Math.min(8, digits), maximumFractionDigits: Math.min(8, digits) });
}

function formatQty(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(2)}K`;
  if (value >= 1) return value.toFixed(2).replace(/\.?0+$/u, '');
  return value.toPrecision(3).replace(/0+$/u, '').replace(/\.$/u, '');
}

function formatRate(rate: number): string {
  return `${(rate * 100).toFixed(5)}%`;
}

function formatCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00:00';
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
}

function aggregate(levels: readonly OrderBookLevel[], step: number): Row[] {
  const buckets = new Map<string, Row>();
  for (const level of levels) {
    const price = numeric(level.price);
    const qty = numeric(level.qty);
    if (price === undefined || qty === undefined || qty <= 0) continue;
    const rounded = Math.round(price / step) * step;
    const key = `${level.side}:${rounded}`;
    const current = buckets.get(key);
    if (current === undefined) buckets.set(key, { price: rounded, qty, side: level.side });
    else buckets.set(key, { ...current, qty: current.qty + qty });
  }
  return [...buckets.values()];
}

export function CryptoOrderBook(props: CryptoOrderBookProps): ReactElement {
  const { t = LOCAL_TRANSLATE, levels, priceUnit, instrument, loading, testIds } = props;
  const digits = useMemo(() => priceDigitsOf(levels), [levels]);
  const steps = useMemo(() => stepsOf(digits), [digits]);
  const [step, setStep] = useState<number>(() => steps[0] ?? 0.1);
  const [showDepth, setShowDepth] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setStep(steps[0] ?? 0.1);
  }, [instrument, steps]);

  useEffect(() => {
    if (props.funding?.nextFundingTime === undefined) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => { setNow(Date.now()); }, 1_000);
    return () => { clearInterval(timer); };
  }, [props.funding?.nextFundingTime]);

  const rows = useMemo(() => aggregate(levels, step), [levels, step]);
  const asks = rows.filter((row) => row.side === 'ask').sort((left, right) => left.price - right.price).slice(0, 8).reverse();
  const bids = rows.filter((row) => row.side === 'bid').sort((left, right) => right.price - left.price).slice(0, 8);
  const valueOf = (row: Row): number => row.qty * row.price;
  const askMax = asks.reduce((max, row) => Math.max(max, valueOf(row)), 0);
  const bidMax = bids.reduce((max, row) => Math.max(max, valueOf(row)), 0);
  const askTotal = asks.reduce((sum, row) => sum + valueOf(row), 0);
  const bidTotal = bids.reduce((sum, row) => sum + valueOf(row), 0);
  const total = askTotal + bidTotal;
  const bidShare = total > 0 ? Math.round((bidTotal / total) * 100) : undefined;
  const locale = numberLocale(t);
  const stepDigits = Math.max(0, Math.min(8, -Math.floor(Math.log10(step))));
  const last = props.last;
  // 盘口中价只用于委托估算，不能冒充最新成交。无盘口时仍显示独立报价。
  const quoteDigits = props.tick ? (decimalText(props.tick).split('.')[1]?.length ?? 0)
    : levels.length ? digits : Math.min(8, Math.max(
      String(last).split('.')[1]?.length ?? 0, String(props.mark).split('.')[1]?.length ?? 0,
    ));
  const tone = props.lastTone ?? 'flat';

  function quote(source: 'last' | 'mark', amount: number | undefined): ReactElement {
    const price = amount === undefined ? '' : priceAtTick(amount, props.tick);
    const value = amount === undefined ? '—' : formatPrice(amount, quoteDigits, locale);
    const label = t(source === 'last' ? 'executor.ticket.ticker.last' : 'executor.book.mark');
    return (
      <OrderBookPrice t={t} price={price} value={label + ' ' + value}
        {...(props.onPickPrice && { onPickPrice: (next: string) => props.onPickPrice?.(next, source) })}>
        {source === 'last'
          ? <b data-testid={testIds?.last} title={label} data-tone={last === undefined ? 'flat' : tone}>{value}</b>
          : <span data-testid={testIds?.mark} className="dsh-invest-ticket-crypto-book-mark" title={label}>{label} {value}</span>}
      </OrderBookPrice>
    );
  }

  const row = (entry: Row, sideMax: number, level: number): ReactElement => {
    const value = formatPrice(entry.price, stepDigits, locale);
    const width = sideMax > 0 ? Math.max(2, Math.min(100, (valueOf(entry) / sideMax) * 100)) : 0;
    return (
      <div key={`${entry.side}:${entry.price}`} className="dsh-invest-ticket-crypto-book-row" data-book-row data-testid={testIds?.row?.(entry.side, level)} data-side={entry.side}>
        {showDepth ? <i className="dsh-invest-ticket-crypto-book-depth" data-side={entry.side} style={{ width: `${width}%` }} aria-hidden="true" /> : null}
        <OrderBookPrice
          value={value} price={entry.price.toFixed(stepDigits)}
          t={t}
          {...(props.onPickPrice === undefined ? {} : { onPickPrice: (price: string) => props.onPickPrice?.(price, 'book') })}
        >
          <span className="dsh-invest-ticket-crypto-book-price" data-ob-price data-testid={level === 1 ? (entry.side === 'ask' ? testIds?.bestAsk : testIds?.bestBid) : undefined} data-side={entry.side}>{value}</span>
        </OrderBookPrice>
        <span className="dsh-invest-ticket-crypto-book-qty">{formatQty(valueOf(entry))}</span>
      </div>
    );
  };

  return (
    <div className="dsh-invest-ticket-crypto-book" data-crypto-book>
      {props.rateLabel === undefined ? null : (
        <div className="dsh-invest-ticket-crypto-book-funding">
          <span>{props.rateLabel} / {props.countdownLabel}</span>
          <b>{props.funding === undefined ? '—' : formatRate(props.funding.fundingRate)} / {props.funding?.nextFundingTime === undefined ? '—' : formatCountdown(props.funding.nextFundingTime - now)}</b>
        </div>
      )}
      <div className="dsh-invest-ticket-crypto-book-head" data-testid={testIds?.head}>
        <span>{t('executor.book.price')}{priceUnit && <small>({priceUnit})</small>}</span>
        <span>{t('executor.ticket.amount')}{priceUnit && <small>({priceUnit})</small>}</span>
      </div>
      {loading && levels.length === 0 ? (
        <div className="dsh-invest-ticket-crypto-book-empty" data-ob-loading>
          {t('executor.book.loading')}
        </div>
      ) : levels.length === 0 ? (
        <div className="dsh-invest-ticket-crypto-book-empty" data-ob-empty>
          {t('executor.book.emptyTitle')}
        </div>
      ) : (
        <div className="dsh-invest-ticket-crypto-book-asks" data-ob-asks>{asks.map((entry, index) => row(entry, askMax, asks.length - index))}</div>
      )}
      <div className="dsh-invest-ticket-crypto-book-mid" data-ob-mid data-testid={testIds?.mid}>
        {quote('last', last)}
        {props.showMark ? quote('mark', props.mark) : null}
      </div>
      {levels.length > 0 ? (
        <div className="dsh-invest-ticket-crypto-book-bids" data-ob-bids>{bids.map((entry, index) => row(entry, bidMax, index + 1))}</div>
      ) : null}
      {bidShare === undefined ? null : (
        <div className="dsh-invest-ticket-crypto-book-ratio" data-book-ratio>
          <span data-side="bid">{`${String(bidShare)}%`}</span>
          <div className="dsh-invest-ticket-crypto-book-ratio-bar" aria-hidden="true">
            <i style={{ width: `${bidShare}%` }} />
            <b />
          </div>
          <span data-side="ask">{`${String(100 - bidShare)}%`}</span>
        </div>
      )}
      <div className="dsh-invest-ticket-crypto-book-foot">
        <label className="dsh-invest-ticket-crypto-book-step">
          <select
            value={String(step)}
            aria-label={t('executor.book.aggregation')}
            data-ticket-aggregation
            onChange={(event) => { setStep(Number(event.target.value)); }}
          >
            {steps.map((value) => <option key={value} value={value}>{String(value)}</option>)}
          </select>
        </label>
        <button
          className="dsh-invest-ticket-crypto-book-depth-toggle"
          type="button"
          data-ticket-depth-toggle
          aria-pressed={showDepth}
          aria-label={t('executor.book.depth')}
          title={t('executor.book.depth')}
          onClick={() => { setShowDepth((current) => !current); }}
        >
          <i data-side="ask" /><b data-side="bid" />
        </button>
      </div>
    </div>
  );
}
