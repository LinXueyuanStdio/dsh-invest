/**
 * `/dsh-invest/catalog/*`:标的目录索引的 HTTP 面。
 *
 * 三条:
 *  - `GET  /catalog/search?q=&limit=&offset=&venues=` 一次查询(索引为空时回 503);
 *  - `GET  /catalog/symbol?venue=&ticker=&market=` 单标的信息(只读索引,不预热);
 *  - `GET  /catalog/status`                    索引行数/venue 数与预热进度;
 *  - `POST /catalog/warm?venues=a,b&force=1`   按需启动预热,立即返回 202。
 *
 * 路由只做参数校验与形状转换,索引与预热都在 `index.ts`/`warm.ts` 里。
 *
 * @module dsh-invest/host/catalog/routes
 */

import {
  CATALOG_SEARCH_LIMIT_DEFAULT,
  CATALOG_SEARCH_LIMIT_MAX,
  CATALOG_SEARCH_OFFSET_MAX,
  type CatalogIndex,
} from './index.ts';
import type { CatalogWarmer } from './warm.ts';
import type { HostFeed } from '../feed/index.ts';
import { isAssetClass } from '../../shared/market/ids.ts';

/** 请求面(只声明用到的字段)。 */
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
  readonly index: CatalogIndex;
  readonly warmer: CatalogWarmer;
  /** 懒解析本次请求的行情面;只有 `/catalog/warm` 需要它。 */
  readonly feed: () => Promise<HostFeed>;
}

/** 一次预热最多接受的 venue 数。 */
export const CATALOG_WARM_MAX_VENUES = 128;

/** 一次搜索最多接受的 venue 过滤项(资产类别 tab 的源子集)。 */
export const CATALOG_SEARCH_VENUES_MAX = 128;

/** venue id 的形状;与核心 `venueId` 一致(小写、允许 `.` 命名空间、最多 32 字符)。 */
const VENUE_ID = /^[a-z][a-z0-9_.-]{0,31}$/;

/** 写一个 JSON 响应。 */
function sendJson(res: CatalogResponseLike, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

/** 解析一个整数查询参数;缺省返回 undefined,非法返回 NaN。 */
function intOf(url: URL, name: string): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null) return undefined;
  const text = raw.trim();
  if (text === '') return Number.NaN;
  return Number(text);
}

/**
 * 处理一条 catalog 路径。
 * @param req - 请求面。
 * @param res - 响应面。
 * @param route - 相对路径(`/catalog/...`);也容忍带 `/dsh-invest` 前缀的全路径。
 * @param deps - 索引、预热器与本次请求的行情面。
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

  if (path === '/catalog/search') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    const status = deps.index.status();
    if (!status.available) {
      sendJson(res, 503, { code: 'unavailable', message: status.message ?? '目录索引不可用' });
      return true;
    }
    const rawLimit = intOf(url, 'limit');
    const rawOffset = intOf(url, 'offset');
    const limit = rawLimit === undefined
      ? CATALOG_SEARCH_LIMIT_DEFAULT
      : Math.min(CATALOG_SEARCH_LIMIT_MAX, Math.max(1, Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : CATALOG_SEARCH_LIMIT_DEFAULT));
    const offset = rawOffset === undefined
      ? 0
      : Math.min(CATALOG_SEARCH_OFFSET_MAX, Math.max(0, Number.isFinite(rawOffset) ? Math.trunc(rawOffset) : 0));
    /*
     * `venues` 缺席 = 全部;显式给空串 = 一个源都没有(资产类别 tab 没有对应源时
     * 直接回空页,而不是悄悄回全量)。和 warm 一样逐项校验 id 形状。
     */
    const rawVenues = url.searchParams.get('venues');
    let venues: readonly string[] | undefined;
    if (rawVenues !== null) {
      const list = rawVenues.split(',').map((one) => one.trim()).filter((one) => one !== '');
      if (list.length > CATALOG_SEARCH_VENUES_MAX) {
        sendJson(res, 400, { code: 'bad-args', message: `venues 一次最多 ${CATALOG_SEARCH_VENUES_MAX} 个。` });
        return true;
      }
      if (list.some((venue) => !VENUE_ID.test(venue))) {
        sendJson(res, 400, { code: 'bad-args', message: 'venues 里有不合法的 venue id。' });
        return true;
      }
      venues = list;
    }
    const result = deps.index.search({
      q: url.searchParams.get('q') ?? '',
      limit,
      offset,
      ...(venues === undefined ? {} : { venues }),
    });
    sendJson(res, 200, { ok: true, ...result, warming: deps.warmer.status() });
    return true;
  }

  if (path === '/catalog/symbol') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    const venue = (url.searchParams.get('venue') ?? '').trim();
    const ticker = (url.searchParams.get('ticker') ?? '').trim();
    const market = (url.searchParams.get('market') ?? '').trim();
    if (!VENUE_ID.test(venue) || ticker === '' || ticker.length > 128 || market.length > 64) {
      sendJson(res, 400, { code: 'bad-args', message: 'venue / ticker / market 不合法。' });
      return true;
    }
    const row = deps.index.symbol(venue, ticker, market === '' ? undefined : market);
    if (row === undefined) {
      sendJson(res, 404, { code: 'not-found' });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      ...(isAssetClass(row.type) ? { assetClass: row.type } : {}),
      ...(row.type === undefined ? {} : { type: row.type }),
      ...(row.market === '' ? {} : { market: row.market }),
    });
    return true;
  }

  if (path === '/catalog/status') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    sendJson(res, 200, { ok: true, index: deps.index.status(), warming: deps.warmer.status() });
    return true;
  }

  if (path === '/catalog/warm') {
    if (method !== 'POST') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 POST。' });
      return true;
    }
    const raw = (url.searchParams.get('venues') ?? '').split(',').map((one) => one.trim()).filter((one) => one !== '');
    if (raw.length === 0) {
      sendJson(res, 400, { code: 'bad-args', message: '缺少 venues 查询参数(逗号分隔)。' });
      return true;
    }
    if (raw.length > CATALOG_WARM_MAX_VENUES) {
      sendJson(res, 400, { code: 'bad-args', message: `一次最多预热 ${CATALOG_WARM_MAX_VENUES} 个 venue。` });
      return true;
    }
    if (raw.some((venue) => !VENUE_ID.test(venue))) {
      sendJson(res, 400, { code: 'bad-args', message: 'venues 里有不合法的 venue id。' });
      return true;
    }
    const status = deps.index.status();
    if (!status.available) {
      sendJson(res, 503, { code: 'unavailable', message: status.message ?? '目录索引不可用' });
      return true;
    }
    const force = url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true';
    const feed = await deps.feed();
    const warming = deps.warmer.warm([...new Set(raw)], feed, { force });
    sendJson(res, 202, { ok: true, warming });
    return true;
  }

  sendJson(res, 404, { code: 'not-found', message: `没有这条 catalog 路由:${path}` });
  return true;
}
