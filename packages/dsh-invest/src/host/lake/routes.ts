/**
 * `/dsh-invest/lake/*` 控制面。
 *
 * 只做参数校验与状态读写；真正的队列/重建在 runtime 里。所有错误走扁平
 * `{code, message}`，与既有 `/dsh-invest/*` 一致。
 *
 * @module dsh-invest/host/lake/routes
 */

import { sendError, sendJson, readBody, type HttpRequestLike, type HttpResponseLike } from './http.ts';
import type { LakeCache, SeriesKey, SeriesSummary } from './types.ts';
import type { ScopeFile } from './scope.ts';
import { lakeStats } from '../feed/lake-stats.ts';
import { ScopeConflictError } from './scope.ts';
import type { SyncStatus } from './sync.ts';
import type { VenueRegistry } from './venues/registry.ts';

const BODY_LIMIT = 256 * 1024;

/** 路由依赖。 */
export interface LakeRouteDeps {
  readonly root: string;
  readonly cache: LakeCache;
  readonly registry: VenueRegistry;
  readonly syncer: {
    status(venue?: string, marketType?: string): SyncStatus;
    pause(venue?: string): void;
    resume(venue?: string): void;
    enqueue(request: { seriesIds: readonly string[]; from: number; to: number }): number;
    cancel(id: number): boolean;
  };
  /** 读即订阅:记一次「这条序列被读过」(见 auto-subscribe.ts)。 */
  touch(key: SeriesKey, sinceMs: number): Promise<void>;
  /** 淘汰十分钟没读的自动订阅(同步周期里跑)。 */
  sweep(): Promise<void>;
  /** 当前自动订阅的序列(诊断)。 */
  autoKeys(): readonly SeriesKey[];
  readScope(): Promise<ScopeFile>;
  writeScope(scope: ScopeFile, expectedRevision?: number): Promise<ScopeFile>;
  rebuildCache(): Promise<void>;
  listSeries(query: { venue?: string; symbol?: string }): Promise<SeriesSummary[]>;
}

function queryOf(url: string | undefined): URLSearchParams {
  const index = (url ?? '').indexOf('?');
  return new URLSearchParams(index < 0 ? '' : (url ?? '').slice(index + 1));
}

function jsonOf(raw: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(raw) as unknown;
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 处理一个 `/lake/*` 请求。
 * @returns 是否已处理；未匹配返回 `false`（上层 404）。
 */
export async function handleLakeRoute(
  req: HttpRequestLike,
  res: HttpResponseLike,
  route: string,
  deps: LakeRouteDeps,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();

  if (route === '/lake/status' && (method === 'GET' || method === 'HEAD')) {
    const global = deps.syncer.status();
    const venues = deps.registry.list().flatMap((driver) => driver.marketTypes.map((marketType) => {
      const status = deps.syncer.status(driver.id, marketType);
      return {
        venue: driver.id,
        marketType,
        state: status.state,
        lastClosedBar: status.lastClosedBar,
        lagMs: status.lagMs,
        pendingJobs: status.pendingJobs,
        rateLimitedUntil: status.rateLimitedUntil,
        lastError: status.lastError,
      };
    }));
    sendJson(res, 200, {
      root: deps.root,
      readOnly: global.readOnly,
      venues,
      cache: { bytes: deps.cache.dbBytes(), series: deps.cache.seriesCount() },
      /*
       * 读侧的命中率:与 `/health` 同一个快照函数,口径只能有一份。湖如果空转,
       * 这里 `hits.lake` 会一直是 0 —— 排查时先看这个数,再看 `venues` 的 pendingJobs。
       */
      stats: lakeStats().snapshot(),
    });
    return true;
  }

  if (route === '/lake/venues' && (method === 'GET' || method === 'HEAD')) {
    sendJson(res, 200, {
      drivers: deps.registry.list().map((driver) => ({
        id: driver.id,
        marketTypes: driver.marketTypes,
        kinds: driver.kinds,
        weightPerMinute: driver.bars.limits.weightPerMinute,
      })),
    });
    return true;
  }

  if (route === '/lake/series' && (method === 'GET' || method === 'HEAD')) {
    const query = queryOf(req.url);
    const series = await deps.listSeries({
      ...(query.get('venue') === null ? {} : { venue: query.get('venue')! }),
      ...(query.get('symbol') === null ? {} : { symbol: query.get('symbol')! }),
    });
    sendJson(res, 200, { series });
    return true;
  }

  if (route === '/lake/subscriptions' && (method === 'GET' || method === 'HEAD')) {
    sendJson(res, 200, await deps.readScope());
    return true;
  }

  if (route === '/lake/subscriptions' && method === 'PUT') {
    const raw = await readBody(req, BODY_LIMIT);
    if (raw === undefined) { sendError(res, 413, 'payload-too-large', '请求体超过 256 KB。'); return true; }
    const body = jsonOf(raw);
    if (body === undefined) { sendError(res, 400, 'bad-json', '请求体不是 JSON 对象。'); return true; }
    const { validateScope } = await import('./scope.ts');
    const scope = validateScope(body);
    if (scope === undefined) { sendError(res, 400, 'bad-scope', '订阅结构不合法。'); return true; }
    try {
      sendJson(res, 200, await deps.writeScope(scope, scope.revision));
    } catch (error) {
      if (error instanceof ScopeConflictError) {
        sendError(res, 409, 'revision-conflict', error.message);
        return true;
      }
      throw error;
    }
    return true;
  }

  if (route === '/lake/backfill' && method === 'POST') {
    const raw = await readBody(req, BODY_LIMIT);
    if (raw === undefined) { sendError(res, 413, 'payload-too-large', '请求体超过 256 KB。'); return true; }
    const body = jsonOf(raw);
    const seriesIds = body?.['seriesIds'];
    const from = body?.['from'];
    const to = body?.['to'];
    if (!Array.isArray(seriesIds) || typeof from !== 'number' || typeof to !== 'number') {
      sendError(res, 400, 'bad-request', '需要 {seriesIds, from, to}。'); return true;
    }
    if (from >= to) { sendError(res, 400, 'bad-request', 'from 必须早于 to。'); return true; }
    if (seriesIds.length === 0 || seriesIds.length > 100) {
      sendError(res, 400, 'bad-request', 'seriesIds 需要 1 到 100 条。'); return true;
    }
    const id = deps.syncer.enqueue({ seriesIds: seriesIds.filter((s): s is string => typeof s === 'string'), from, to });
    sendJson(res, 202, { queued: 1, id });
    return true;
  }

  if (route === '/lake/backfill/cancel' && method === 'POST') {
    const raw = await readBody(req, BODY_LIMIT);
    const body = raw === undefined ? undefined : jsonOf(raw);
    const id = body?.['id'];
    if (typeof id !== 'number') { sendError(res, 400, 'bad-request', '需要 {id}。'); return true; }
    sendJson(res, 200, { cancelled: deps.syncer.cancel(id) });
    return true;
  }

  if ((route === '/lake/pause' || route === '/lake/resume') && method === 'POST') {
    const raw = await readBody(req, BODY_LIMIT);
    const body = raw === undefined ? undefined : jsonOf(raw);
    const venue = typeof body?.['venue'] === 'string' ? body['venue'] : undefined;
    if (route === '/lake/pause') deps.syncer.pause(venue); else deps.syncer.resume(venue);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (route === '/lake/rebuild-cache' && method === 'POST') {
    await deps.rebuildCache();
    sendJson(res, 202, { ok: true });
    return true;
  }

  return false;
}
