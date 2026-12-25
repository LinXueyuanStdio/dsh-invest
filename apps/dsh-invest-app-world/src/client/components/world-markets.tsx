import { ArrowDownUp, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import type { MarketBook, MarketQuote } from '../markets.ts';
import type { Translate } from '../i18n.ts';
import { directionOf } from '../format.ts';

export function Movement({ quote }: { readonly quote: MarketQuote }) {
  return <span className={`dsh-invest-world-change is-${directionOf(quote.delta)}`}>{quote.movement}</span>;
}

export function WorldMarkets({ book, active, onSelect, t }: {
  readonly book: MarketBook;
  readonly active?: string;
  readonly onSelect: (quote: MarketQuote) => void;
  readonly t: Translate;
}) {
  const [sort, setSort] = useState<'default' | 'desc' | 'asc'>('default');
  const rows = book.rows.filter(row => row.country !== null || book.kind === 'fx');
  const fixing = book.kind === 'fx' ? rows[0] : undefined;
  const commodities = book.kind === 'indices' ? book.rows.filter(row => !row.country) : [];
  const rising = rows.filter(row => row.delta !== null && row.delta > 0).length;
  const falling = rows.filter(row => row.delta !== null && row.delta < 0).length;
  if (sort !== 'default') rows.sort((a, b) => {
    if (a.delta === null || b.delta === null) return Number(a.delta === null) - Number(b.delta === null);
    return (a.delta - b.delta) * (sort === 'asc' ? 1 : -1);
  });

  return (
    <section className="dsh-invest-world-markets" data-testid="world-markets" data-market={book.kind}>
      <div className="dsh-invest-world-market-head">
        <h2 className="dsh-invest-world-panel-heading">{t(`markets.${book.kind}Title`)}</h2>
        <button type="button" className="dsh-invest-world-icon-button" aria-label={t('markets.refresh')} title={t('markets.refresh')} onClick={book.retry}>
          <RefreshCw size={14} aria-hidden="true" />
        </button>
      </div>
      {book.rows.length === 0 ? (
        <div role="status" className="dsh-invest-world-side-status">
          {book.loading ? t('common.loading') : t(book.kind === 'fx' ? 'markets.noFx' : 'markets.noIndices')}
        </div>
      ) : (
        <>
          <p className="dsh-invest-world-panel-sub">{t(`markets.${book.kind}Note`)}</p>
          {fixing && <small className="dsh-invest-world-fixing">
            {fixing.stale ? t('globe.stale') + ' · ' : ''}{fixing.source} {fixing.time}
          </small>}
          {book.failed && !fixing ? <p role="status" className="dsh-invest-world-panel-sub">{t('markets.partial')}</p> : null}
          {commodities.length > 0 ? (
            <div className="dsh-invest-world-commodities">
              {commodities.map(row => (
                <div key={row.id}>
                  <span>{row.name} · USD</span>
                  <strong>{row.price}</strong> <Movement quote={row} />
                  <small>{row.stale ? t('globe.stale') + ' · ' : ''}{row.source} {row.time}</small>
                </div>
              ))}
            </div>
          ) : null}
          <div className="dsh-invest-world-market-breadth">
            <span className="dsh-invest-world-change is-up"><TrendingUp size={14} />{t('table.rising')} {rising}</span>
            <span className="dsh-invest-world-change is-down"><TrendingDown size={14} />{t('table.falling')} {falling}</span>
            <button type="button" className="dsh-invest-world-text-button" data-testid="world-market-sort"
              onClick={() => setSort(sort === 'default' ? 'desc' : sort === 'desc' ? 'asc' : 'default')}>
              {t('table.change')} {sort === 'default' ? <ArrowDownUp size={12} /> : sort === 'desc' ? '↓' : '↑'}
            </button>
          </div>
          {rows.map(row => (
            <button key={row.id} type="button" className="dsh-invest-world-market-row"
              data-testid={`world-market-${row.id}`} aria-pressed={active === row.id}
              disabled={!row.country} onClick={() => onSelect(row)}>
              <span>{row.name}</span>
              <strong>{row.price}</strong>
              <Movement quote={row} />
              {fixing ? (row.description && <small>{row.description}</small>) : (
                <small>{row.stale ? t('globe.stale') + ' · ' : ''}{row.source} {row.time}</small>
              )}
            </button>
          ))}
        </>
      )}
    </section>
  );
}
