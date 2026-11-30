/**
 * 通用 symbol search 的目录 HTTP 客户端(全市场)。
 *
 * 自选页用自己的 `WatchlistApi`(它本来就有这些方法);首页没有自选 API,用这里
 * 造一份只含目录面的端口。路由与自选弹窗完全相同,会话/工作区头走核心的
 * `withSessionHeader()`。
 *
 * @module dsh-invest/client/symbol-catalog
 */

import { instrumentId } from '../shared/market/ids.ts';
import { withSessionHeader } from './session.ts';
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
    ? row['failures'].flatMap((one): Array<{ venue: string; message: string }> => {
      if (typeof one !== 'object' || one === null) return [];
      const entry = one as Record<string, unknown>;
      if (typeof entry['venue'] !== 'string') return [];
      return [{ venue: entry['venue'], message: typeof entry['message'] === 'string' ? entry['message'] : '' }];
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
      const response = await send('/dsh-invest/sources', { headers: withSessionHeader({ accept: 'application/json' }) });
      if (!response.ok) throw new Error(messageOf(response.payload, `读取数据源失败(HTTP ${response.status})`));
      const rows = (response.payload as { sources?: unknown })?.sources;
      if (!Array.isArray(rows)) throw new Error('数据源列表形状不对');
      return rows.flatMap((row) => {
        const parsed = sourceOf(row);
        return parsed === undefined ? [] : [parsed];
      });
    },
    async symbols(venue: string): Promise<ReadonlyArray<{ ticker: string; market?: string; description?: string; type?: string }>> {
      const out: Array<{ ticker: string; market?: string; description?: string; type?: string }> = [];
      let offset = 0;
      while (offset < SYMBOLS_CLIENT_MAX) {
        const response = await send(
          `/dsh-invest/data/${encodeURIComponent(venue)}/symbols?limit=${SYMBOLS_PAGE_LIMIT}&offset=${offset}`,
          { headers: withSessionHeader({ accept: 'application/json' }) },
        );
        if (!response.ok) throw new Error(messageOf(response.payload, `读取标的目录失败(HTTP ${response.status})`));
        const page = symbolsPageOf(response.payload);
        if (page.rows.length === 0) break;
        for (const row of page.rows) {
          const ticker = typeof row['ticker'] === 'string' ? row['ticker'].trim() : '';
          if (ticker === '') continue;
          out.push({
            ticker,
            ...(typeof row['market'] === 'string' && row['market'].trim() !== '' ? { market: row['market'].trim() } : {}),
            ...(typeof row['description'] === 'string' ? { description: row['description'] } : {}),
            ...(typeof row['type'] === 'string' ? { type: row['type'] } : {}),
          });
        }
        if (page.nextOffset === null || page.nextOffset <= offset) break;
        offset = page.nextOffset;
      }
      return out;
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

/** `/data/:venue/symbols` 一页取多少行(与宿主的上限一致)。 */
export const SYMBOLS_PAGE_LIMIT = 2_000;

/**
 * 客户端最多翻这么多行。
 *
 * 全量目录(预测市场十几万行)不是一个列表控件能装下的量;要搜全量走
 * `/catalog/search`。这个上限只保护客户端内存,不是目录的上限。
 */
export const SYMBOLS_CLIENT_MAX = 10_000;

/** 一页标的与下一页的游标。 */
export interface SymbolsPage {
  readonly rows: ReadonlyArray<Record<string, unknown>>;
  /** null = 到底了。 */
  readonly nextOffset: number | null;
}

/**
 * 解析 `/data/:venue/symbols` 的一页。
 * @param payload - 响应正文。
 * @returns 行与下一页偏移;旧宿主没有 `nextOffset` 时视为到底。
 */
export function symbolsPageOf(payload: unknown): SymbolsPage {
  const record = typeof payload === 'object' && payload !== null ? payload as Record<string, unknown> : undefined;
  const rows = Array.isArray(record?.['symbols'])
    ? (record!['symbols'] as readonly unknown[]).filter((one): one is Record<string, unknown> =>
      typeof one === 'object' && one !== null)
    : [];
  const next = record?.['nextOffset'];
  return {
    rows,
    nextOffset: typeof next === 'number' && Number.isFinite(next) && next >= 0 ? next : null,
  };
}

/** 一次 sparkline 请求最多几个标的(与 `/data/:venue/sparks` 的上限一致)。 */
const SPARK_BATCH = 50;

/** 近 24 小时的 1h 收盘价。 */
const SPARK_BARS = 24;

/**
 * 读一批 `venue:ticker` 的 24h 快照,给 symbol search 的左/右列表填价格。
 *
 * 与自选的 quotes 不是同一条路由:这里按 venue 打 `/data/:venue/tickers`,再按
 * venue 补一条 `/data/:venue/sparks`(近 24 小时 × 1h 收盘价)给行内迷你走势。
 * 两段都失败/不覆盖时直接跳过 —— 结果里少一个价格,不挡列表。
 * @param ids - `venue:ticker` 列表。
 * @returns 按 instrumentId 索引的行情。
 */
export async function loadSymbolQuotes(ids: readonly string[]): Promise<Map<string, WatchlistQuote>> {
  const byVenue = new Map<string, string[]>();
  for (const id of ids) {
    const colon = id.indexOf(':');
    if (colon <= 0 || colon === id.length - 1) continue;
    const venue = id.slice(0, colon);
    const ticker = id.slice(colon + 1);
    const list = byVenue.get(venue) ?? [];
    list.push(ticker);
    byVenue.set(venue, list);
  }
  const out = new Map<string, WatchlistQuote>();
  await Promise.all([...byVenue].map(async ([venue, tickers]) => {
    let response: Response;
    try {
      response = await fetch(
        `/dsh-invest/data/${encodeURIComponent(venue)}/tickers?tickers=${encodeURIComponent(tickers.join(','))}`,
        { headers: withSessionHeader({ accept: 'application/json' }) },
      );
    } catch {
      return;
    }
    if (!response.ok) return;
    let payload: unknown;
    try { payload = await response.json(); } catch { return; }
    const rows = (payload as { tickers?: unknown })?.tickers ?? (payload as { rows?: unknown })?.rows;
    if (!Array.isArray(rows)) return;
    for (const raw of rows) {
      if (typeof raw !== 'object' || raw === null) continue;
      const row = raw as Record<string, unknown>;
      const ticker = typeof row['ticker'] === 'string' ? row['ticker'] : '';
      const price = typeof row['price'] === 'number' ? row['price'] : undefined;
      const pct = typeof row['changePct'] === 'number' ? row['changePct'] : undefined;
      if (ticker === '' || price === undefined) continue;
      const change = pct ?? 0;
      const prevClose = change === -100 ? price : price / (1 + change / 100);
      const id = instrumentId(`${venue}:${ticker}`);
      out.set(`${venue}:${ticker}`, {
        instrumentId: id,
        price,
        prevClose,
        pct: change,
        chg: price - prevClose,
        providerId: venue,
        asOf: Date.now(),
        fetchedAt: Date.now(),
        stale: false,
      });
    }
  }));
  await Promise.all([...byVenue].map(async ([venue, tickers]) => {
    const groups: string[][] = [];
    for (let index = 0; index < tickers.length; index += SPARK_BATCH) {
      groups.push(tickers.slice(index, index + SPARK_BATCH));
    }
    await Promise.all(groups.map(async (group) => {
      const query = new URLSearchParams({
        tickers: group.join(','),
        timeframe: '60',
        limit: String(SPARK_BARS),
      });
      let response: Response;
      try {
        response = await fetch(
          `/dsh-invest/data/${encodeURIComponent(venue)}/sparks?${query.toString()}`,
          { headers: withSessionHeader({ accept: 'application/json' }) },
        );
      } catch {
        return;
      }
      if (!response.ok) return;
      let payload: unknown;
      try { payload = await response.json(); } catch { return; }
      const series = (payload as { series?: unknown })?.series;
      if (!Array.isArray(series)) return;
      for (const raw of series) {
        if (typeof raw !== 'object' || raw === null) continue;
        const row = raw as Record<string, unknown>;
        const ticker = typeof row['ticker'] === 'string' ? row['ticker'] : '';
        const close = Array.isArray(row['close'])
          ? row['close'].filter((one): one is number => typeof one === 'number' && Number.isFinite(one))
          : [];
        if (ticker === '' || close.length < 2) continue;
        const key = `${venue}:${ticker}`;
        const quote = out.get(key);
        if (quote === undefined) continue;
        out.set(key, { ...quote, spark: close });
      }
    }));
  }));
  return out;
}
