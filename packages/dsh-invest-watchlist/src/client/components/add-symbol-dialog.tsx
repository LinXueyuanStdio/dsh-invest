/**
 * 「添加标的」多选弹窗。
 *
 * 版式参考 `docs/watchlist/screenshots/add.png`:顶部搜索、资产类别 tab、左侧
 * 结果列表、右侧市场(venue)多选、底部键盘提示与添加按钮。标的目录来自
 * Binance `exchangeInfo` 真实市场列表;行情/走势仍走核心 `/watchlist/quotes`。
 *
 * @module dsh-invest-watchlist/client/components/add-symbol-dialog
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { WatchlistQuote } from 'dsh-invest/client/service';
import type { WatchlistApi, WatchlistScopeKind } from '../api.ts';
import type { Translate } from '../i18n.ts';
import { formatPrice, sparkDataUri } from '../grid.ts';
import { CRYPTO_ICON_SVG } from '../crypto-icons.ts';
import { manualInstrumentOf } from '../manual.ts';

/** 一个可添加的标的。 */
interface CatalogSymbol {
  readonly ticker: string;
  readonly base: string;
  readonly quote: string;
}

/** 一个可添加的市场。 */
interface VenueRow {
  readonly instrumentId: string;
  readonly venue: string;
  readonly mode: 'spot' | 'perp';
  readonly ticker: string;
}

/** 弹窗入参。 */
export interface AddSymbolDialogProps {
  readonly t: Translate;
  readonly api: WatchlistApi;
  readonly scope: WatchlistScopeKind;
  readonly groupId?: string;
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
  readonly watchlistIds: ReadonlySet<string>;
  readonly existingIds: ReadonlySet<string>;
  readonly onAdd: (items: ReadonlyArray<{ instrumentId: string; groupId: string }>) => Promise<boolean>;
  readonly onClose: () => void;
}

const FULL_NAMES: Readonly<Record<string, string>> = {
  BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', BNB: 'BNB', XRP: 'XRP',
  DOGE: 'Dogecoin', ADA: 'Cardano', AVAX: 'Avalanche', LINK: 'Chainlink',
  DOT: 'Polkadot', LTC: 'Litecoin', BCH: 'Bitcoin Cash', TRX: 'TRON',
  TON: 'Toncoin', SHIB: 'Shiba Inu', SUI: 'Sui', APT: 'Aptos',
  ARB: 'Arbitrum', OP: 'Optimism', MATIC: 'Polygon',
};

const MAJORS = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX']);

/** 网络失败时的最小真实目录(代码本身仍是真实市场代码)。 */
const FALLBACK: readonly CatalogSymbol[] = [
  ['BTCUSDT', 'BTC', 'USDT'], ['ETHUSDT', 'ETH', 'USDT'], ['SOLUSDT', 'SOL', 'USDT'],
  ['BNBUSDT', 'BNB', 'USDT'], ['XRPUSDT', 'XRP', 'USDT'], ['DOGEUSDT', 'DOGE', 'USDT'],
  ['ADAUSDT', 'ADA', 'USDT'], ['AVAXUSDT', 'AVAX', 'USDT'], ['LINKUSDT', 'LINK', 'USDT'],
  ['DOTUSDT', 'DOT', 'USDT'],
].map(([ticker, base, quote]) => ({ ticker: ticker!, base: base!, quote: quote! }));

/** 一个标的的全部市场(只在能确定映射时才给多个 venue)。 */
function venuesOf(symbol: CatalogSymbol): VenueRow[] {
  const rows: VenueRow[] = [{
    instrumentId: `binance:${symbol.ticker}`,
    venue: 'BINANCE',
    mode: 'spot',
    ticker: symbol.ticker,
  }];
  if (symbol.quote === 'USDT' && MAJORS.has(symbol.base)) {
    rows.push({
      instrumentId: `coinbase:${symbol.base}-USD`,
      venue: 'COINBASE',
      mode: 'spot',
      ticker: `${symbol.base}-USD`,
    });
    rows.push({
      instrumentId: `hyperliquid:${symbol.base}`,
      venue: 'HYPERLIQUID',
      mode: 'perp',
      ticker: symbol.base,
    });
  }
  return rows;
}

