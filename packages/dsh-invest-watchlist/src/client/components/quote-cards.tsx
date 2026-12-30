import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { QuoteTrendBackdrop } from 'dsh-invest/client';
import type { WatchlistChartTarget, WatchlistQuote } from 'dsh-invest/client/service';
import { instrumentRefKey } from 'dsh-invest/identity';
import { Clock3 } from 'lucide-react';
import { formatPrice, formatSigned, presentationClass, type GridPresentation } from '../grid.ts';
import type { Translate } from '../i18n.ts';
import type { VenueMetaLookup } from '../grouping.ts';
import type { WatchlistStore } from '../store.ts';
import { cardName, type QuoteCard } from '../table-prefs.ts';

interface QuoteCardsProps {
  readonly cards: readonly QuoteCard[];
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
  readonly store: WatchlistStore;
  readonly venues?: VenueMetaLookup;
  readonly presentation: GridPresentation;
  readonly locale: string;
  readonly t: Translate;
  readonly onOpen: (target: WatchlistChartTarget) => void;
}

/** 与表格共用报价流。横滑只更新可见卡片，不受分组、空表或列显隐影响。 */
export function QuoteCards({ cards, quotes, store, venues, presentation, locale, t, onOpen }: QuoteCardsProps): ReactElement | null {
  const strip = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => cards.filter((card) => !card.hidden), [cards]);
  useEffect(() => {
    const root = strip.current;
    if (!root) return;
    const targets = shown.map(({ venue, market, ticker }) => ({ venue, market, ticker }));
    // 用户可以单独卸载数据源。保留卡片和顺序，避免缺失的源拖累空表的报价请求。
    const available = (target: QuoteCard): boolean => !venues || venues.has(target.venue);
    const nodes = Array.from(root.children);
    const visible = new Set<Element>();
    let active = true;
    const observer = typeof IntersectionObserver === 'undefined' ? undefined : new IntersectionObserver((entries) => {
      if (!active) return;
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      store.setQuotesVisible(targets.filter((target, index) => available(target) && visible.has(nodes[index]!)), 'cards');
    }, { root });
    if (observer) nodes.forEach((node) => observer.observe(node));
    else store.setQuotesVisible(targets.filter(available), 'cards');

    // 普通鼠标滚轮也能横移。触控板的横向手势、缩放与两端的页面滚动仍交给浏览器。
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
      const before = root.scrollLeft;
      root.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientWidth : 1);
      if (root.scrollLeft !== before) event.preventDefault();
    };
    root.addEventListener('wheel', wheel, { passive: false });
    return () => {
      active = false;
      root.removeEventListener('wheel', wheel);
      observer?.disconnect();
      store.setQuotesVisible([], 'cards');
    };
  }, [shown, store, venues]);

  if (!shown.length) return null;
  return (
    <div ref={strip} className={`dsh-invest-watchlist-cards${presentationClass(presentation)}`}
      role="group" aria-label={t('tableSettings.cards')} data-testid="quote-cards">
      {shown.map((card) => {
        const key = instrumentRefKey(card);
        const unavailable = venues !== undefined && !venues.has(card.venue);
        const quote = unavailable ? undefined : quotes.get(key);
        const name = cardName(card, t);
        const pct = quote?.pct ?? 0;
        return (
          <button key={key} type="button" className="dsh-invest-watchlist-card"
            data-dir={pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat'} data-ticker={card.ticker}
            title={`${name} · ${card.venue}:${card.ticker}${quote?.stale ? ' · ' + t('status.stale') : ''}`}
            onClick={() => onOpen({ venue: card.venue, market: card.market, ticker: card.ticker, name })}>
            {quote && <QuoteTrendBackdrop quote={quote} />}
            <span className="dsh-invest-watchlist-card-top">
              <span>{name}</span>
              {quote?.stale && <Clock3 size={12} role="img" aria-label={t('status.stale')} />}
            </span>
            <span className="dsh-invest-watchlist-card-bottom">
              {formatPrice(quote?.price, locale)}
              {unavailable ? <small>{t('status.noQuote')}</small>
                : <span>{formatSigned(quote?.pct, locale, '%')}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
