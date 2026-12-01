/**
 * 动态选股的真实候选池。
 *
 * 候选池按**用户勾选的数据源**从标的目录索引(`/dsh-invest/catalog/search`)取，
 * 再用宿主快照/核心 `/watchlist/quotes` 取真实行情；没有行情的标的不进入候选池。
 * 目录索引还没建好、或旧宿主没有这条路由时，退回 `/data/:venue/symbols`。两条路
 * 都只读宿主，客户端不认识任何具体交易所。
 *
 * @module dsh-invest-watchlist/client/candidates
 */

import type { CatalogRowInfo, WatchlistApi } from './api.ts';
import type { DynamicCandidateInput } from './dynamic.ts';

/** 一个源给出的目录行(两条路统一成这个形状)。 */
interface UniverseRow {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
  readonly base?: string;
  readonly quote?: string;
  readonly name?: string;
  readonly status?: string;
  readonly assetClass?: string;
  readonly type?: string;
}

interface SymbolCache {
  at: number;
  entries: readonly UniverseRow[];
}

const symbols = new Map<string, SymbolCache>();

/** 候选总预算；源少时单源可占满。 */
const TOTAL_LIMIT = 1_000;
const PER_SOURCE_LIMIT = 600;
/** 单次目录读取的行数；与单源预算同一数量级。 */
const CATALOG_PAGE_LIMIT = PER_SOURCE_LIMIT;

/** 单次 quote 批量上限（核心 quoteBatch 是 500）。 */
const QUOTE_BATCH = 400;

/** 目录里明确写了下市的标的，不送进候选池。 */
const DROPPED_STATUS = 'delisted';

/** 目录行 → 候选池行；缺 venue/ticker 的行丢掉。 */
function fromCatalogRow(row: CatalogRowInfo): UniverseRow[] {
  const venue = row.venue.trim();
  const ticker = row.ticker.trim();
  if (venue === '' || ticker === '') return [];
  if (row.status === DROPPED_STATUS) return [];
  const base = row.base?.trim() ?? '';
  const quote = row.quote?.trim() ?? '';
  const name = (row.name ?? row.description ?? '').trim();
  const type = row.type?.trim() ?? '';
  return [{
    venue,
    ticker,
    ...(row.market === undefined ? {} : { market: row.market }),
    ...(base === '' ? {} : { base }),
    ...(quote === '' ? {} : { quote }),
    ...(name === '' ? {} : { name }),
    // 目录契约里 `unknown` 就是「没告诉我们」；缺字段时用它，规则模式里的
    // `status != "delisted"` 才不会把整批当成假。
    status: row.status ?? 'unknown',
    ...(row.assetClass === undefined ? {} : { assetClass: row.assetClass }),
    ...(type === '' ? {} : { type }),
  }];
}

/**
 * 从目录索引读一个源。
 *
 * `undefined` 表示这条目录路由不可用（旧宿主 / 索引没开），或索引里这个源还是
 * 零行 —— 两种情况都交给调用方降级。空串查询就是浏览该源的前
 * {@link CATALOG_PAGE_LIMIT} 行，顺序由目录给出（与「添加标的」弹窗同一个读面）。
 * @param api - 自选 API（带会话头的宿主客户端）。
 * @param venue - venue id。
 * @returns 目录行；需要降级时 undefined。
 */
async function loadFromCatalog(api: WatchlistApi, venue: string): Promise<readonly UniverseRow[] | undefined> {
  try {
    const page = await api.catalogSearch('', CATALOG_PAGE_LIMIT, 0, [venue]);
    if (!page.ok) return undefined;
    // 索引在、但这个源还是零行 → 交给调用方降级（冷启动）；有行就按目录为准，
    // 即使全部被 delisted 过滤掉，也不再拿 provider 目录补一份。
    if (page.rows.length === 0 && page.total === 0) return undefined;
    return page.rows.flatMap(fromCatalogRow);
  } catch {
    return undefined;
  }
}

/**
 * 旧路径：从宿主读一个源的标的列表(`/dsh-invest/data/:venue/symbols`)。
 *
 * 描述形如 `BTC / USDT` 时顺便拆出 base/quote；拆不出来也保留这一行 ——
 * 非 crypto 源的描述常是人类可读名，按旧规则（必须能拆）会把整源丢空。
 * @param api - 自选 API。
 * @param venue - venue id。
 * @returns 目录行；请求失败时为空。
 */
async function loadFromSymbols(api: WatchlistApi, venue: string): Promise<readonly UniverseRow[]> {
  const cached = symbols.get(venue);
  if (cached !== undefined && Date.now() - cached.at < 5 * 60_000) return cached.entries;
  try {
    const rows = await api.symbols(venue);
    const entries = rows.flatMap((row): UniverseRow[] => {
      const ticker = row.ticker.trim();
      if (ticker === '') return [];
      const description = (row.description ?? '').trim();
      const slash = description.indexOf('/');
      const base = slash < 0 ? '' : description.slice(0, slash).trim();
      const quote = slash < 0 ? '' : description.slice(slash + 1).trim();
      return [{
        venue,
        ticker,
        ...(row.market === undefined ? {} : { market: row.market }),
        ...(description === '' ? {} : { name: description }),
        ...(base === '' ? {} : { base }),
        ...(quote === '' ? {} : { quote }),
        ...(row.type === undefined ? {} : { type: row.type }),
        // `/symbols` 路由不投影状态；没告诉我们就是 unknown。
        status: 'unknown',
      }];
    });
    if (entries.length > 0) symbols.set(venue, { at: Date.now(), entries });
    return entries;
  } catch {
    return [];
  }
}

