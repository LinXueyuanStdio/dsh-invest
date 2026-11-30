/**
 * 目录读取的共享客户端:把宿主 `/catalog/search` 的翻页、预热状态与
 * `/data/:venue/symbols` 兜底收在一处。
 *
 * 只认 wire 形状,不认行类型 —— 图表侧读 Vela 索引,票据侧用这里的 HTTP;
 * 两边共享的是「一页目录行」而不是数据源。
 *
 * @module dsh-invest/client/chart/symbol-search/catalog
 */

import { withSessionHeader } from '../../session.ts';

/** 一次目录查询最多取多少行;宿主上限是 2000。 */
const PAGE_LIMIT = 2000;

/** 最多翻多少页;40k 行足够覆盖单 venue 的目录,也挡住坏 total 的无限翻页。 */
const MAX_PAGES = 20;

/** 索引预热进度(宿主 `/catalog/*` 的 warming 切面)。 */
export interface CatalogWarming {
  readonly running: boolean;
  readonly done: number;
  readonly total: number;
}

/** 一次目录读取的结果:wire 行 + 可选的预热状态。 */
export interface CatalogSnapshot {
  readonly rows: readonly Record<string, unknown>[];
  readonly warming?: CatalogWarming;
}

/** 目录读取入参。 */
export interface CatalogReadOptions {
  readonly venue: string;
  readonly fetch?: typeof fetch;
}

/**
 * 把 wire 上的 warming 收窄成弹窗需要的形状。
 * @param value - `/catalog/search` 或 `/catalog/status` 的 warming 字段。
 * @returns 可用的进度;形状不对时 undefined。
 */
export function warmingOf(value: unknown): CatalogWarming | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  if (typeof row['running'] !== 'boolean') return undefined;
  return {
    running: row['running'],
    done: typeof row['done'] === 'number' ? row['done'] : 0,
    total: typeof row['total'] === 'number' ? row['total'] : 0,
  };
}

/**
 * 取一段 wire 行:优先 `rows`,旧宿主/兜底用 `symbols`。
 * @param value - 响应体。
 * @returns 行数组(非对象项丢掉)。
 */
export function rowsOf(value: unknown): readonly Record<string, unknown>[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
  const rows = (value as { rows?: unknown }).rows;
  if (Array.isArray(rows)) {
    return rows.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row));
  }
  const symbols = (value as { symbols?: unknown }).symbols;
  return Array.isArray(symbols)
    ? symbols.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row))
    : [];
}

/**
 * 读一个市场的目录。先走聚合搜索(带描述),按 offset 翻完;空/失败再看该
 * venue 的 symbols。两条路都失败时抛错:调用方要能区分「目录为空」与「读取失败」。
 * @param options - 市场与 fetch。
 * @returns wire 行与预热状态。
 */
export async function readCatalog(options: CatalogReadOptions): Promise<CatalogSnapshot> {
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const headers = withSessionHeader();
  let failure: unknown;
  let warming: CatalogWarming | undefined;
  const collected: Record<string, unknown>[] = [];
  let offset = 0;
  let cursor: string | undefined;
  let total = 0;
  let lastPage = '';

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      venues: options.venue,
      limit: String(PAGE_LIMIT),
    });
    if (cursor === undefined) params.set('offset', String(offset));
    else params.set('cursor', cursor);
    try {
      const response = await doFetch(`/dsh-invest/catalog/search?${params.toString()}`, { headers });
      if (!response.ok) {
        failure = new Error(`目录搜索 HTTP ${response.status}`);
        break;
      }
      const body = await response.json() as Record<string, unknown>;
      const rows = rowsOf(body);
      warming = warmingOf(body['warming']) ?? warming;
      const pageKey = `${String(rows[0]?.['ticker'] ?? '')}:${String(rows[rows.length - 1]?.['ticker'] ?? '')}:${rows.length}`;
      if (cursor === undefined && offset > 0 && pageKey === lastPage) break;
      lastPage = pageKey;
      collected.push(...rows);
      total = typeof body['total'] === 'number' ? body['total'] : offset + rows.length;
      const nextCursor = typeof body['nextCursor'] === 'string' && body['nextCursor'] !== ''
        ? body['nextCursor']
        : undefined;
      if (nextCursor === undefined) {
        offset += rows.length;
        if (rows.length === 0 || offset >= total) break;
      } else {
        cursor = nextCursor;
        if (rows.length === 0) break;
      }
    } catch (error) {
      failure = error;
      break;
    }
  }

  if (collected.length > 0) {
    return { rows: collected, ...(warming === undefined ? {} : { warming }) };
  }

  try {
    const response = await doFetch(`/dsh-invest/data/${encodeURIComponent(options.venue)}/symbols`, { headers });
    if (!response.ok) throw new Error(`目录读取 HTTP ${response.status}`);
    const mapped = rowsOf(await response.json());
    if (mapped.length === 0 && failure !== undefined) throw failure;
    return { rows: mapped, ...(warming === undefined ? {} : { warming }) };
  } catch (error) {
    throw failure ?? error;
  }
}

