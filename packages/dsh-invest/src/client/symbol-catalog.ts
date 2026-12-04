/**
 * 通用 symbol search 的目录 HTTP 客户端(全市场)。
 *
 * 自选页用自己的 `WatchlistApi`(它本来就有这些方法);首页没有自选 API,用这里
 * 造一份只含目录面的端口。路由与自选弹窗完全相同,会话/工作区头走核心的
 * `withSessionHeader()`。
 *
 * @module dsh-invest/client/symbol-catalog
 */

import { withSessionHeader } from './session.ts';
import { loadSources } from './sources-store.ts';
import type { WatchlistQuote } from '../shared/watchlist.ts';
import type {
  SymbolCatalogPort,
  SymbolCatalogRow,
  SymbolSearchResult,
  SymbolSourceInfo,
  SymbolStatusResult,
  SymbolWarmInfo,
  SymbolWarmResult,
} from './components/symbol-search-panel.tsx';

/** 造目录端口的入参。 */
export interface SymbolCatalogApiOptions {
  /** 覆盖 fetch(测试/宿主网络层)。 */
  readonly fetch?: typeof fetch;
}

/** 一句可读错误。 */
function messageOf(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null) {
    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string' && message !== '') return message;
  }
  return fallback;
}

/** 失败码。 */
function codeOf(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null) {
    const code = (payload as { code?: unknown }).code;
    if (typeof code === 'string' && code !== '') return code;
  }
  return fallback;
}

/** 预热进度形状。 */
function warmingOf(value: unknown): SymbolWarmInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const row = value as Record<string, unknown>;
  if (typeof row['running'] !== 'boolean') return undefined;
  const failures = Array.isArray(row['failures'])
    ? row['failures'].flatMap((one): Array<{ venue: string; message: string; blocked?: boolean }> => {
      if (typeof one !== 'object' || one === null) return [];
      const entry = one as Record<string, unknown>;
      if (typeof entry['venue'] !== 'string') return [];
      return [{
        venue: entry['venue'],
        message: typeof entry['message'] === 'string' ? entry['message'] : '',
        ...(entry['blocked'] === true ? { blocked: true } : {}),
      }];
    })
    : undefined;
  return {
    running: row['running'],
    total: typeof row['total'] === 'number' ? row['total'] : 0,
    done: typeof row['done'] === 'number' ? row['done'] : 0,
    failed: typeof row['failed'] === 'number' ? row['failed'] : 0,
    pending: typeof row['pending'] === 'number' ? row['pending'] : 0,
    active: typeof row['active'] === 'number' ? row['active'] : 0,
    ...(typeof row['startedAt'] === 'number' ? { startedAt: row['startedAt'] } : {}),
    ...(typeof row['finishedAt'] === 'number' ? { finishedAt: row['finishedAt'] } : {}),
    ...(typeof row['lastError'] === 'string' ? { lastError: row['lastError'] } : {}),
    ...(failures === undefined ? {} : { failures }),
  };
}

/** 目录行形状。 */
function rowOf(value: unknown): SymbolCatalogRow | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const row = value as Record<string, unknown>;
  const ticker = typeof row['ticker'] === 'string' ? row['ticker'].trim() : '';
  const venue = typeof row['venue'] === 'string' ? row['venue'].trim() : '';
  if (ticker === '' || venue === '') return undefined;
  return {
    venue,
    ticker,
    ...(typeof row['market'] === 'string' ? { market: row['market'] } : {}),
    ...(typeof row['description'] === 'string' ? { description: row['description'] } : {}),
    ...(typeof row['type'] === 'string' ? { type: row['type'] } : {}),
    ...(typeof row['base'] === 'string' ? { base: row['base'] } : {}),
    ...(typeof row['quote'] === 'string' ? { quote: row['quote'] } : {}),
    ...(typeof row['name'] === 'string' ? { name: row['name'] } : {}),
    ...(typeof row['eventId'] === 'string' ? { eventId: row['eventId'] } : {}),
    ...(typeof row['eventTitle'] === 'string' ? { eventTitle: row['eventTitle'] } : {}),
    ...(typeof row['outcomeIndex'] === 'number' ? { outcomeIndex: row['outcomeIndex'] } : {}),
    ...(typeof row['price'] === 'number' ? { price: row['price'] } : {}),
  };
}

