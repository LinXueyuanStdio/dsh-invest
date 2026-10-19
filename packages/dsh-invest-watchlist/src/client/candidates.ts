/**
 * 动态选股的真实候选池。
 *
 * 目前只覆盖 Binance USDT 现货（动态分组的第一版）：目录来自真实 exchangeInfo，
 * 价格/涨跌/成交额来自核心 `/watchlist/quotes`。没有行情的标的不进入候选池。
 *
 * 后续扩展市场时，把 `loadCatalog` 换成按 active provider 的目录即可；不要在这里
 * 伪造行情。
 *
 * @module dsh-invest-watchlist/client/candidates
 */

import type { WatchlistApi } from './api.ts';
import type { DynamicCandidateInput } from './dynamic.ts';

interface CatalogEntry {
  readonly ticker: string;
  readonly base: string;
  readonly quote: string;
}

interface CatalogCache {
  at: number;
  entries: readonly CatalogEntry[];
}

let cache: CatalogCache | undefined;

/** 内置 fallback（网络失败时仍是真实市场代码）。 */
const FALLBACK: readonly CatalogEntry[] = [
  ['BTCUSDT', 'BTC', 'USDT'], ['ETHUSDT', 'ETH', 'USDT'], ['SOLUSDT', 'SOL', 'USDT'],
  ['BNBUSDT', 'BNB', 'USDT'], ['XRPUSDT', 'XRP', 'USDT'], ['DOGEUSDT', 'DOGE', 'USDT'],
  ['ADAUSDT', 'ADA', 'USDT'], ['AVAXUSDT', 'AVAX', 'USDT'], ['LINKUSDT', 'LINK', 'USDT'],
].map(([ticker, base, quote]) => ({ ticker: ticker!, base: base!, quote: quote! }));

async function loadCatalog(): Promise<readonly CatalogEntry[]> {
  if (cache !== undefined && Date.now() - cache.at < 5 * 60_000) return cache.entries;
  try {
    const response = await fetch('https://data-api.binance.vision/api/v3/exchangeInfo', {
      headers: { accept: 'application/json' },
    });
    const body = await response.json() as { symbols?: unknown[] };
    if (!Array.isArray(body.symbols)) throw new Error('exchangeInfo 形状不对');
    const entries = body.symbols.flatMap((row): CatalogEntry[] => {
      if (typeof row !== 'object' || row === null) return [];
      const item = row as Record<string, unknown>;
      if (item.status !== 'TRADING' || item.quoteAsset !== 'USDT') return [];
      const ticker = typeof item.symbol === 'string' ? item.symbol : '';
      const base = typeof item.baseAsset === 'string' ? item.baseAsset : '';
      return ticker === '' || base === '' ? [] : [{ ticker, base, quote: 'USDT' }];
    });
    if (entries.length === 0) return FALLBACK;
    cache = { at: Date.now(), entries };
    return entries;
  } catch {
    return FALLBACK;
  }
}

const PRIORITY = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'DOT'];
const priorityOf = (entry: CatalogEntry): number => {
  const index = PRIORITY.indexOf(entry.base);
  return index < 0 ? PRIORITY.length : index;
};

/**
 * 读候选池（最多 300 个，按真实成交额/优先级排序）。
 * @param api - 自选行情 API。
 * @param scope - workspace/global。
 * @returns 真实候选；没有行情的标的不返回。
 */
export async function loadDynamicCandidates(
  api: WatchlistApi,
  scope: 'workspace' | 'global',
): Promise<readonly DynamicCandidateInput[]> {
  const entries = [...await loadCatalog()]
    .sort((a, b) => priorityOf(a) - priorityOf(b) || a.ticker.localeCompare(b.ticker))
    .slice(0, 300);
  if (entries.length === 0) return [];
  const ids = entries.map((entry) => `binance:${entry.ticker}`);
  const quotes = await api.quotes(scope, ids);
  if (!quotes.ok) return [];
  const byId = new Map(quotes.quotes.map((quote) => [String(quote.instrumentId), quote]));
  return entries.flatMap((entry): DynamicCandidateInput[] => {
    const id = `binance:${entry.ticker}`;
    const quote = byId.get(id);
    if (quote === undefined) return [];
    return [{
      instrumentId: id,
      code: entry.ticker,
      name: quote.name ?? entry.base,
      price: quote.price,
      pct: quote.pct,
      amount: quote.amount,
    }];
  }).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).slice(0, 300);
}
