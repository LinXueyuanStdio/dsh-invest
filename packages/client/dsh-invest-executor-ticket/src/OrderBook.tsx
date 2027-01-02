import { decimalText } from './order-form.ts';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { LOCAL_TRANSLATE, numberLocale, type Translate } from './i18n.ts';

export interface OrderBookLevel {
  readonly timestamp?: number;
  readonly price: string;
  readonly qty: string;
  readonly side: 'bid' | 'ask';
}

export interface OrderBookProps {
  readonly t?: Translate;
  readonly levels: readonly OrderBookLevel[];
  readonly priceUnit: string;
  readonly quantityUnit?: string;
  readonly instrument?: string;
  readonly ticker?: { readonly last?: number; readonly changePct?: number };
  readonly maxLevels?: number;
  readonly onPickPrice?: (price: string) => void;
  /**
   * 首帧还没到。空档位 + 这个标记时画「正在读取」，不是「暂无盘口」——
   * 后者会让用户以为这个标的没有行情，而实际只是还没收到第一帧。
   */
  readonly loading?: boolean;
}

/** 数字原地更新：值变化时只短暂高亮，不重新挂载、不做透明度淡入。 */
function TickedText({ value, className, price, qty }: { readonly value: string; readonly className: string; readonly price?: boolean; readonly qty?: boolean }): ReactElement {
  const previous = useRef(value);
  const [tick, setTick] = useState(false);
  useEffect(() => {
    if (previous.current === value) return undefined;
    previous.current = value;
    setTick(true);
    const timer = setTimeout(() => setTick(false), 280);
    return () => clearTimeout(timer);
  }, [value]);
  return (
    <span className={className} data-ob-price={price === true ? '' : undefined} data-ob-qty={qty === true ? '' : undefined} data-tick={tick ? '' : undefined}>
      {value}
    </span>
  );
}

/** 只把价格列变成按钮，数量与价差仍是只读行情。 */
export function OrderBookPrice({ t = LOCAL_TRANSLATE, value, price, onPickPrice, children }: {
  readonly t?: Translate;
  readonly value: string;
  readonly price: string;
  readonly onPickPrice?: (price: string) => void;
  readonly children: ReactElement;
}): ReactElement {
  const raw = price.replaceAll(',', '').trim();
  const amount = Number(raw);
  if (onPickPrice === undefined || !Number.isFinite(amount) || amount <= 0) return children;
  const label = t('executor.book.usePrice', { price: value });
  return (
    <button type="button" className="dsh-invest-ticket-ob-pick" data-ob-pick={raw}
      title={label} aria-label={label} onClick={() => onPickPrice(/[eE]/.test(raw) ? decimalText(amount) : raw)}>
      {children}
    </button>
  );
}

