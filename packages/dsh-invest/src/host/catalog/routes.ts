/**
 * `/dsh-invest/catalog/*` 的 HTTP 面。
 *
 * 只做参数校验与形状转换；搜索、快照、刷新都在 CatalogService。
 *
 * @module dsh-invest/host/catalog/routes
 */

import { ASSET_CLASSES, type AssetClass } from '../../shared/market/ids.ts';
import type { CatalogRow } from '../../shared/invest/catalog.ts';
import { parseInstrumentRef } from '../../shared/invest/identity.ts';
import type { CatalogService } from './service.ts';

/** 请求面。 */
export interface CatalogRequestLike {
  readonly url?: string;
  readonly method?: string;
}

/** 响应面。 */
export interface CatalogResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 路由依赖。 */
export interface CatalogRouteDeps {
  readonly service: CatalogService;
  readonly workspace?: string;
}

const VENUE_ID = /^[a-z][a-z0-9_.-]{0,31}$/;
const LIMIT_MAX = 2_000;
const LIMIT_DEFAULT = 500;
const VENUES_MAX = 128;
const ALTERNATIVES_LIMIT = 200;
/** 一个事件的 outcome 上限:再多也不是一张叠加图能画下的量。 */
const EVENT_ROWS_MAX = 500;
const ALTERNATIVES_RESULT = 8;

function sendJson(res: CatalogResponseLike, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

function intOf(url: URL, name: string): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null) return undefined;
  const value = Number(raw.trim());
  return Number.isFinite(value) ? value : Number.NaN;
}

function venuesOf(url: URL): readonly string[] | undefined | 'bad' {
  const raw = url.searchParams.get('venues');
  if (raw === null) return undefined;
  const list = raw.split(',').map((one) => one.trim()).filter((one) => one !== '');
  if (list.length > VENUES_MAX || list.some((one) => !VENUE_ID.test(one))) return 'bad';
  return list;
}

function classesOf(url: URL): readonly AssetClass[] | 'bad' {
  const raw = url.searchParams.get('classes');
  if (raw === null) return [];
  const list = raw.split(',').map((one) => one.trim()).filter((one) => one !== '');
  if (list.some((one) => !(ASSET_CLASSES as readonly string[]).includes(one))) return 'bad';
  return list as AssetClass[];
}

function nameOf(row: CatalogRow): string | undefined {
  if (row.name !== undefined && row.name.trim() !== '') return row.name.trim();
  if (row.description !== undefined && row.description.trim() !== '' && row.description !== row.ticker) {
    return row.description.trim();
  }
  return undefined;
}

/** 兼容旧客户端的 status 形状；sources 只在显式要求时返回。 */
function statusBody(service: CatalogService, withSources = false): Record<string, unknown> {
  const slots = service.slots();
  const rows = slots.reduce((sum, slot) => sum + slot.rows, 0);
  const byVenue = new Map<string, { rows: number; fetchedAt: number }>();
  for (const slot of slots) {
    const current = byVenue.get(slot.venue) ?? { rows: 0, fetchedAt: 0 };
    byVenue.set(slot.venue, {
      rows: current.rows + slot.rows,
      fetchedAt: Math.max(current.fetchedAt, slot.asOf),
    });
  }
  const scheduler = service.scheduler();
  const running = scheduler.active > 0;
  return {
    ok: true,
    revision: service.revision(),
    slots,
    ...(withSources ? { sources: service.report().sources } : {}),
    scheduler,
    index: {
      available: service.available(),
      rows,
      venues: [...byVenue.entries()].map(([venue, value]) => ({ venue, ...value })),
    },
    warming: {
      running,
      total: slots.length,
      done: slots.filter((slot) => slot.blocked === true
        || (slot.state !== 'refreshing' && slot.state !== 'failed')).length,
      failed: slots.filter((slot) => slot.state === 'failed' && slot.blocked !== true).length,
      blocked: slots.filter((slot) => slot.blocked === true).length,
      pending: scheduler.pending,
      active: scheduler.active,
      failures: slots
        .filter((slot) => slot.lastError !== undefined)
        .map((slot) => ({
          venue: slot.id,
          message: slot.lastError!.message,
          ...(slot.blocked === true ? { blocked: true } : {}),
        })),
    },
  };
}