/** 一个源的目录：索引优先，索引不可用/为空时退回 provider 目录。 */
async function loadUniverse(api: WatchlistApi, venue: string): Promise<readonly UniverseRow[]> {
  const fromCatalog = await loadFromCatalog(api, venue);
  if (fromCatalog !== undefined) return fromCatalog;
  return loadFromSymbols(api, venue);
}

/**
 * 宿主 24 小时快照:一次请求覆盖一个源的全市场 → `{price, pct, amount}`。
 *
 * **空快照按"没有"处理**(返回 `undefined`):上游偶尔会回空数组,而把它当成
 * 「全市场零行情」会让候选池直接变空 —— 宁可退回逐只 quotes。
 */
async function loadMetricsFromHost(
  api: WatchlistApi,
  venue: string,
): Promise<Map<string, { price: number; pct: number; amount: number }> | undefined> {
  const rows = await api.tickers(venue);
  if (rows.length === 0) return undefined;
  const map = new Map<string, { price: number; pct: number; amount: number }>();
  for (const row of rows) {
    map.set(row.ticker, { price: row.price, pct: row.changePct ?? 0, amount: row.quoteVolume ?? 0 });
  }
  return map;
}

/** 把任意长度的 id 列表按核心批量上限切块。 */
function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

/**
 * 读候选池（最多 1000 个，按真实成交额排序）。
 *
 * 每个源先问宿主要 24 小时快照；该源没有快照(或快照为空)时，才把它的标的放进
 * core quotes 的批量请求。同一 `venue:ticker` 只保留一行（同一 venue 的现货与
 * 永续可能共用 ticker，候选身份带不上市场轴时先取目录顺序里的第一条）。
 * @param api - 自选行情 API。
 * @param scope - workspace/global。
 * @param selected - 用户勾选的数据源；空表示没有选源，直接返回空池。
 * @returns 真实候选；没有行情的标的不返回。
 */
export async function loadDynamicCandidates(
  api: WatchlistApi,
  scope: 'workspace' | 'global',
  selected: readonly string[] = [],
): Promise<readonly DynamicCandidateInput[]> {
  const sources = [...new Set(selected.filter((source) => source.trim() !== ''))];
  if (sources.length === 0) return [];
  const lists = await Promise.all(sources.map((source) => loadUniverse(api, source)));
  // 只有**真的有目录**的源参与预算；某个源挂了不会把可用源的候选数减半。
  const available = lists.filter((list) => list.length > 0).length;
  const perSource = Math.max(PER_SOURCE_LIMIT, Math.ceil(TOTAL_LIMIT / Math.max(1, available)));
  const unique = new Map<string, UniverseRow>();
  for (const list of lists) {
    for (const entry of [...list].sort((a, b) => a.ticker.localeCompare(b.ticker)).slice(0, perSource)) {
      const id = `${entry.venue}:${entry.ticker}`;
      if (!unique.has(id)) unique.set(id, entry);
    }
  }
  const entries = [...unique.values()];
  if (entries.length === 0) return [];
  const metrics = new Map<string, { name?: string; price?: number; pct?: number; amount?: number }>();
  for (const source of sources) {
    let snapshot: Map<string, { price: number; pct: number; amount: number }> | undefined;
    try { snapshot = await loadMetricsFromHost(api, source); } catch { snapshot = undefined; }
    if (snapshot === undefined) continue;
    for (const [ticker, value] of snapshot) metrics.set(`${source}:${ticker}`, value);
  }
  const quotedIds = entries
    .map((entry) => `${entry.venue}:${entry.ticker}`)
    .filter((id) => !metrics.has(id));
  for (const batch of chunks(quotedIds, QUOTE_BATCH)) {
    const result = await api.quotes(scope, batch);
    if (!result.ok) continue;
    for (const quote of result.quotes) {
      metrics.set(String(quote.instrumentId), {
        name: quote.name, price: quote.price, pct: quote.pct, amount: quote.amount,
      });
    }
  }
  return entries.flatMap((entry): DynamicCandidateInput[] => {
    const id = `${entry.venue}:${entry.ticker}`;
    const metric = metrics.get(id);
    if (metric === undefined) return [];
    return [{
      instrumentId: id,
      provider: entry.venue,
      code: entry.ticker,
      ...(entry.market === undefined ? {} : { market: entry.market }),
      ...(entry.base === undefined ? {} : { base: entry.base }),
      ...(entry.quote === undefined ? {} : { quote: entry.quote }),
      ...(entry.status === undefined ? {} : { status: entry.status }),
      ...(entry.assetClass === undefined ? {} : { assetClass: entry.assetClass }),
      ...(entry.type === undefined ? {} : { type: entry.type }),
      name: metric.name ?? entry.name ?? entry.base ?? entry.ticker,
      price: metric.price,
      pct: metric.pct,
      amount: metric.amount,
    }];
  }).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).slice(0, TOTAL_LIMIT);
}