function numeric(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** 目录 ticker 可能带市场前缀；盘口标题只留品种。 */
function displayInstrument(symbol: string | undefined): string {
  return symbol === undefined ? '' : symbol.replace(/^(?:[a-z][a-z0-9-]*(?::|\.))+/, '');
}

function bookTitle(priceUnit: string, instrument: string | undefined): string {
  const symbol = displayInstrument(instrument);
  return symbol === '' ? priceUnit : `${symbol} · ${priceUnit}`;
}

export function OrderBook({ t = LOCAL_TRANSLATE, levels, priceUnit, quantityUnit, instrument, ticker, maxLevels = 5, loading = false, onPickPrice }: OrderBookProps): ReactElement {
  if (levels.length === 0) {
    return (
      <div className="dsh-invest-ticket-book" data-ticket-book role="group" aria-label={t('executor.book.title')}>
        <div className="dsh-invest-ticket-book-head"><b>{t('executor.book.title')}</b><span>{bookTitle(priceUnit, instrument)}</span></div>
        {loading ? (
          <div className="dsh-invest-ticket-book-empty" data-ob-loading role="status" aria-live="polite">
            <span>{t('executor.book.loading')}</span>
          </div>
        ) : (
          <div className="dsh-invest-ticket-book-empty" data-ob-empty>
            <b>{t('executor.book.emptyTitle')}</b>
            <span>{t('executor.book.emptyBody')}</span>
          </div>
        )}
      </div>
    );
  }
  /*
   * 契约是买一→买五 / 卖一→卖五（`DepthSnapshot`），但票据不能假设调用方照办：
   * 按价格重排成显示顺序 —— 买盘最优在上，卖盘最优在下、贴着中间价。原来直接按
   * 原始顺序切片、把最后一档当卖一，卖一就成了第五档，价差与中间价全错。
   */
  const byPrice = (left: OrderBookLevel, right: OrderBookLevel): number => (numeric(left.price) ?? 0) - (numeric(right.price) ?? 0);
  const asks = levels.filter((level) => level.side === 'ask').sort(byPrice).slice(0, maxLevels).reverse();
  const bids = levels.filter((level) => level.side === 'bid').sort((left, right) => byPrice(right, left)).slice(0, maxLevels);
  const maxQty = (rows: readonly OrderBookLevel[]): number => rows.reduce((max, level) => Math.max(max, numeric(level.qty) ?? 0), 0);
  const askMax = maxQty(asks);
  const bidMax = maxQty(bids);
  const row = (level: OrderBookLevel, index: number, sideMax: number) => {
    const qty = numeric(level.qty);
    const value = formatNumber(level.price);
    const width = sideMax > 0 && qty !== undefined ? Math.max(2, Math.min(100, (qty / sideMax) * 100)) : 0;
    return (
      // 行按位置而不是价格做 key：价格/数量变化时同一根柱子留在原地，宽度用 CSS 过渡衔接；
      // 值本身再用自己的 key 触发一次淡入，避免数字硬跳。
      <div key={`${level.side}-${index}`} className="dsh-invest-ticket-ob-row" data-ob-row data-side={level.side}>
        <i className={`dsh-invest-ticket-ob-depth dsh-invest-ticket-ob-depth-${level.side === 'ask' ? 'ask' : 'bid'}`} style={{ width: `${width}%` }} aria-hidden="true" />
        <OrderBookPrice t={t} value={value} price={level.price} {...(onPickPrice === undefined ? {} : { onPickPrice })}>
          <TickedText className="dsh-invest-ticket-ob-price" price value={value} />
        </OrderBookPrice>
        <TickedText className="dsh-invest-ticket-ob-qty" qty value={level.qty} />
      </div>
    );
  };
  const bestAsk = numeric(asks[asks.length - 1]?.price ?? '');
  const bestBid = numeric(bids[0]?.price ?? '');
  const askTotal = asks.reduce((sum, level) => sum + (numeric(level.qty) ?? 0), 0);
  const bidTotal = bids.reduce((sum, level) => sum + (numeric(level.qty) ?? 0), 0);
  const sideTotal = askTotal + bidTotal;
  const bidShare = sideTotal > 0 ? Math.round((bidTotal / sideTotal) * 100) : undefined;
  const decimals = Math.min(20, levels.reduce((max, level) => {
    const text = /[eE]/.test(level.price) ? decimalText(Number(level.price)) : level.price;
    const fraction = text.split('.')[1];
    return Math.max(max, fraction === undefined ? 0 : fraction.length);
  }, 0));
  const spread = bestAsk !== undefined && bestBid !== undefined ? (bestAsk - bestBid).toFixed(decimals) : undefined;
  const mid = bestAsk !== undefined && bestBid !== undefined ? (bestAsk + bestBid) / 2 : undefined;
  const last = ticker?.last !== undefined && Number.isFinite(ticker.last) && ticker.last > 0 ? ticker.last : undefined;
  const change = last === undefined ? 0 : ticker?.changePct ?? 0;
  const current = last ?? mid ?? bestAsk ?? bestBid;
  const spreadPct = spread !== undefined && mid !== undefined && mid > 0
    ? `${((Number(spread) / mid) * 100).toFixed(3)}%`
    : undefined;
  // 价格用统一的小数位与千分位；整数深度也补一位小数，避免盘口像一串序号。
  const priceDigits = Math.max(1, decimals);
  const currentText = current === undefined ? '—' : current.toLocaleString(numberLocale(t), {
    minimumFractionDigits: priceDigits, maximumFractionDigits: Math.max(priceDigits, 8),
  });
  const formatNumber = (value: string): string => {
    const parsed = numeric(value);
    return parsed === undefined
      ? value
      : parsed.toLocaleString(numberLocale(t), { minimumFractionDigits: priceDigits, maximumFractionDigits: priceDigits });
  };
  return (
    <div className="dsh-invest-ticket-book" data-ticket-book role="group" aria-label={t('executor.book.title')}>
      <div className="dsh-invest-ticket-book-head">
        <b>{t('executor.book.title')}</b>
        <span>{bookTitle(priceUnit, instrument)}</span>
      </div>
      <div className="dsh-invest-ticket-ob-cols"><span>{t('executor.book.price')}</span><span>{t('executor.book.qty')}{quantityUnit === undefined ? '' : ` (${quantityUnit})`}</span></div>
      <div className="dsh-invest-ticket-ob-asks" data-ob-asks>{asks.map((level, index) => row(level, index, askMax))}</div>
      <div className="dsh-invest-ticket-ob-mid" data-ob-mid>
        <span className="dsh-invest-ticket-ob-current" data-tone={change > 0 ? 'up' : change < 0 ? 'down' : 'flat'}>
          <small>{last === undefined ? t('executor.ticket.referencePrice') : t('executor.ticket.ticker.last')}</small>
          <OrderBookPrice t={t} value={currentText} price={last === undefined ? '' : decimalText(last)}
            {...(onPickPrice && { onPickPrice })}>
            <TickedText className="dsh-invest-ticket-ob-mid-price" value={currentText} />
          </OrderBookPrice>
        </span>
        <TickedText className="dsh-invest-ticket-ob-mid-spread" value={spread === undefined ? t('executor.book.spreadNone') : spreadPct === undefined ? t('executor.book.spread', { spread: formatNumber(spread) }) : t('executor.book.spreadPct', { spread: formatNumber(spread), pct: spreadPct })} />
      </div>
      <div className="dsh-invest-ticket-ob-bids" data-ob-bids>{bids.map((level, index) => row(level, index, bidMax))}</div>
      {bidShare === undefined ? null : (
        <div className="dsh-invest-ticket-ob-foot" data-ob-foot>
          <span>{t('executor.book.bid', { pct: bidShare })}</span>
          <span>{t('executor.book.ask', { pct: 100 - bidShare })}</span>
          <div className="dsh-invest-ticket-ob-foot-bar" aria-hidden="true">
            <i style={{ width: `${bidShare}%` }} />
            <b />
          </div>
        </div>
      )}
    </div>
  );
}
