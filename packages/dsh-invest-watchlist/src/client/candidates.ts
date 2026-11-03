/**
 * 动态选股的真实候选池。
 *
 * 候选池按**用户勾选的数据源**分别取目录，再用核心 `/watchlist/quotes` 取真实
 * 行情；没有行情的标的不进入候选池。目录请求失败时只回退该源的少量真实大票，
 * 不伪造代码。
 *
 * 目前支持 Binance / Coinbase / Hyperliquid 三个公开源；新增市场时在这里加一个
 * `load<Source>Catalog`，不要复制行情读取路径。
 *
 * @module dsh-invest-watchlist/client/candidates
 */

import type { WatchlistApi } from './api.ts';
import type { DynamicCandidateInput } from './dynamic.ts';
import { DEFAULT_DYNAMIC_SOURCES } from '../shared/dynamic.ts';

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

/** 每个源至少留多少候选；总预算 300，源少时单源可占满。 */
const TOTAL_LIMIT = 1_000;
const PER_SOURCE_LIMIT = 600;

/** 单次 quote 批量上限（核心 quoteBatch 是 500）。 */
const QUOTE_BATCH = 400;

/** 内置 fallback：网络失败时仍是真实市场代码。 */
const FALLBACK: Readonly<Record<string, readonly CatalogEntry[]>> = {
  binance: [
    ['BTCUSDT', 'BTC', 'USDT'], ['ETHUSDT', 'ETH', 'USDT'], ['SOLUSDT', 'SOL', 'USDT'],
    ['BNBUSDT', 'BNB', 'USDT'], ['XRPUSDT', 'XRP', 'USDT'], ['DOGEUSDT', 'DOGE', 'USDT'],
  ].map(([ticker, base, quote]) => ({ venue: 'binance' as const, ticker: ticker!, base: base!, quote: quote! })),
  coinbase: [
    ['BTC-USD', 'BTC', 'USD'], ['ETH-USD', 'ETH', 'USD'], ['SOL-USD', 'SOL', 'USD'],
    ['XRP-USD', 'XRP', 'USD'], ['DOGE-USD', 'DOGE', 'USD'],
  ].map(([ticker, base, quote]) => ({ venue: 'coinbase' as const, ticker: ticker!, base: base!, quote: quote! })),
  hyperliquid: [
    ['BTC', 'BTC', 'USD'], ['ETH', 'ETH', 'USD'], ['SOL', 'SOL', 'USD'],
    ['XRP', 'XRP', 'USD'], ['DOGE', 'DOGE', 'USD'],
  ].map(([ticker, base, quote]) => ({ venue: 'hyperliquid' as const, ticker: ticker!, base: base!, quote: quote! })),
};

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
 * 宿主 24 小时快照:全市场一次请求 → `{price, pct, amount}`。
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

/** 读一个源的目录,带 5 分钟缓存与真实 fallback(目录本身由宿主给)。 */
async function loadCatalog(api: WatchlistApi, source: string, adapter: string): Promise<readonly CatalogEntry[]> {
  const cached = catalogs.get(`${source}|${adapter}`);
  if (cached !== undefined && Date.now() - cached.at < 5 * 60_000) return cached.entries;
  try {
    const entries = await loadFromHost(api, adapter);
    if (entries.length > 0) {
      catalogs.set(`${source}|${adapter}`, { at: Date.now(), entries });
      return entries;
    }
    return adapter === 'binance' ? (FALLBACK.binance ?? []) : [];
  } catch {
    /*
     * 非 Binance 源不可达时不回退固定大票：那些票在该源上也可能取不到行情，
     * 会把「多选」变成一次几十秒的等待。Binance 保留少量真实大票作为冷启动。
     */
    return adapter === 'binance' ? (FALLBACK.binance ?? []) : [];
  }
}

const PRIORITY = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'DOT'];
const priorityOf = (entry: CatalogEntry): number => {
  const index = PRIORITY.indexOf(entry.base);
  return index < 0 ? PRIORITY.length : index;
};

/** 把任意长度的 id 列表按核心批量上限切块。 */
function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

/**
 * 读候选池（最多 300 个，按真实成交额排序）。
 * @param api - 自选行情 API。
 * @param scope - workspace/global。
 * @param selected - 用户勾选的数据源；空回退 Binance。
 * @param adapters - 每个 source 对应的目录适配器；缺省 source id 就是适配器。
 * @returns 真实候选；没有行情的标的不返回。
 */
export async function loadDynamicCandidates(
  api: WatchlistApi,
  scope: 'workspace' | 'global',
  selected: readonly string[] = DEFAULT_DYNAMIC_SOURCES,
  adapters: Readonly<Record<string, string>> = {},
): Promise<readonly DynamicCandidateInput[]> {
  const sources = selected.length === 0 ? [...DEFAULT_DYNAMIC_SOURCES] : [...new Set(selected)];
  const lists = await Promise.all(sources.map((source) => loadCatalog(api, source, adapters[source] ?? source)));
  // 只有**真的有目录**的源参与预算；某个源挂了不会把可用源的候选数减半。
  const available = lists.filter((list) => list.length > 0).length;
  const perSource = Math.max(PER_SOURCE_LIMIT, Math.ceil(TOTAL_LIMIT / Math.max(1, available)));
  const entries = lists.flatMap((list) => [...list]
    .sort((a, b) => priorityOf(a) - priorityOf(b) || a.ticker.localeCompare(b.ticker))
    .slice(0, perSource));
  if (entries.length === 0) return [];
  // Binance 用一次 24h 快照覆盖全市场;其它源仍走核心 quotes。
  let binanceMetrics: Map<string, { price: number; pct: number; amount: number }> | undefined;
  if (sources.includes('binance')) {
    try { binanceMetrics = await loadMetricsFromHost(api, 'binance'); } catch { binanceMetrics = undefined; }
  }
  const metrics = new Map<string, { name?: string; price?: number; pct?: number; amount?: number }>();
  if (binanceMetrics !== undefined) {
    for (const [ticker, value] of binanceMetrics) {
      metrics.set(`binance:${ticker}`, value);
    }
  }
  const otherIds = entries
    .filter((entry) => !(entry.venue === 'binance' && binanceMetrics !== undefined))
    .map((entry) => `${entry.venue}:${entry.ticker}`);
  for (const batch of chunks(otherIds, QUOTE_BATCH)) {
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
      code: entry.ticker,
      name: quote.name ?? entry.base,
      price: quote.price,
      pct: quote.pct,
      amount: quote.amount,
    }];
  }).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).slice(0, TOTAL_LIMIT);
}
