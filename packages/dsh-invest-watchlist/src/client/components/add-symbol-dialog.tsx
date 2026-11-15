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
import type {
  CatalogRowInfo,
  CatalogWarmInfo,
  WatchlistApi,
  WatchlistScopeKind,
  WatchlistSourceInfo,
} from '../api.ts';
import type { Translate } from '../i18n.ts';
import { formatPrice, sparkDataUri } from '../grid.ts';
import { CRYPTO_ICON_SVG } from '../crypto-icons.ts';
import { parseManualInstrument } from '../manual.ts';

/** 首屏先加载多少个源(按声明的 order)。其余长尾源在用户搜索时再补。 */
const PRIMARY_SOURCE_LIMIT = 20;

/** 客户端源目录缓存:关掉弹窗再打开不重拉;10 分钟后允许重新验证。 */
const SOURCE_CACHE_TTL_MS = 10 * 60_000;

/** 服务端搜索结果缓存:同一查询在会话内立即出结果,网络请求仍会刷新。 */
const SEARCH_CACHE_TTL_MS = 30_000;

interface CachedSource {
  readonly at: number;
  readonly entries: readonly CatalogEntry[];
}

interface CachedSearch {
  readonly at: number;
  readonly rows: readonly CatalogRowInfo[];
  readonly total: number;
}

const SOURCE_CACHE = new WeakMap<WatchlistApi, Map<string, CachedSource>>();
const SEARCH_CACHE = new WeakMap<WatchlistApi, Map<string, CachedSearch>>();

/** 取某个 API 实例自己的会话缓存(测试/多实例之间不串)。 */
function sourceCacheFor(api: WatchlistApi): Map<string, CachedSource> {
  let cache = SOURCE_CACHE.get(api);
  if (cache === undefined) { cache = new Map(); SOURCE_CACHE.set(api, cache); }
  return cache;
}

function searchCacheFor(api: WatchlistApi): Map<string, CachedSearch> {
  let cache = SEARCH_CACHE.get(api);
  if (cache === undefined) { cache = new Map(); SEARCH_CACHE.set(api, cache); }
  return cache;
}

/** 会话内的搜索结果最多留 12 条查询;每次最多 800 行,不清会随输入累积。 */
const SEARCH_CACHE_MAX = 12;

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
  /** 源的声明顺序;只用于让代表条目稳定,不显示。 */
  readonly sourceOrder?: number;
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

/**
 * 一个源的目录行 → 一条候选。
 *
 * 宿主目录索引会给 `base` / `quote` / `name`(在写索引时拆好);旧宿主没有这三项,
 * 才在客户端按描述里的 `BASE / QUOTE` 拆 —— 两条路径给出同一个形状。
 */
function entryOf(
  source: WatchlistSourceInfo,
  locale: string | undefined,
  row: {
    readonly ticker: string;
    readonly market?: string;
    readonly description?: string;
    readonly base?: string;
    readonly quote?: string;
    readonly name?: string;
  },
): CatalogEntry {
  const description = row.description?.trim() ?? '';
  const paired = description.includes('/');
  const [pairBase = '', pairQuote = ''] = description.split('/').map((part) => part.trim());
  const base = row.base !== undefined && row.base.trim() !== ''
    ? row.base.trim()
    : paired && pairBase !== '' ? pairBase : row.ticker;
  const quote = row.quote !== undefined ? row.quote.trim() : paired ? pairQuote : '';
  const name = row.name?.trim();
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
    quote,
    ...(name !== undefined && name !== ''
      ? { name }
      : paired || description === '' ? {} : { name: description }),
    ...(source.order === undefined ? {} : { sourceOrder: source.order }),
  };
}

