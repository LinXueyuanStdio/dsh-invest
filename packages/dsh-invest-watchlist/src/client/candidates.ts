/**
 * 动态选股的真实候选池。
 *
 * 候选池按**用户勾选的数据源**分别取目录，再用宿主快照/核心 `/watchlist/quotes`
 * 取真实行情；没有行情的标的不进入候选池。目录请求失败就是空池，不拿客户端常量
 * 补一个「看起来像真的」列表 —— 客户端不认识任何具体交易所或代码。
 *
 * @module dsh-invest-watchlist/client/candidates
 */

import type { WatchlistApi } from './api.ts';
import type { DynamicCandidateInput } from './dynamic.ts';

interface CatalogEntry {
  readonly venue: string;
  readonly ticker: string;
  readonly base: string;
  readonly quote: string;
}

interface CatalogCache {
  at: number;
  entries: readonly CatalogEntry[];
}

const catalogs = new Map<string, CatalogCache>();

/** 候选总预算；源少时单源可占满。 */
const TOTAL_LIMIT = 1_000;
const PER_SOURCE_LIMIT = 600;

/** 单次 quote 批量上限（核心 quoteBatch 是 500）。 */
const QUOTE_BATCH = 400;

/**
 * 从**宿主**读一个源的目录(`/dsh-invest/data/:venue/symbols`)。
 *
 * 前端不直连交易所:代理、gzip、24 小时目录缓存与计量都在宿主那一侧。描述字段
 * 形如 `BTC / USDT`,从里面拆 base/quote;拆不出来就丢掉这一行。
 * @param api - 自选 API(带会话头的宿主客户端)。
 * @param venue - venue id。
 * @returns 目录行。
 */
async function loadFromHost(api: WatchlistApi, venue: string): Promise<readonly CatalogEntry[]> {
  const rows = await api.symbols(venue);
  return rows.flatMap((row): CatalogEntry[] => {
    const [base = '', quote = ''] = (row.description ?? '').split('/').map((part) => part.trim());
    if (base === '' || quote === '') return [];
    return [{ venue, ticker: row.ticker, base, quote }];
  });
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

/** 读一个源的目录,带 5 分钟缓存;目录取不到就是空列表。 */
async function loadCatalog(api: WatchlistApi, source: string, adapter: string): Promise<readonly CatalogEntry[]> {
  const cached = catalogs.get(`${source}|${adapter}`);
  if (cached !== undefined && Date.now() - cached.at < 5 * 60_000) return cached.entries;
  try {
    const entries = await loadFromHost(api, adapter);
    if (entries.length === 0) return [];
    catalogs.set(`${source}|${adapter}`, { at: Date.now(), entries });
    return entries;
  } catch {
    return [];
  }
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
 * core quotes 的批量请求。没有任何「哪个源特殊」的分支。
 * @param api - 自选行情 API。
 * @param scope - workspace/global。
 * @param selected - 用户勾选的数据源；空表示没有选源，直接返回空池。
 * @param adapters - 每个 source 对应的目录适配器；缺省 source id 就是适配器。
 * @returns 真实候选；没有行情的标的不返回。
 */
export async function loadDynamicCandidates(
  api: WatchlistApi,
  scope: 'workspace' | 'global',
  selected: readonly string[] = [],
  adapters: Readonly<Record<string, string>> = {},
): Promise<readonly DynamicCandidateInput[]> {
  const sources = [...new Set(selected.filter((source) => source.trim() !== ''))];
  if (sources.length === 0) return [];
  const adapterOf = (source: string): string => adapters[source] ?? source;
  const lists = await Promise.all(sources.map((source) => loadCatalog(api, source, adapterOf(source))));
  // 只有**真的有目录**的源参与预算；某个源挂了不会把可用源的候选数减半。
  const available = lists.filter((list) => list.length > 0).length;
  const perSource = Math.max(PER_SOURCE_LIMIT, Math.ceil(TOTAL_LIMIT / Math.max(1, available)));
  const entries = lists.flatMap((list) => [...list]
    .sort((a, b) => a.ticker.localeCompare(b.ticker))
    .slice(0, perSource));
  if (entries.length === 0) return [];
  const metrics = new Map<string, { name?: string; price?: number; pct?: number; amount?: number }>();
  for (const source of sources) {
    const venue = adapterOf(source);
    let snapshot: Map<string, { price: number; pct: number; amount: number }> | undefined;
    try { snapshot = await loadMetricsFromHost(api, venue); } catch { snapshot = undefined; }
    if (snapshot === undefined) continue;
    for (const [ticker, value] of snapshot) metrics.set(`${venue}:${ticker}`, value);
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
    const quote = metrics.get(id);
    if (quote === undefined) return [];
    return [{
      instrumentId: id,
      provider: entry.venue,
      code: entry.ticker,
      name: quote.name ?? entry.base,
      price: quote.price,
      pct: quote.pct,
      amount: quote.amount,
    }];
  }).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).slice(0, TOTAL_LIMIT);
}
