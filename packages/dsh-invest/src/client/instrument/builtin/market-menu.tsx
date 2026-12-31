import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Menu, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives';
import { isAssetClass } from '../../../shared/market/ids.ts';
import type { WatchlistQuote } from '../../../shared/watchlist.ts';
import { hostVenueInfo } from '../../chart/host-provider.ts';
import { marketIdentityIn } from '../../chart/venue-market.ts';
import {
  cachedQuote, entryFromIndexRow, rememberQuote, SymbolVenueRow, type SymbolSearchEntry,
} from '../../components/symbol-search-panel.tsx';
import { formatMarketPrice, formatPrice } from '../../detail-format.ts';
import { quoteSparkUri } from '../../spark.ts';
import { createSymbolCatalogApi, loadSymbolQuotes } from '../../symbol-catalog.ts';
import { sameDetailTarget } from '../target.ts';
import type { DetailContext, InstrumentDetailTarget } from '../types.ts';

const PAGE_SIZE = 8;

interface MenuProps {
  ctx: DetailContext;
  venue: string;
  t: (key: string) => string;
}

/** 只在菜单展开期间持有分页和报价请求。切换标的、隐藏详情都会卸载整组行。 */
function MarketRows({ ctx, venue, t, close }: MenuProps & { close: () => void }): ReactElement {
  const { ticker, market } = ctx.target;
  const [entries, setEntries] = useState<SymbolSearchEntry[]>([]);
  const [quotes, setQuotes] = useState(new Map<string, WatchlistQuote>());
  const [status, setStatus] = useState<'loading' | 'more' | 'done' | 'error'>('loading');
  const load = useRef<() => void>(() => {});
  const more = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const member = { venue, ticker, ...(market ? { market } : {}) };
    const seen = new Map<string, SymbolSearchEntry>();
    let offset = 0;
    let loading = false;
    async function next(): Promise<void> {
      if (loading || signal.aborted) return;
      loading = true;
      setStatus('loading');
      try {
        const api = createSymbolCatalogApi({ member, signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) });
        const [page, sources] = await Promise.all([api.catalogSearch('', PAGE_SIZE, offset), api.sources()]);
        if (signal.aborted) return;
        if (!page.ok) {
          setStatus('error');
          return;
        }
        const byId = new Map(sources.map((source) => [source.id, source]));
        const missing: SymbolSearchEntry[] = [];
        for (const row of page.rows) {
          const source = byId.get(row.venue);
          if (!source) continue;
          const entry = entryFromIndexRow(row, source, ctx.locale);
          if (seen.has(entry.key)) continue;
          seen.set(entry.key, entry);
          if (!cachedQuote(entry.key)) missing.push(entry);
        }
        offset += page.rows.length;
        setEntries([...seen.values()]);
        setStatus(page.rows.length && offset < page.total ? 'more' : 'done');
        // 报价慢时仍可选择；下一页只补新行，前一页迟到的报价按结构键合并。
        if (missing.length) {
          const quoteSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
          void loadSymbolQuotes(missing, { signal: quoteSignal }).then((batch) => {
            if (quoteSignal.aborted || !batch.size) return;
            for (const [key, quote] of batch) rememberQuote(key, quote);
            setQuotes((prev) => new Map([...prev, ...batch]));
          });
        }
      } catch {
        if (!signal.aborted) setStatus('error');
      } finally {
        loading = false;
      }
    }
    load.current = () => { void next(); };
    load.current();
    return () => { controller.abort(); };
  }, [venue, ticker, market, ctx.locale]);

  useEffect(() => {
    if (status !== 'more' || !more.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((items) => {
      if (items.some((item) => item.isIntersecting)) load.current();
    });
    observer.observe(more.current);
    return () => observer.disconnect();
  }, [status, entries.length]);

  const current = entries.find((row) => row.venue === venue && row.ticker === ticker
    && (!market || market === row.market));
  return (
    <>
      {entries.map((row) => {
        const identity = marketIdentityIn(hostVenueInfo(row.venue), row.market);
        const label = identity?.display?.[ctx.locale === 'zh' ? 'zh' : 'en'] ?? row.market;
        const assetClass = row.sourceAssetClass ?? row.type;
        const selected = row === current;
        return (
          <MenuItemButton key={row.key} current={selected} onSelect={() => {
            close();
            if (selected) return;
            const target: InstrumentDetailTarget = {
              venue: row.venue, ticker: row.ticker, name: row.name ?? row.ticker,
              ...(row.market ? { market: row.market } : {}),
              ...(identity ? { family: identity.family } : {}),
              ...(isAssetClass(assetClass) ? { assetClass } : {}),
            };
            const symbols = ctx.symbols.some((item) => sameDetailTarget(item, target))
              ? ctx.symbols
              : ctx.symbols.map((item) => sameDetailTarget(item, ctx.target) ? target : item);
            ctx.openSymbol(target, symbols);
          }}>
            <span className="dsh-invest-instrument-market-row">
              <Check size={14} aria-hidden="true" style={{ visibility: selected ? 'visible' : 'hidden' }} />
              <SymbolVenueRow title={row.ticker} currency={row.quote}
                venueLabel={label ? `${row.venueLabel} · ${label}` : row.venueLabel}
                quote={quotes.get(row.key) ?? cachedQuote(row.key)} sparkFor={quoteSparkUri}
                priceText={assetClass === 'crypto' ? formatMarketPrice : formatPrice} />
            </span>
          </MenuItemButton>
        );
      })}
      {status === 'loading' && <span className="dsh-invest-instrument-market-status" role="status">{t('detail.marketsLoading')}</span>}
      {status === 'done' && entries.length === (current ? 1 : 0) &&
        <span className="dsh-invest-instrument-market-status" role="status">{t('detail.marketsEmpty')}</span>}
      {status === 'error' && <MenuItemButton onSelect={() => load.current()}>{t('detail.marketsFailed')}</MenuItemButton>}
      {status === 'more' && <MenuItemButton onSelect={() => load.current()}><span ref={more}>{t('detail.marketsMore')}</span></MenuItemButton>}
    </>
  );
}

export function MarketMenu({ name, anchorRef, ...props }: MenuProps & {
  name: string;
  anchorRef: RefObject<HTMLElement | null>;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Menu open={open} portal autoFocus anchorRef={anchorRef} onClose={close} className="dsh-invest-instrument-name"
      listClassName="dsh-invest-instrument-markets"
      anchor={
        <button type="button" className="dsh-invest-instrument-market-trigger"
          aria-haspopup="menu" aria-expanded={open} title={name}
          aria-label={`${name} · ${props.t('detail.switchMarket')}`}
          onClick={() => setOpen(!open)}>
          <span>{name}</span><ChevronDown size={14} aria-hidden="true" />
        </button>
      }>
      {open && <MarketRows {...props} close={close} />}
    </Menu>
  );
}