/** 资产图标(真实 logo 资源未随包分发时的稳定替代)。 */
function AssetMark({ base, size = 28 }: { base: string; size?: number }): ReactElement {
  const logo = CRYPTO_ICON_SVG[base.toUpperCase()];
  if (logo !== undefined) {
    return (
      <span
        className="dsh-invest-watchlist-asset-icon is-logo"
        style={{ width: size, height: size }}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: logo }}
      />
    );
  }
  const glyph = (() => {
    if (base === 'BTC') {
      return <svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#f7931a" /><text x="16" y="23" textAnchor="middle" fill="#fff" fontSize="19" fontWeight="700">₿</text></svg>;
    }
    if (base === 'ETH') {
      return <svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#627eea" /><polygon points="16,5 24,16 16,20 8,16" fill="#fff" opacity="0.95" /><polygon points="16,20 24,16 16,27" fill="#fff" opacity="0.6" /></svg>;
    }
    if (base === 'SOL') {
      return <svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#12121a" /><path d="M9 20.5h15l-3.5 3H5.5z" fill="#14f195" /><path d="M9 14.5h15L20.5 17.5h-15z" fill="#9945ff" /><path d="M9 8.5h15L20.5 11.5h-15z" fill="#14f195" /></svg>;
    }
    if (base === 'BNB') {
      return <svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#f3ba2f" /><path d="M16 7l3 3-3 3-3-3zm-6 6l3 3-3 3-3-3zm12 0l3 3-3 3-3-3zm-6 6l3 3-3 3-3-3z" fill="#fff" /></svg>;
    }
    if (base === 'XRP') {
      return <svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#23292f" /><path d="M10 10l12 12M22 10L10 22" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" /></svg>;
    }
    return base.slice(0, 1);
  })();
  return (
    <span
      className={`dsh-invest-watchlist-asset-icon is-add-icon asset-${base.toLowerCase()}`}
      style={{ width: size, height: size, fontSize: size * 0.48 }}
      aria-hidden="true"
    >
      {glyph}
    </span>
  );
}

/** 一行迷你走势。 */
function Spark({ quote }: { quote?: WatchlistQuote }): ReactElement {
  const uri = sparkDataUri(quote?.spark, (quote?.pct ?? 0) >= 0, { width: 96 });
  return (
    <span
      className="dsh-invest-watchlist-add-spark"
      style={uri === undefined ? undefined : { backgroundImage: uri }}
      aria-hidden="true"
    />
  );
}