/** 把服务端目录索引的一行折成候选;源不在当前 `/sources` 里时跳过。 */
function entryFromIndexRow(
  row: CatalogRowInfo,
  source: WatchlistSourceInfo,
  locale: string | undefined,
): CatalogEntry {
  return entryOf(source, locale, row);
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
  /** 目录来源:先探测宿主索引,不可用才退回逐源 `/symbols`。 */
  const [mode, setMode] = useState<'checking' | 'index' | 'legacy'>('checking');
  const [warming, setWarming] = useState<CatalogWarmInfo | undefined>(undefined);
  /** 长尾源在后台补充(不挡首屏)。 */
  const [background, setBackground] = useState(false);
  const modeRef = useRef<'checking' | 'index' | 'legacy'>('checking');
  const primaryRef = useRef<readonly WatchlistSourceInfo[]>([]);
  const longTailRef = useRef<readonly WatchlistSourceInfo[]>([]);
  const allIdsRef = useRef<readonly string[]>([]);
  const loadedSources = useRef<Set<string>>(new Set());
  const warmedAll = useRef(false);
  const searchSeq = useRef(0);
  const queryRef = useRef('');
  const fingerprintRef = useRef('');
  const alive = useRef(true);
  const generation = useRef(0);
  queryRef.current = query;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); };
  }, [props]);

  /** venue id → 当前 `/sources` 投影;服务端索引行要靠它补 label/assetClass。 */
  const sourceById = useMemo(() => new Map((props.sources ?? []).map((source) => [source.id, source])), [props.sources]);

  /** 服务端索引行 → 候选;源已从 `/sources` 消失时跳过。 */
  const rowsToEntries = useCallback((rows: readonly CatalogRowInfo[]): CatalogEntry[] => {
    const byId = new Map<string, CatalogEntry>();
    for (const row of rows) {
      const source = sourceById.get(row.venue);
      if (source === undefined) continue;
      const entry = entryFromIndexRow(row, source, props.locale);
      byId.set(entry.instrumentId, entry);
    }
    return [...byId.values()];
  }, [props.locale, sourceById]);

  /** 逐源结果追加进当前列表(不覆盖已经显示的源)。 */
  const appendEntries = useCallback((entries: readonly CatalogEntry[]): void => {
    if (entries.length === 0) return;
    setCatalog((current) => {
      const seen = new Set(current.map((entry) => entry.instrumentId));
      const next = [...current];
      for (const entry of entries) {
        if (seen.has(entry.instrumentId)) continue;
        seen.add(entry.instrumentId);
        next.push(entry);
      }
      return next;
    });
  }, []);

  /**
   * 旧路径:逐源读 `/data/:venue/symbols`。
   *
   * 源逐个返回就逐个显示(渐进加载),不再等全部源;每个源在会话内缓存 10 分钟。
   * 首屏只传主源,长尾由搜索触发。
   */
  const loadLegacySources = useCallback(async (
    list: readonly WatchlistSourceInfo[],
    options: { readonly replace?: boolean; readonly background?: boolean; readonly generation?: number } = {},
  ): Promise<void> => {
    const background = options.background === true;
    const gen = options.generation ?? generation.current;
    const stale = (): boolean => !alive.current || gen !== generation.current;
    if (stale()) return;
    if (options.replace === true) setCatalog([]);
    if (!background) setCatalogLoading(true);
    if (list.length === 0) {
      if (!background) { setCatalogLoading(false); setCatalogFailed(false); }
      setBackground(false);
      return;
    }
    let failed = 0;
    let produced = 0;
    await Promise.all(list.map(async (source) => {
      if (stale() || loadedSources.current.has(source.id)) return;
      const cacheKey = `${source.id}\u0000${props.locale ?? ''}`;
      const cached = sourceCacheFor(props.api).get(cacheKey);
      const at = Date.now();
      if (cached !== undefined && at - cached.at < SOURCE_CACHE_TTL_MS) {
        loadedSources.current.add(source.id);
        produced += cached.entries.length;
        if (!stale()) appendEntries(cached.entries);
        return;
      }
      try {
        const rows = await props.api.symbols(source.id);
        if (stale()) return;
        const entries = rows.map((row) => entryOf(source, props.locale, row));
        sourceCacheFor(props.api).set(cacheKey, { at, entries });
        loadedSources.current.add(source.id);
        produced += entries.length;
        if (!stale()) appendEntries(entries);
      } catch {
        failed += 1;
      }
    }));
    if (stale()) return;
    if (!background) {
      setCatalogFailed(produced === 0 && failed === list.length);
      setCatalogLoading(false);
    }
    setBackground(false);
  }, [appendEntries, props.api, props.locale]);

  /**
   * 新路径:一次服务端索引查询。
   *
   * 索引不可用(旧宿主/数据库坏了)时退回逐源加载;索引还在预热时先显示已有行,
   * 轮询到进度后自动重查。
   */
  const runIndexSearch = useCallback(async (q: string): Promise<void> => {
    const gen = generation.current;
    const seq = ++searchSeq.current;
    const key = `${q}\u0000${props.locale ?? ''}`;
    const cached = searchCacheFor(props.api).get(key);
    const at = Date.now();
    if (cached !== undefined && at - cached.at < SEARCH_CACHE_TTL_MS && alive.current && gen === generation.current) {
      setCatalog(rowsToEntries(cached.rows));
      setCatalogFailed(false);
      setCatalogLoading(false);
    }
    const result = await props.api.catalogSearch(q, 800);
    if (!alive.current || gen !== generation.current || seq !== searchSeq.current) return;
    if (!result.ok) {
      if (modeRef.current === 'index') {
        // 旧宿主没有 /catalog/*,或索引暂时不可用:退回逐源加载,不让弹窗卡死。
        modeRef.current = 'legacy';
        setMode('legacy');
        warmedAll.current = false;
        setWarming(undefined);
        void loadLegacySources(primaryRef.current, { generation: gen });
      } else {
        setCatalogFailed(true);
        setCatalogLoading(false);
      }
      return;
    }
    const entries = rowsToEntries(result.rows);
    setCatalog(entries);
    {
      const cache = searchCacheFor(props.api);
      cache.set(key, { at: Date.now(), rows: result.rows, total: result.total });
      while (cache.size > SEARCH_CACHE_MAX) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
      }
    }
    setWarming(result.warming);
    const stillWarming = result.warming?.running === true;
    setCatalogFailed(entries.length === 0 && !stillWarming && (result.warming?.failed ?? 0) > 0);
    // 索引还在补且一条都没有:继续显示 loading,别先闪一下「无结果」。
    setCatalogLoading(entries.length === 0 && stillWarming);
  }, [loadLegacySources, props.api, props.locale, rowsToEntries]);

  /*
   * 打开弹窗时探测宿主目录索引,并按需预热主源。
   *
   * 索引不可用 → 退回旧路径;可用 → 只发一条 `/catalog/warm` + 后续搜索请求,
   * 浏览器不再对 90 多个源逐个发 `/symbols`。
   */
  useEffect(() => {
    if (props.sources === undefined) { setCatalogLoading(true); return undefined; }
    let cancelled = false;
    const gen = ++generation.current;
    const catalogSources = props.sources
      .filter((source) => source.venue?.capabilities?.enumerate === true)
      .sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)
        || a.id.localeCompare(b.id));
    primaryRef.current = catalogSources.slice(0, PRIMARY_SOURCE_LIMIT);
    longTailRef.current = catalogSources.slice(PRIMARY_SOURCE_LIMIT);
    allIdsRef.current = catalogSources.map((source) => source.id);
    loadedSources.current.clear();
    warmedAll.current = false;
    fingerprintRef.current = '';
    modeRef.current = 'checking';
    setMode('checking');
    setCatalog([]);
    setCatalogFailed(false);
    setCatalogLoading(catalogSources.length > 0);
    setBackground(false);
    setWarming(undefined);
    if (catalogSources.length === 0) {
      modeRef.current = 'legacy';
      setMode('legacy');
      setCatalogLoading(false);
      return () => { cancelled = true; };
    }
    void (async () => {
      const status = await props.api.catalogStatus();
      if (cancelled || generation.current !== gen) return;
      if (status.ok && status.index.available) {
        const warm = await props.api.catalogWarm(primaryRef.current.map((source) => source.id));
        if (cancelled || generation.current !== gen) return;
        if (warm.ok) setWarming(warm.warming);
        modeRef.current = 'index';
        setMode('index');
        return;
      }
      modeRef.current = 'legacy';
      setMode('legacy');
      void loadLegacySources(primaryRef.current, { generation: gen });
    })();
    return () => { cancelled = true; };
  }, [loadLegacySources, props.api, props.locale, props.sources, retryToken]);

  /* 索引模式:查询词变化后做一次服务端搜索(去抖 200ms)。 */
  useEffect(() => {
    if (mode !== 'index') return undefined;
    const timer = setTimeout(() => { void runIndexSearch(query.trim()); }, 200);
    return () => { clearTimeout(timer); };
  }, [mode, query, runIndexSearch]);

  /* 索引模式:输入完整代码后再把长尾源排进预热队列;首屏不等它们。 */
  useEffect(() => {
    if (mode !== 'index' || query.trim().length < 2 || warmedAll.current) return;
    warmedAll.current = true;
    void props.api.catalogWarm(allIdsRef.current).then((result) => {
      if (result.ok) setWarming(result.warming);
    });
  }, [mode, props.api, query]);

  /* 索引模式:预热期间轮询进度;索引行数变化时重查,结果逐批长出来。 */
  useEffect(() => {
    if (mode !== 'index' || warming?.running !== true) return undefined;
    const timer = setInterval(() => {
      void (async () => {
        const status = await props.api.catalogStatus();
        if (!status.ok) return;
        setWarming(status.warming);
        const fingerprint = `${status.index.rows}|${status.index.venues.length}|${status.warming?.done ?? 0}|${status.warming?.failed ?? 0}`;
        if (fingerprint === fingerprintRef.current) return;
        fingerprintRef.current = fingerprint;
        void runIndexSearch(queryRef.current.trim());
      })();
    }, 1_200);
    return () => { clearInterval(timer); };
  }, [mode, props.api, runIndexSearch, warming?.running]);

  /* 旧路径:长尾源只在搜索时补,不挡首屏。 */
  useEffect(() => {
    if (mode !== 'legacy' || query.trim().length < 2 || warmedAll.current) return;
    warmedAll.current = true;
    setBackground(true);
    void loadLegacySources(longTailRef.current, { background: true, generation: generation.current });
  }, [loadLegacySources, mode, query]);

  const symbols = useMemo(() => {
    const byBase = new Map<string, CatalogEntry[]>();
    // 同一 base 的代表条目按源声明顺序选(而不是网络返回顺序/字母序):
    // `BTCUSDT` 应落在 Binance(order 0)而不是注册更早的 Coinbase。
    const ordered = [...catalog].sort((a, b) => (a.sourceOrder ?? Number.MAX_SAFE_INTEGER)
      - (b.sourceOrder ?? Number.MAX_SAFE_INTEGER) || a.ticker.localeCompare(b.ticker));
    for (const entry of ordered) {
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
    sourceCacheFor(props.api).clear();
    searchCacheFor(props.api).clear();
    loadedSources.current.clear();
    warmedAll.current = false;
    fingerprintRef.current = '';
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
  const indexing = warming?.running === true;
  const indexingText = indexing
    ? t('add.indexing', { done: warming.done, total: warming.total })
    : background
      ? t('add.indexingLongTail')
      : '';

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
          <span className="dsh-invest-watchlist-add-results">
            {t('add.results', { n: filtered.length })}
            {indexingText === '' ? null : <small className="dsh-invest-watchlist-add-indexing">{indexingText}</small>}
          </span>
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
              <p className="dsh-invest-watchlist-add-empty">
                {t('surface.loading')}
                {indexingText === '' ? null : <small className="dsh-invest-watchlist-add-indexing">{indexingText}</small>}
              </p>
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
            ) : filtered.length === 0 && catalog.length === 0 && indexingText !== '' ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-indexing">
                {t('surface.loading')}
                <small className="dsh-invest-watchlist-add-indexing">{indexingText}</small>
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
