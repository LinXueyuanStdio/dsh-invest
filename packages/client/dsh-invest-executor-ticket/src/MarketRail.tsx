import type { ReactElement } from 'react';
import { LOCAL_TRANSLATE, numberLocale, type Translate } from './i18n.ts';
import { OrderBook, type OrderBookLevel } from './OrderBook.tsx';

/** 票据右侧的最新价/买卖一/涨跌幅；与 provider 的 `TicketTicker` 同形。 */
export interface TicketTicker {
  readonly last?: number;
  readonly bid?: number;
  readonly ask?: number;
  readonly changePct?: number;
}

export interface MarketRailProps {
  readonly t?: Translate;
  readonly levels: readonly OrderBookLevel[];
  readonly ticker?: TicketTicker;
  readonly loading?: boolean;
  readonly priceUnit: string;
  readonly quantityUnit?: string;
  readonly instrument?: string;
  readonly product?: ReactElement;
  readonly quoteInHeader?: boolean;
  readonly onPickPrice?: (price: string) => void;
}

function finite(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

function bestOf(levels: readonly OrderBookLevel[], side: 'bid' | 'ask'): number | undefined {
  let best: number | undefined;
  for (const level of levels) {
    if (level.side !== side) continue;
    const price = finite(Number(level.price.replaceAll(',', '')));
    if (price === undefined || price <= 0) continue;
    if (side === 'bid') best = best === undefined ? price : Math.max(best, price);
    else best = best === undefined ? price : Math.min(best, price);
  }
  return best;
}

function priceText(value: number | undefined, locale: string): string {
  if (value === undefined) return '—';
  return value.toLocaleString(locale, Math.abs(value) < 1e-6 ? { maximumSignificantDigits: 8 } : { maximumFractionDigits: 8 });
}

/** 行情卡只保留价格、涨跌幅与交易规则。没有最新成交时明确标为参考价。 */
export function TicketQuote({
  t = LOCAL_TRANSLATE, levels, ticker, product,
}: Pick<MarketRailProps, 't' | 'levels' | 'ticker' | 'product'>): ReactElement {
  const locale = numberLocale(t);
  const bid = finite(ticker?.bid) ?? bestOf(levels, 'bid');
  const ask = finite(ticker?.ask) ?? bestOf(levels, 'ask');
  const mid = bid !== undefined && ask !== undefined ? (bid + ask) / 2 : ask ?? bid;
  const last = ticker?.last && ticker.last > 0 ? finite(ticker.last) : undefined;
  const change = finite(ticker?.changePct);
  const tone = change === undefined || change === 0 ? 'flat' : change > 0 ? 'up' : 'down';
  return (
    <div className="dsh-invest-ticket-ticker" data-ticket-ticker>
      {last === undefined && mid === undefined && change === undefined ? null : (
        <div className="dsh-invest-ticket-ticker-head">
          <span>{last === undefined && mid !== undefined ? t('executor.ticket.referencePrice') : t('executor.ticket.ticker.last')}</span>
          <b data-ticket-ticker-last>{priceText(last ?? mid, locale)}</b>
          {change === undefined ? null : (
            <b data-tone={tone} data-ticket-ticker-change>{change > 0 ? '+' : ''}{change.toFixed(2)}%</b>
          )}
        </div>
      )}
      {product}
    </div>
  );
}

export function MarketRail(props: MarketRailProps): ReactElement {
  const { t = LOCAL_TRANSLATE, levels, loading = false, priceUnit, quantityUnit, instrument, onPickPrice } = props;
  return (
    <div className="dsh-invest-ticket-market-rail" data-ticket-market-rail>
      {props.quoteInHeader ? null : <TicketQuote {...props} />}
      <OrderBook
        t={t} levels={levels} priceUnit={priceUnit} loading={loading}
        {...(props.ticker === undefined ? {} : { ticker: props.ticker })}
        {...(quantityUnit === undefined ? {} : { quantityUnit })}
        {...(instrument === undefined ? {} : { instrument })}
        {...(onPickPrice === undefined ? {} : { onPickPrice })}
      />
    </div>
  );
}