/** 数据源投影。 */
function sourceOf(value: unknown): SymbolSourceInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const row = value as Record<string, unknown>;
  const id = typeof row['id'] === 'string' ? row['id'] : '';
  if (id === '') return undefined;
  const label = typeof row['label'] === 'object' && row['label'] !== null
    ? row['label'] as Record<string, unknown>
    : undefined;
  const zh = typeof label?.['zh'] === 'string' && label['zh'] !== '' ? label['zh'] : id;
  const en = typeof label?.['en'] === 'string' && label['en'] !== '' ? label['en'] : id;
  const aliases = Array.isArray(row['aliases'])
    ? row['aliases'].filter((one): one is string => typeof one === 'string' && one.trim() !== '')
    : [];
  const venue = typeof row['venue'] === 'object' && row['venue'] !== null
    ? row['venue'] as Record<string, unknown>
    : undefined;
  const capabilities = typeof venue?.['capabilities'] === 'object' && venue['capabilities'] !== null
    ? venue['capabilities'] as Record<string, unknown>
    : undefined;
  return {
    id,
    label: { zh, en },
    ...(typeof row['assetClass'] === 'string' ? { assetClass: row['assetClass'] } : {}),
    ...(typeof row['marketType'] === 'string' ? { marketType: row['marketType'] } : {}),
    ...(typeof row['order'] === 'number' ? { order: row['order'] } : {}),
    ...(aliases.length === 0 ? {} : { aliases }),
    ...(venue === undefined ? {} : { venue: { capabilities: { enumerate: capabilities?.['enumerate'] === true } } }),
  };
}

/**
 * 造全市场目录端口。
 * @param options - fetch 覆盖。
 * @returns 目录端口。
 */
export function createSymbolCatalogApi(options: SymbolCatalogApiOptions = {}): SymbolCatalogPort {
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const send = async (url: string, init?: RequestInit): Promise<{
    ok: boolean;
    status: number;
    payload: unknown;
  }> => {
    try {
      const response = await doFetch(url, init);
      let payload: unknown;
      try { payload = await response.json(); } catch { payload = undefined; }
      return { ok: response.ok, status: response.status, payload };
    } catch (error) {
      return { ok: false, status: 0, payload: { message: String(error) } };
    }
  };

  return {
    async sources(): Promise<readonly SymbolSourceInfo[]> {
      // 全站共用一份(带 localStorage 与并发合并);这一层只把失败折成异常。
      const loaded = await loadSources();
      if (loaded === undefined) throw new Error('读取数据源失败');
      return loaded.sources;
    },
    async catalogSearch(q, limit, offset, venues): Promise<SymbolSearchResult> {
      const params = new URLSearchParams({ q });
      if (limit !== undefined) params.set('limit', String(limit));
      if (offset !== undefined && offset > 0) params.set('offset', String(offset));
      if (venues !== undefined) params.set('venues', venues.join(','));
      const response = await send(`/dsh-invest/catalog/search?${params.toString()}`, {
        headers: withSessionHeader({ accept: 'application/json' }),
      });
      if (!response.ok) {
        return {
          ok: false,
          code: codeOf(response.payload, 'unavailable'),
          message: messageOf(response.payload, `搜索标的目录失败(HTTP ${response.status})`),
        };
      }
      const payload = response.payload as { q?: unknown; rows?: unknown; total?: unknown; limit?: unknown; warming?: unknown };
      if (!Array.isArray(payload?.rows)) {
        return { ok: false, code: 'invalid-response', message: '核心返回的目录搜索结果形状不对' };
      }
      const rows = payload.rows.flatMap((row) => {
        const parsed = rowOf(row);
        return parsed === undefined ? [] : [parsed];
      });
      const warming = warmingOf(payload.warming);
      return {
        ok: true,
        q: typeof payload.q === 'string' ? payload.q : q,
        rows,
        total: typeof payload.total === 'number' ? payload.total : rows.length,
        limit: typeof payload.limit === 'number' ? payload.limit : (limit ?? rows.length),
        ...(warming === undefined ? {} : { warming }),
      };
    },
    async catalogStatus(): Promise<SymbolStatusResult> {
      const response = await send('/dsh-invest/catalog/status', {
        headers: withSessionHeader({ accept: 'application/json' }),
      });
      if (!response.ok) {
        return {
          ok: false,
          code: codeOf(response.payload, 'unavailable'),
          message: messageOf(response.payload, `读取目录索引状态失败(HTTP ${response.status})`),
        };
      }
      const payload = response.payload as { index?: unknown; warming?: unknown };
      if (typeof payload?.index !== 'object' || payload.index === null) {
        return { ok: false, code: 'invalid-response', message: '核心返回的目录索引状态形状不对' };
      }
      const index = payload.index as Record<string, unknown>;
      const warming = warmingOf(payload.warming);
      return {
        ok: true,
        index: {
          available: index['available'] === true,
          ...(typeof index['rows'] === 'number' ? { rows: index['rows'] } : {}),
          ...(typeof index['updatedAt'] === 'number' ? { updatedAt: index['updatedAt'] } : {}),
          ...(typeof index['message'] === 'string' ? { message: index['message'] } : {}),
        },
        ...(warming === undefined ? {} : { warming }),
      };
    },
    async catalogWarm(venues, force = false): Promise<SymbolWarmResult> {
      const params = new URLSearchParams({ venues: venues.join(',') });
      if (force) params.set('force', '1');
      const response = await send(`/dsh-invest/catalog/warm?${params.toString()}`, {
        method: 'POST',
        headers: withSessionHeader({ accept: 'application/json' }),
      });
      if (!response.ok) {
        return {
          ok: false,
          code: codeOf(response.payload, 'unavailable'),
          message: messageOf(response.payload, `启动目录预热失败(HTTP ${response.status})`),
        };
      }
      const warming = warmingOf((response.payload as { warming?: unknown })?.warming);
      if (warming === undefined) return { ok: false, code: 'invalid-response', message: '核心返回的预热状态形状不对' };
      return { ok: true, warming };
    },
  };
}

