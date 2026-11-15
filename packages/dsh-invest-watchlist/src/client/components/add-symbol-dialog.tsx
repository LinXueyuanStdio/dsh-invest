/**
 * 「添加标的」多选弹窗。
 *
 * 版式参考 `docs/watchlist/screenshots/add.png`:顶部搜索、资产类别 tab、左侧
 * 结果列表、右侧市场多选、底部键盘提示与添加按钮。
 *
 * 标的目录与市场名**全部来自宿主投影**:`/sources` 给出有哪些源，`/data/:venue/symbols`
 * 给出每个源的目录。客户端不写死交易所、代码或「某个代码在别处也叫什么」的映射；
 * 取不到就是空态，并提供重试。
 *
 * @module dsh-invest-watchlist/client/components/add-symbol-dialog
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { WatchlistQuote } from 'dsh-invest/client/service';
import type { WatchlistApi, WatchlistScopeKind, WatchlistSourceInfo } from '../api.ts';
import type { Translate } from '../i18n.ts';
import { formatPrice, sparkDataUri } from '../grid.ts';
import { CRYPTO_ICON_SVG } from '../crypto-icons.ts';
import { parseManualInstrument } from '../manual.ts';

/** 一个可添加的标的(来自某个源的真实目录)。 */
interface CatalogEntry {
  readonly instrumentId: string;
  readonly venue: string;
  /** 数据源 id:加入自选时随条目一起存下来,读取期不再按来源顺序猜。 */
  readonly provider: string;
  /** 规范市场键;宿主 `/symbols` 给出了才带。 */
  readonly market?: string;
  readonly venueLabel: string;
  readonly sourceAssetClass?: string;
  readonly sourceMarketType?: string;
  readonly ticker: string;
  readonly base: string;
  readonly quote: string;
  readonly name?: string;
}