/** 多选添加弹窗。 */
export function AddSymbolDialog(props: AddSymbolDialogProps): ReactElement {
  const { t } = props;
  const existingIds = props.existingIds;
  const [catalog, setCatalog] = useState<readonly CatalogSymbol[]>(FALLBACK);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [star, setStar] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [market, setMarket] = useState<'all' | 'spot' | 'perp'>('all');
  const [focused, setFocused] = useState<string>('BTCUSDT');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [quotes, setQuotes] = useState<Map<string, WatchlistQuote>>(new Map());
  const [manual, setManual] = useState('');
  const [manualError, setManualError] = useState<string | undefined>(undefined);
  const requested = useRef<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); };
  }, [props]);

  useEffect(() => {
    let cancelled = false;
    void fetch('https://data-api.binance.vision/api/v3/exchangeInfo', {
      headers: { accept: 'application/json' },
    })
      .then((response) => response.json())
      .then((body: unknown) => {
        if (cancelled) return;
        const rows = (body as { symbols?: unknown[] }).symbols;
        if (!Array.isArray(rows)) return;
        const parsed = rows.flatMap((row): CatalogSymbol[] => {
          if (typeof row !== 'object' || row === null) return [];
          const one = row as Record<string, unknown>;
          if (one.status !== 'TRADING' || one.quoteAsset !== 'USDT') return [];
          const ticker = typeof one.symbol === 'string' ? one.symbol : '';
          const base = typeof one.baseAsset === 'string' ? one.baseAsset : '';
          const quote = typeof one.quoteAsset === 'string' ? one.quoteAsset : '';
          return ticker === '' || base === '' ? [] : [{ ticker, base, quote }];
        });
        if (parsed.length > 0) setCatalog(parsed);
      })
      .catch(() => { /* 保留真实代码的最小目录 */ });
    return () => { cancelled = true; };
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toUpperCase();
    const list = catalog.filter((symbol) => {
      if (tab !== 'all' && tab !== 'crypto') return false;
      if (star && !props.watchlistIds.has(`binance:${symbol.ticker}`)) return false;
      if (needle === '') return true;
      return symbol.ticker.includes(needle)
        || symbol.base.includes(needle)
        || (FULL_NAMES[symbol.base] ?? '').toUpperCase().includes(needle);
    });
    const priority = (symbol: CatalogSymbol): number => {
      const index = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX'].indexOf(symbol.base);
      return index < 0 ? 100 : index;
    };
    return [...list].sort((a, b) => (priority(a) - priority(b)) || a.ticker.localeCompare(b.ticker));
  }, [catalog, query, tab, star, props.watchlistIds]);

  const focusedSymbol = filtered.find((one) => one.ticker === focused) ?? filtered[0];
  const venueRows = focusedSymbol === undefined ? [] : venuesOf(focusedSymbol)
    .filter((row) => market === 'all' || row.mode === market);

  const quoteOf = (instrumentId: string): WatchlistQuote | undefined =>
    quotes.get(instrumentId) ?? props.quotes.get(instrumentId);

  useEffect(() => {
    const ids = filtered.slice(0, 10).map((symbol) => `binance:${symbol.ticker}`);
    const missing = ids.filter((id) => !requested.current.has(id) && quoteOf(id) === undefined);
    if (missing.length === 0) return;
    for (const id of missing) requested.current.add(id);
    void props.api.quotes(props.scope, missing).then((result) => {
      if (!result.ok) return;
      setQuotes((current) => {
        const next = new Map(current);
        for (const quote of result.quotes) next.set(String(quote.instrumentId), quote);
        return next;
      });
    });
  }, [filtered, props.api, props.quotes, props.scope]);

  useEffect(() => {
    if (focusedSymbol === undefined) return;
    const ids = venuesOf(focusedSymbol)
      .map((row) => row.instrumentId)
      .filter((id) => !requested.current.has(id) && quoteOf(id) === undefined);
    if (ids.length === 0) return;
    for (const id of ids) requested.current.add(id);
    void props.api.quotes(props.scope, ids).then((result) => {
      if (!result.ok) return;
      setQuotes((current) => {
        const next = new Map(current);
        for (const quote of result.quotes) next.set(String(quote.instrumentId), quote);
        return next;
      });
    });
  }, [focusedSymbol, props.api, props.quotes, props.scope]);

  const toggle = (instrumentId: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(instrumentId)) next.delete(instrumentId); else next.add(instrumentId);
      return next;
    });
  };
  const toggleSymbol = (symbol: CatalogSymbol): void => {
    const rows = venuesOf(symbol);
    const chosen = rows.find((row) => selected.has(row.instrumentId));
    if (chosen !== undefined) {
      setSelected((current) => {
        const next = new Set(current);
        next.delete(chosen.instrumentId);
        return next;
      });
    } else if (rows[0] !== undefined) {
      toggle(rows[0].instrumentId);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { props.onClose(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return;
     event.preventDefault();
      const index = focusedSymbol === undefined
        ? -1
        : filtered.findIndex((symbol) => symbol.ticker === focusedSymbol.ticker);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (filtered.length === 0) return;
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next = (index + delta + filtered.length) % filtered.length;
        setFocused(filtered[next]!.ticker);
        return;
      }
      if (focusedSymbol !== undefined) toggleSymbol(focusedSymbol);
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); };
  }, [filtered, focusedSymbol, selected, props]);

  const count = selected.size;
  const submit = async (): Promise<void> => {
    if (count === 0 || props.groupId === undefined) return;
    const ok = await props.onAdd([...selected].map((instrumentId) => ({ instrumentId, groupId: props.groupId! })));
    if (ok) props.onClose();
  };

  /**
   * 手动输入一行直接加入当前分组。
   *
   * 不关弹窗:用户经常一次加几只。失败**不**清空输入,用户可以就地改一个字符重试。
   */
  const addManual = async (): Promise<void> => {
    const instrumentId = manualInstrumentOf(manual);
    if (instrumentId === undefined) {
      setManualError(t('add.manualInvalid'));
      return;
    }
    if (props.groupId === undefined) {
      setManualError(t('add.manualNoGroup'));
      return;
    }
    const ok = await props.onAdd([{ instrumentId, groupId: props.groupId }]);
    if (!ok) {
      setManualError(t('add.manualFailed'));
      return;
    }
    setManual('');
    setManualError(undefined);
  };

  const tabItems: Array<[string, string]> = [
    ['all', t('add.tabAll')],
    ['stocks', t('add.tabStocks')],
    ['cme', t('add.tabCme')],
    ['crypto', t('add.tabCrypto')],
    ['fx', t('add.tabFx')],
    ['commodities', t('add.tabCommodities')],
    ['economy', t('add.tabEconomy')],
    ['predictions', t('add.tabPredictions')],
  ];

  return (
    <div
      className="dsh-invest-watchlist-menu dsh-invest-watchlist-add-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}
    >
      <div className="dsh-invest-watchlist-adddialog" role="dialog" aria-modal="true" aria-label={t('add.title')} data-testid="batch-dialog">
        <header className="dsh-invest-watchlist-add-search">
          <span className="dsh-invest-watchlist-add-search-icon" aria-hidden="true">⌕</span>
          {focusedSymbol === undefined ? null : (
            <span className="dsh-invest-watchlist-add-chip">{focusedSymbol.ticker}</span>
          )}
          <input
            ref={inputRef}
            data-testid="batch-input"
            value={query}
            placeholder={t('add.searchPlaceholder')}
            aria-label={t('add.searchPlaceholder')}
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="dsh-invest-watchlist-add-results">{t('add.results', { n: filtered.length })}</span>
        </header>

        <div className="dsh-invest-watchlist-add-manual">
          <input
            data-testid="batch-manual-input"
            value={manual}
            placeholder={t('add.manualPlaceholder')}
            aria-label={t('add.manualPlaceholder')}
            spellCheck={false}
            onChange={(event) => {
              setManual(event.target.value);
              setManualError(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              // 弹窗的全局键处理也听 Enter:不拦住会把焦点里的 crypto 标的也选上。
              event.stopPropagation();
              void addManual();
            }}
          />
          <button
            type="button"
            data-testid="batch-manual-add"
            className="dsh-invest-watchlist-add-manual-action"
            onClick={() => { void addManual(); }}
          >
            {t('add.manualAction')}
          </button>
        </div>
        {manualError === undefined ? null : (
          <p className="dsh-invest-watchlist-add-manual-error" role="alert">{manualError}</p>
        )}

        <div className="dsh-invest-watchlist-add-tabs">
          <button
            type="button"
            className={`dsh-invest-watchlist-add-star${star ? ' is-active' : ''}`}
            aria-label={t('add.favourites')}
            title={t('add.favourites')}
            onClick={() => setStar((value) => !value)}
          >☆</button>
          {tabItems.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`dsh-invest-watchlist-add-tab${tab === id ? ' is-active' : ''}`}
              onClick={() => setTab(id)}
            >{label}</button>
          ))}
          <select
            className="dsh-invest-watchlist-add-market"
            value={market}
            aria-label={t('add.marketType')}
            onChange={(event) => setMarket(event.target.value as typeof market)}
          >
            <option value="all">{t('add.marketAll')}</option>
            <option value="spot">{t('add.marketSpot')}</option>
            <option value="perp">{t('add.marketPerp')}</option>
          </select>
        </div>

        <div className="dsh-invest-watchlist-add-body">
          <section className="dsh-invest-watchlist-add-list">
            <div className="dsh-invest-watchlist-add-section">{t('add.cryptoSection')}</div>
            {filtered.length === 0 ? (
              <p className="dsh-invest-watchlist-add-empty">{t('add.empty')}</p>
            ) : filtered.slice(0, expanded || query.trim() !== '' ? 40 : 3).map((symbol) => {
              const id = `binance:${symbol.ticker}`;
              const quote = quoteOf(id);
              const checked = venuesOf(symbol).some((row) => selected.has(row.instrumentId));
              return (
                <div
                  key={symbol.ticker}
                  className={`dsh-invest-watchlist-add-row${focusedSymbol?.ticker === symbol.ticker ? ' is-focused' : ''}`}
                  onClick={() => setFocused(symbol.ticker)}
                >
                  <input
                    type="checkbox"
                    checked={checked || existingIds.has(id)}
                    disabled={existingIds.has(id)}
                    aria-label={symbol.ticker}
                    onClick={(event) => event.stopPropagation()}
                    onChange={() => toggleSymbol(symbol)}
                  />
                  <AssetMark base={symbol.base} />
                  <span className="dsh-invest-watchlist-add-name">
                    <strong>{symbol.base}</strong>
                    <small>{FULL_NAMES[symbol.base] ?? symbol.base} · {t('add.cryptoSection')}</small>
                  </span>
                  <Spark quote={quote} />
                  <span className="dsh-invest-watchlist-add-price">
                    <strong>{quote === undefined ? '—' : formatPrice(quote.price)}</strong>
                    <small className={quote === undefined ? 'is-flat' : quote.pct >= 0 ? 'is-up' : 'is-down'}>
                      {quote === undefined ? '—' : `${quote.pct >= 0 ? '↑' : '↓'} ${Math.abs(quote.pct).toFixed(2)}%`}
                    </small>
                  </span>
                  <span className="dsh-invest-watchlist-add-chevron" aria-hidden="true">›</span>
                </div>
              );
            })}
            {filtered.length > (expanded || query.trim() !== '' ? 40 : 3) ? (
              <button type="button" className="dsh-invest-watchlist-add-more" onClick={() => setExpanded(true)}>
                {t('add.viewAll')} ›
              </button>
            ) : null}
          </section>

          <aside className="dsh-invest-watchlist-add-detail">
            {focusedSymbol === undefined ? (
              <p className="dsh-invest-watchlist-add-empty">{t('add.empty')}</p>
            ) : (
              <>
                <header className="dsh-invest-watchlist-add-detail-head">
                  <AssetMark base={focusedSymbol.base} size={44} />
                  <span>
                    <strong>{focusedSymbol.base}</strong>
                    <small>{FULL_NAMES[focusedSymbol.base] ?? focusedSymbol.base} · {t('add.cryptoSection')}</small>
                  </span>
                </header>
                <div className="dsh-invest-watchlist-add-detail-meta">
                  <span>{t('add.venues', { n: venueRows.length })}</span>
                  <span>{t('add.venuesHint')}</span>
                </div>
                <div className="dsh-invest-watchlist-add-venues">
                  {venueRows.map((row) => {
                    const quote = quoteOf(row.instrumentId);
                    const checked = selected.has(row.instrumentId);
                    return (
                      <label key={row.instrumentId} className="dsh-invest-watchlist-add-venue">
                        <input
                          type="checkbox"
                          checked={checked || props.existingIds.has(row.instrumentId)}
                          disabled={props.existingIds.has(row.instrumentId)}
                          onChange={() => toggle(row.instrumentId)}
                        />
                        <span className="dsh-invest-watchlist-add-venue-mark" aria-hidden="true">◆</span>
                        <span className="dsh-invest-watchlist-add-venue-name">
                          <strong>{row.ticker}</strong>
                          <small>{row.venue} <em>{row.mode === 'perp' ? 'PERP' : 'SPOT'}</em></small>
                        </span>
                        <Spark quote={quote} />
                        <span className="dsh-invest-watchlist-add-price">
                          <strong>{quote === undefined ? '—' : formatPrice(quote.price)}</strong>
                          <small className={quote === undefined ? 'is-flat' : quote.pct >= 0 ? 'is-up' : 'is-down'}>
                            {quote === undefined ? '—' : `${quote.pct >= 0 ? '↑' : '↓'} ${Math.abs(quote.pct).toFixed(2)}%`}
                          </small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
          </aside>
        </div>

        <footer className="dsh-invest-watchlist-add-footer">
          <span className="dsh-invest-watchlist-add-hints">
            <kbd>↑↓</kbd> {t('add.nav')} <kbd>Enter</kbd> {t('add.select')} <kbd>Esc</kbd> {t('add.close')}
          </span>
          <span className="dsh-invest-watchlist-add-summary">
            {count === 0 ? t('add.chooseHint') : t('add.selected', { n: count })}
          </span>
          <button type="button" className="dsh-invest-watchlist-add-reset" onClick={() => setSelected(new Set())}>
            {t('add.reset')}
          </button>
          <button type="button" className="dsh-invest-watchlist-add-cancel" onClick={props.onClose}>
            {t('add.cancel')}
          </button>
          <button type="submit" className="dsh-invest-watchlist-add-submit" data-testid="batch-submit" disabled={count === 0 || props.groupId === undefined} onClick={() => { void submit(); }}>
            {t('add.add', { n: count })}
          </button>
        </footer>
      </div>
    </div>
  );
}