import type { SymbolQuoteTarget } from './components/symbol-search-panel.tsx';

export type { SymbolQuoteTarget } from './components/symbol-search-panel.tsx';

/** 一次报价请求最多带多少条;面板的可见窗口远小于它。 */
const QUOTE_BATCH_MAX = 200;

/**
 * 读一批标的的行情与分时(搜索列表行里的价格与迷你走势)。
 *
 * 与自选的走势列**同一条数据链**:走 `/watchlist/quotes` → 宿主的 `bar-quotes`
 * —— 1 分钟线(读不到退小时线)、沪深只留最后一个交易日、报价里带回 `spark` 与
 * `sparkAverage`。市场轴随目标一起下推(同名的 spot / 永续不会被混成一个)。
 *
 * 一次请求打整批:不再按 venue 扇出 `/tickers` + `/sparks`(前者只有声明了快照切面
 * 的源才有,后者也不带市场规则)。
 *
 * @param targets - 结构化标的;`instrumentId` 只用于对齐回包。
 * @returns 按 `instrumentId` 索引的行情;失败时是空 Map(列表少一格价格,不挡渲染)。
 */
export async function loadSymbolQuotes(
  targets: readonly SymbolQuoteTarget[],
): Promise<Map<string, WatchlistQuote>> {
  const out = new Map<string, WatchlistQuote>();
  if (targets.length === 0) return out;
  const seen = new Set<string>();
  const clean = targets
    .filter((target) => target.instrumentId.trim() !== ''
      && target.venue.trim() !== ''
      && target.ticker.trim() !== '')
    .filter((target) => {
      if (seen.has(target.instrumentId)) return false;
      seen.add(target.instrumentId);
      return true;
    })
    .slice(0, QUOTE_BATCH_MAX);
  if (clean.length === 0) return out;
  let response: Response;
  try {
    response = await fetch('/dsh-invest/watchlist/quotes', {
      method: 'POST',
      headers: withSessionHeader({ accept: 'application/json', 'content-type': 'application/json' }),
      body: JSON.stringify({
        targets: clean.map((target) => ({
          instrumentId: target.instrumentId,
          venue: target.venue,
          ticker: target.ticker,
          ...(target.market === undefined || target.market.trim() === ''
            ? {}
            : { market: target.market.trim() }),
        })),
      }),
    });
  } catch {
    return out;
  }
  if (!response.ok) return out;
  let payload: unknown;
  try { payload = await response.json(); } catch { return out; }
  const rows = (payload as { quotes?: unknown })?.quotes;
  if (!Array.isArray(rows)) return out;
  for (const raw of rows) {
    if (typeof raw !== 'object' || raw === null) continue;
    const row = raw as Record<string, unknown>;
    const id = typeof row['instrumentId'] === 'string' ? row['instrumentId'] : '';
    if (id === '' || typeof row['price'] !== 'number' || !Number.isFinite(row['price'])) continue;
    out.set(id, row as unknown as WatchlistQuote);
  }
  return out;
}