/** 同一代码在多个源的目录里出现时,聚成一个可展开的行。 */
interface CatalogSymbol {
  readonly base: string;
  readonly name?: string;
  readonly entries: readonly CatalogEntry[];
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
  /** 当前语言:数据源 label 是双语的,只在这里折平。 */
  readonly locale?: string;
  /** `/sources` 的投影;`undefined` 表示仍在读取（或读取失败，见 `sourcesFailed`）。 */
  readonly sources?: readonly WatchlistSourceInfo[];
  /** 读 `/sources` 失败：与「还在读」分开，给可重试的错误空态。 */
  readonly sourcesFailed?: boolean;
  /** 重新读 `/sources`(空态里的重试)。 */
  readonly onReloadSources?: () => Promise<unknown>;
  readonly onAdd: (items: ReadonlyArray<{
    instrumentId: string;
    provider?: string;
    market?: string;
    groupId: string;
  }>) => Promise<boolean>;
  readonly onClose: () => void;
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
  const glyph = base.slice(0, 1).toUpperCase();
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

/** 数据源 label 按当前语言折平;形状不认识时退回 id。 */
function sourceLabelOf(source: WatchlistSourceInfo, locale: string | undefined): string {
  return (locale === 'zh' ? source.label.zh : source.label.en) || source.id;
}

/** 资产类别 tab 只按数据源投影的 `assetClass` 过滤;没有声明的类别不猜。 */
function matchesAssetTab(tab: string, assetClass: string | undefined): boolean {
  if (tab === 'all') return true;
  if (tab === 'crypto') return assetClass === 'crypto';
  if (tab === 'stocks') {
    return assetClass === 'equity' || assetClass === 'etf' || assetClass === 'fund'
      || assetClass === 'index' || assetClass === 'bond' || assetClass === 'convertible';
  }
  if (tab === 'fx') return assetClass === 'fx';
  if (tab === 'cme') return assetClass === 'future' || assetClass === 'option';
  if (tab === 'commodities') return assetClass === 'future';
  // economy / predictions:注册表还没有对应的 assetClass,不编。
  return false;
}

/** 一个源的目录行 → 一条候选。描述里的 `BASE / QUOTE` 只在真的成对时拆。 */
function entryOf(
  source: WatchlistSourceInfo,
  locale: string | undefined,
  row: { readonly ticker: string; readonly market?: string; readonly description?: string },
): CatalogEntry {
  const description = row.description?.trim() ?? '';
  const paired = description.includes('/');
  const [pairBase = '', pairQuote = ''] = description.split('/').map((part) => part.trim());
  const base = paired && pairBase !== '' ? pairBase : row.ticker;
  return {
    instrumentId: `${source.id}:${row.ticker}`,
    venue: source.id,
    provider: source.id,
    ...(row.market === undefined ? {} : { market: row.market }),
    venueLabel: sourceLabelOf(source, locale),
    ...(source.assetClass === undefined ? {} : { sourceAssetClass: source.assetClass }),
    ...(source.marketType === undefined ? {} : { sourceMarketType: source.marketType }),
    ticker: row.ticker,
    base,
    quote: paired ? pairQuote : '',
    ...(paired || description === '' ? {} : { name: description }),
  };
}

/** 多选添加弹窗。 */
export function AddSymbolDialog(props: AddSymbolDialogProps): ReactElement {
  const { t } = props;
  const existingIds = props.existingIds;
  const [catalog, setCatalog] = useState<readonly CatalogEntry[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [star, setStar] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [market, setMarket] = useState<'all' | 'spot' | 'perp'>('all');
  const [focused, setFocused] = useState('');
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
    if (props.sources === undefined) { setCatalogLoading(true); return undefined; }
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogFailed(false);
    /*
     * 只对有目录的源取目录：detail-only 源没有 `venue`，或者 `capabilities.enumerate`
     * 为 false（例如 COIN-M）。对它们打 `/data/:id/symbols` 只会得到 404/空列表，
     * 还会让「全源都失败」的判断把它们算进去。
     */
    const catalogSources = props.sources!.filter(
      (source) => source.venue?.capabilities?.enumerate === true,
    );
    /*
     * 按数据源声明的 `order` 取目录,而不是 `/sources` 的注册顺序:同一只票在多个
     * 源都有(`BTCUSDT` 在 Binance 与 Coinbase 都有),「首个条目」是加入自选时
     * 的默认选项。注册顺序由插件加载先后决定,不该决定用户点到哪个交易所。
     */
    catalogSources.sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)
      || a.id.localeCompare(b.id));
    /*
     * 目录从**宿主**取:前端不直连交易所(代理、gzip、24 小时目录缓存与计量都在
     * 宿主那一侧;浏览器直连还会把 IP 暴露给交易所)。
     */
    void (async () => {
      let failed = 0;
      const lists = await Promise.all(catalogSources.map(async (source): Promise<CatalogEntry[]> => {
        try {
          const rows = await props.api.symbols(source.id);
          return rows.map((row) => entryOf(source, props.locale, row));
        } catch {
          failed += 1;
          return [];
        }
      }));
      if (cancelled) return;
      setCatalog(lists.flat());
      setCatalogFailed(catalogSources.length > 0 && failed === catalogSources.length);
      setCatalogLoading(false);
    })();
    return () => { cancelled = true; };
  }, [props.api, props.locale, props.sources, retryToken]);

  const symbols = useMemo(() => {
    const byBase = new Map<string, CatalogEntry[]>();
    for (const entry of catalog) {
      const key = entry.base.toUpperCase();
      const list = byBase.get(key);
      if (list === undefined) byBase.set(key, [entry]);
      else list.push(entry);
    }
    return [...byBase.values()]
      .map((entries): CatalogSymbol => ({
        base: entries[0]!.base,
        ...(entries.find((entry) => entry.name !== undefined)?.name === undefined
          ? {}
          : { name: entries.find((entry) => entry.name !== undefined)!.name }),
        entries,
      }))
      .sort((a, b) => a.base.localeCompare(b.base));
  }, [catalog]);

  const filtered = useMemo(() => {
    const needle = query.trim().toUpperCase();
    const list = symbols.filter((symbol) => {
      if (star && !symbol.entries.some((entry) => props.watchlistIds.has(entry.instrumentId))) return false;
      if (!symbol.entries.some((entry) => matchesAssetTab(tab, entry.sourceAssetClass))) return false;
      if (market !== 'all' && !symbol.entries.some((entry) => marketOfEntry(entry) === market)) return false;
      if (needle === '') return true;
      return symbol.entries.some((entry) =>
        entry.ticker.toUpperCase().includes(needle)
        || entry.base.toUpperCase().includes(needle)
        || (entry.name ?? '').toUpperCase().includes(needle)
        || entry.venueLabel.toUpperCase().includes(needle));
    });
    return list;
  }, [symbols, query, tab, star, market, props.watchlistIds]);

  const focusedSymbol = filtered.find((one) => one.base === focused) ?? filtered[0];
  const venueRows = focusedSymbol?.entries ?? [];

  /**
   * 一行(按 base 聚合)的代表条目。
   *
   * 用户输入了完整 ticker 时,精确命中的条目优先:`BTCUSDT` 是 Binance 的现货写法,
   * 而 Coinbase 的目录里只有 `BTC/USDT`。两者 base 相同,不能让「来源注册顺序」
   * 把用户点到的行换成另一个交易所。
   */
  const primaryOf = useCallback((symbol: CatalogSymbol): CatalogEntry | undefined => {
    const needle = query.trim().toUpperCase();
    if (needle !== '') {
      const exact = symbol.entries.find((entry) => entry.ticker.toUpperCase() === needle);
      if (exact !== undefined) return exact;
    }
    return symbol.entries[0];
  }, [query]);

  const quoteOf = (instrumentId: string): WatchlistQuote | undefined =>
    quotes.get(instrumentId) ?? props.quotes.get(instrumentId);

  useEffect(() => {
    const ids = filtered.slice(0, 10)
      .map((symbol) => primaryOf(symbol)?.instrumentId)
      .filter((id): id is string => id !== undefined);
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
  }, [filtered, props.api, props.quotes, props.scope, primaryOf]);

  useEffect(() => {
    const ids = venueRows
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
  }, [venueRows, props.api, props.quotes, props.scope]);

  const toggle = (instrumentId: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(instrumentId)) next.delete(instrumentId); else next.add(instrumentId);
      return next;
    });
  };
  const toggleSymbol = (symbol: CatalogSymbol): void => {
    const chosen = symbol.entries.find((entry) => selected.has(entry.instrumentId));
    if (chosen !== undefined) {
      setSelected((current) => {
        const next = new Set(current);
        next.delete(chosen.instrumentId);
        return next;
      });
    } else {
      const primary = primaryOf(symbol);
      if (primary !== undefined) toggle(primary.instrumentId);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { props.onClose(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return;
      event.preventDefault();
      const index = focusedSymbol === undefined
        ? -1
        : filtered.findIndex((symbol) => symbol.base === focusedSymbol.base);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (filtered.length === 0) return;
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next = (index + delta + filtered.length) % filtered.length;
        setFocused(filtered[next]!.base);
        return;
      }
      if (focusedSymbol !== undefined) toggleSymbol(focusedSymbol);
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); };
  }, [filtered, focusedSymbol, selected, props]);

  const count = selected.size;
  /** 空态的重试:既重读源列表,也重读目录。 */
  const retry = (): void => {
    void props.onReloadSources?.();
    setRetryToken((value) => value + 1);
  };
  const submit = async (): Promise<void> => {
    if (count === 0 || props.groupId === undefined) return;
    const byId = new Map(catalog.map((entry) => [entry.instrumentId, entry]));
    const ok = await props.onAdd([...selected].map((instrumentId) => {
      const entry = byId.get(instrumentId);
      return {
        instrumentId,
        ...(entry === undefined ? {} : { provider: entry.provider }),
        ...(entry?.market === undefined ? {} : { market: entry.market }),
        groupId: props.groupId!,
      };
    }));
    if (ok) props.onClose();
  };

  /**
   * 手动输入一行直接加入当前分组。
   *
   * 不关弹窗:用户经常一次加几只。失败**不**清空输入,用户可以就地改一个字符重试。
   */
  const addManual = async (): Promise<void> => {
    // 源还没到 / 一个源都没注册：连「这是哪个交易所」都无法回答，先给可重试提示。
    if (props.sources === undefined || props.sources.length === 0) {
      setManualError(t('add.manualSources'));
      return;
    }
    const parsed = parseManualInstrument(manual, props.sources);
    if (!parsed.ok) {
      // 三种失败的原因不同、下一步也不同：源没到要重试，前缀不认识要改字，
      // 形状不对是输入本身的问题。合成一句「格式不对」会让用户改错地方。
      setManualError(parsed.reason === 'sources-unavailable'
        ? t('add.manualSources')
        : parsed.reason === 'unknown-venue'
          ? t('add.manualUnknownVenue', { venue: parsed.venue })
          : t('add.manualInvalid'));
      return;
    }
    if (props.groupId === undefined) {
      setManualError(t('add.manualNoGroup'));
      return;
    }
    const ok = await props.onAdd([{
      instrumentId: parsed.instrumentId,
      provider: parsed.instrumentId.slice(0, parsed.instrumentId.indexOf(':')),
      groupId: props.groupId,
    }]);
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
  const sourcesReady = props.sources !== undefined;
  const noSources = sourcesReady && props.sources!.length === 0;

  return (
    <div
      className="dsh-invest-watchlist-menu dsh-invest-watchlist-add-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}
    >
      <div className="dsh-invest-watchlist-adddialog" role="dialog" aria-modal="true" aria-label={t('add.title')} data-testid="batch-dialog">
        <header className="dsh-invest-watchlist-add-search">
          <span className="dsh-invest-watchlist-add-search-icon" aria-hidden="true">⌕</span>
          {focusedSymbol === undefined ? null : (
            <span className="dsh-invest-watchlist-add-chip">{focusedSymbol.base}</span>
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
              // 弹窗的全局键处理也听 Enter:不拦住会把焦点里的标的也选上。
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
            <div className="dsh-invest-watchlist-add-section">{t('add.sourcesSection')}</div>
            {props.sourcesFailed === true ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-sources-unavailable">
                {t('add.sourcesReadFailed')}
                {' '}
                <button type="button" className="dsh-invest-watchlist-add-more" onClick={retry}>{t('surface.retry')}</button>
              </p>
            ) : !sourcesReady || catalogLoading ? (
              <p className="dsh-invest-watchlist-add-empty">{t('surface.loading')}</p>
            ) : noSources ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-no-sources">
                {t('dynamic.noSources')}
                {' '}
                <button type="button" className="dsh-invest-watchlist-add-more" onClick={retry}>{t('surface.retry')}</button>
              </p>
            ) : catalogFailed ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-sources-failed">
                {t('add.sourcesUnavailable')}
                {' '}
                <button type="button" className="dsh-invest-watchlist-add-more" onClick={retry}>{t('surface.retry')}</button>
              </p>
            ) : filtered.length === 0 ? (
              <p className="dsh-invest-watchlist-add-empty">{t('add.empty')}</p>
            ) : filtered.slice(0, expanded || query.trim() !== '' ? 40 : 3).map((symbol) => {
              const primary = primaryOf(symbol);
              if (primary === undefined) return null;
              const quote = quoteOf(primary.instrumentId);
              const checked = symbol.entries.some((entry) => selected.has(entry.instrumentId));
              return (
                <div
                  key={symbol.base}
                  className={`dsh-invest-watchlist-add-row${focusedSymbol?.base === symbol.base ? ' is-focused' : ''}`}
                  onClick={() => setFocused(symbol.base)}
                >
                  <input
                    type="checkbox"
                    checked={checked || existingIds.has(primary.instrumentId)}
                    disabled={existingIds.has(primary.instrumentId)}
                    aria-label={primary.ticker}
                    onClick={(event) => event.stopPropagation()}
                    onChange={() => toggleSymbol(symbol)}
                  />
                  <AssetMark base={symbol.base} />
                  <span className="dsh-invest-watchlist-add-name">
                    <strong>{symbol.base}</strong>
                    <small>{symbol.name ?? primary.venueLabel} · {t('add.venues', { n: symbol.entries.length })}</small>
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
                    <small>{focusedSymbol.name ?? primaryOf(focusedSymbol)?.venueLabel ?? ''}</small>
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
                          <small>{row.venueLabel}{row.quote === '' ? null : <em>{row.quote}</em>}</small>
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

/**
 * 目录行的市场类型。
 *
 * 优先用宿主 `/symbols` 给的行级 `market` 键:同一 venue 的现货与永续共用 ticker 时,
 * venue 级的 `marketType` 会把永续行算成现货。旧宿主没有这一轴时才退回投影字段。
 */
function marketOfEntry(entry: CatalogEntry): 'spot' | 'perp' {
  const key = entry.market;
  if (key !== undefined) {
    if (key === 'spot' || key === 'margin') return 'spot';
    if (key === 'perp' || /^(?:linear|inverse|future|option)-/.test(key)) return 'perp';
  }
  return entry.sourceMarketType === 'perp' ? 'perp' : 'spot';
}