/** 全市场目录读取入参。 */
export interface CatalogAllReadOptions {
  readonly fetch?: typeof fetch;
  /** 一次取多少行(宿主上限 2000);缺省 2000。 */
  readonly limit?: number;
}

/** 全市场目录:所有 venue 的行与可选的预热状态。 */
export interface CatalogAllSnapshot {
  readonly rows: readonly Record<string, unknown>[];
  readonly warming?: CatalogWarming;
}

/**
 * 读全市场目录(不带 `q`,靠 keyset 游标翻完)。
 *
 * 图表侧直接读 Vela 的共享索引,不经过这里;首页没有图表,用这条把同一个契约的
 * 目录拉成 `SymbolRow[]`,交给 `createSymbolSearch` 做客户端筛选与虚拟滚动。
 * @param options - fetch 覆盖与单页行数。
 * @returns 所有行(可能为空)与预热状态;失败抛错,调用方画重试。
 */
export async function readAllCatalog(options: CatalogAllReadOptions = {}): Promise<CatalogAllSnapshot> {
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const headers = withSessionHeader();
  const limit = Math.min(2000, Math.max(1, Math.trunc(options.limit ?? 2000)));
  const collected: Record<string, unknown>[] = [];
  let warming: CatalogWarming | undefined;
  let offset = 0;
  let cursor: string | undefined;
  let lastPage = '';

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor === undefined) params.set('offset', String(offset));
    else params.set('cursor', cursor);
    const response = await doFetch(`/dsh-invest/catalog/search?${params.toString()}`, { headers });
    if (!response.ok) throw new Error(`目录搜索 HTTP ${response.status}`);
    const body = await response.json() as Record<string, unknown>;
    const rows = rowsOf(body);
    warming = warmingOf(body['warming']) ?? warming;
    const pageKey = `${String(rows[0]?.['venue'] ?? '')}:${String(rows[0]?.['ticker'] ?? '')}:${String(rows[rows.length - 1]?.['ticker'] ?? '')}:${rows.length}`;
    if (page > 0 && pageKey === lastPage) break;
    lastPage = pageKey;
    collected.push(...rows);
    const total = typeof body['total'] === 'number' ? body['total'] : undefined;
    const nextCursor = typeof body['nextCursor'] === 'string' && body['nextCursor'] !== ''
      ? body['nextCursor']
      : undefined;
    if (nextCursor === undefined) {
      cursor = undefined;
      offset = collected.length;
      if (rows.length === 0) break;
      if (total !== undefined && offset >= total) break;
      if (total === undefined && rows.length < limit) break;
    } else {
      if (nextCursor === cursor) break;
      cursor = nextCursor;
      if (rows.length === 0) break;
    }
  }

  return { rows: collected, ...(warming === undefined ? {} : { warming }) };
}