/**
 * 处理一条 catalog 路径。
 * @param req - 请求。
 * @param res - 响应。
 * @param route - 相对路径。
 * @param deps - 服务。
 * @returns 是否接管。
 */
export async function handleCatalogRoute(
  req: CatalogRequestLike,
  res: CatalogResponseLike,
  route: string,
  deps: CatalogRouteDeps,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();
  const url = new URL(req.url ?? route, 'http://dsh-invest.local');
  const path = url.pathname.startsWith('/dsh-invest/')
    ? url.pathname.slice('/dsh-invest'.length)
    : url.pathname;
  if (path !== '/catalog' && !path.startsWith('/catalog/')) return false;
  const service = deps.service;

  if (path === '/catalog/search') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    if (!service.available()) {
      sendJson(res, 503, { code: 'unavailable', message: '目录索引不可用' });
      return true;
    }
    const venues = venuesOf(url);
    const classes = classesOf(url);
    if (venues === 'bad' || classes === 'bad') {
      sendJson(res, 400, { code: 'bad-args', message: 'venues/classes 不合法。' });
      return true;
    }
    const limit = intOf(url, 'limit');
    const offset = intOf(url, 'offset');
    const page = service.search({
      q: url.searchParams.get('q') ?? '',
      limit: limit === undefined ? LIMIT_DEFAULT : Math.min(LIMIT_MAX, Math.max(1, Math.trunc(limit))),
      ...(url.searchParams.get('cursor') === null ? {} : { cursor: url.searchParams.get('cursor')! }),
      ...(offset === undefined ? {} : { offset: Math.max(0, Math.trunc(offset)) }),
      ...(venues === undefined ? {} : { venues }),
      ...(classes.length === 0 ? {} : { classes }),
    });
    sendJson(res, 200, { ok: true, ...page });
    return true;
  }

  if (path === '/catalog/event') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    const venue = (url.searchParams.get('venue') ?? '').trim();
    const ticker = (url.searchParams.get('ticker') ?? '').trim();
    const market = (url.searchParams.get('market') ?? '').trim();
    if (!VENUE_ID.test(venue) || ticker === '' || ticker.length > 128) {
      sendJson(res, 400, { code: 'bad-args', message: 'venue / ticker 不合法。' });
      return true;
    }
    const rows = service.eventRows(venue, ticker, market === '' ? undefined : market);
    if (rows === undefined) {
      sendJson(res, 404, { code: 'not-found' });
      return true;
    }
    sendJson(res, 200, { ok: true, rows: rows.slice(0, EVENT_ROWS_MAX) });
    return true;
  }

  if (path === '/catalog/instrument' || path === '/catalog/symbol') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    const venue = (url.searchParams.get('venue') ?? '').trim();
    const ticker = (url.searchParams.get('ticker') ?? '').trim();
    const market = (url.searchParams.get('market') ?? '').trim();
    if (!VENUE_ID.test(venue) || ticker === '' || ticker.length > 128) {
      sendJson(res, 400, { code: 'bad-args', message: 'venue / ticker 不合法。' });
      return true;
    }
    const hit = service.get({
      venue, ticker, ...(market === '' ? {} : { market }),
    });
    if (hit === undefined) {
      sendJson(res, 404, { code: 'not-found' });
      return true;
    }
    sendJson(res, 200, { ok: true, ...hit.row, asOf: hit.asOf, stale: hit.stale, generation: hit.generation });
    return true;
  }

  if (path === '/catalog/slots' || path === '/catalog/status') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    sendJson(res, 200, statusBody(service, url.searchParams.get('sources') === '1'));
    return true;
  }

  if (path === '/catalog/warm') {
    if (method !== 'POST') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 POST。' });
      return true;
    }
    /*
     * 预热只回报后台刷新到哪了,不排队。前台只读数据库:全量目录一次要走几十页,
     * 让一次页面加载顺带起刷新,请求会被拖到分钟级,而且与后台定时任务撞车。
     */
    sendJson(res, 202, {
      ok: true,
      accepted: [],
      skipped: [],
      warming: statusBody(service)['warming'],
    });
    return true;
  }

  if (path === '/catalog/refresh') {
    if (method !== 'POST') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 POST。' });
      return true;
    }
    let body: Record<string, unknown> = {};
    try {
      body = (req as { body?: unknown }).body as Record<string, unknown> ?? {};
    } catch {
      body = {};
    }
    const queryVenues = (url.searchParams.get('venues') ?? '').split(',').map((one) => one.trim()).filter((one) => one !== '');
    const querySlots = (url.searchParams.get('slots') ?? '').split(',').map((one) => one.trim()).filter((one) => one !== '');
    const bodySlots = Array.isArray(body['slots']) ? body['slots'].filter((one): one is string => typeof one === 'string') : [];
    const slots = [...new Set([...queryVenues, ...querySlots, ...bodySlots])];
    if (slots.length === 0) {
      sendJson(res, 400, { code: 'bad-args', message: '缺少 slots/venues。' });
      return true;
    }
    const force = url.searchParams.get('force') === '1' || body['force'] === true;
    const accepted = service.refresh(slots, {
      force,
      ...(deps.workspace === undefined ? {} : { workspace: deps.workspace }),
    });
    sendJson(res, 202, {
      ok: true, ...accepted,
      warming: statusBody(service)['warming'],
    });
    return true;
  }

  if (path === '/catalog/alternatives') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    /*
     * 结构化优先：`venue`+`ticker`+`market` 是调用方手里那份身份。`instrument`
     * 只给外部调用者留的串入口，拆出来的市场段也进查询，不再把 `etf:000021`
     * 整段当 ticker 去目录里比。
     */
    const venue = (url.searchParams.get('venue') ?? '').trim();
    const ticker = (url.searchParams.get('ticker') ?? '').trim();
    const market = (url.searchParams.get('market') ?? '').trim();
    const parsed = venue !== '' && ticker !== ''
      ? { venue, ticker, ...(market === '' ? {} : { market }) }
      : parseInstrumentRef((url.searchParams.get('instrument') ?? '').trim());
    if (parsed === undefined) {
      sendJson(res, 400, { code: 'bad-args', message: 'instrument 或 venue+ticker 必填。' });
      return true;
    }
    const row = service.get({
      venue: parsed.venue,
      ticker: parsed.ticker,
      ...(parsed.market === undefined ? {} : { market: parsed.market }),
    })?.row;
    const name = row === undefined ? undefined : nameOf(row);
    if (row === undefined || name === undefined) {
      sendJson(res, 200, { ok: true, candidates: [] });
      return true;
    }
    const picked = new Map<string, CatalogRow & { venue: string }>();
    for (const candidate of service.search({ q: name, limit: ALTERNATIVES_LIMIT }).rows) {
      if (candidate.venue === parsed.venue) continue;
      const candidateName = nameOf(candidate);
      if (candidateName !== name) continue;
      if (row.type !== undefined && candidate.type !== undefined && candidate.type !== row.type) continue;
      if (!picked.has(candidate.venue)) picked.set(candidate.venue, candidate);
    }
    const candidates = [...picked.values()].slice(0, ALTERNATIVES_RESULT).map((candidate) => ({
      instrument: candidate.market === undefined || candidate.market === ''
        ? `${candidate.venue}:${candidate.ticker}`
        : `${candidate.venue}:${candidate.market}:${candidate.ticker}`,
      venue: candidate.venue,
      ticker: candidate.ticker,
      ...(candidate.market === undefined || candidate.market === '' ? {} : { market: candidate.market }),
      ...(candidate.type === undefined ? {} : { type: candidate.type }),
    }));
    sendJson(res, 200, { ok: true, name, candidates });
    return true;
  }

  sendJson(res, 404, { code: 'not-found', message: `没有这条 catalog 路由:${path}` });
  return true;
}
