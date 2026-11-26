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
  type CatalogRow,
} from './index.ts';
import type { Venue } from '../feed/venues.ts';
import { parseInstrument } from '../../shared/invest/identity.ts';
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

/** 换源建议最多扫多少行、最多回几条。 */
const ALTERNATIVES_SCAN_LIMIT = 200;
const ALTERNATIVES_RESULT_LIMIT = 8;

/** venue id 的形状;与核心 `venueId` 一致(小写、允许 `.` 命名空间、最多 32 字符)。 */
const VENUE_ID = /^[a-z][a-z0-9_.-]{0,31}$/;

/**
 * 同一个上游家族的根 id:`tencent` / `tencent.sh` / `tencent-1d` 是同一个源。
 * 换源建议不该把它们当成「另一个数据源」。
 * @param venueId - venue id。
 * @returns 根 id。
 */
function rootOf(venueId: string): string {
  return venueId.split(/[.-]/, 1)[0] ?? venueId;
}

/**
 * 目录行的身份:优先展示名,其次是「不是 ticker 本身」的描述。
 * @param row - 目录行。
 * @returns 名称;没有时 undefined。
 */
function nameOf(row: CatalogRow): string | undefined {
  if (row.name !== undefined && row.name.trim() !== '') return row.name.trim();
  if (row.description !== undefined && row.description.trim() !== '' && row.description !== row.ticker) {
    return row.description.trim();
  }
  return undefined;
}

/**
 * 剥掉 ticker 前面的市场键(`stock:000002` → `000002`)。
 *
 * 与 Router 的 `splitDeclaredMarket` 同一条规则:只认这个 venue 声明过的市场。
 * @param venue - 当前 venue。
 * @param ticker - 文档里的 ticker(可能带市场键)。
 * @returns 裸 ticker。
 */
function bareTickerOf(venue: Venue, ticker: string): string {
  const colon = ticker.indexOf(':');
  if (colon <= 0) return ticker;
  const head = ticker.slice(0, colon).trim().toLowerCase();
  const declared = [
    ...(venue.markets ?? []),
    ...(venue.caps?.history?.markets ?? []),
  ];
  return declared.some((key) => key.toLowerCase() === head) ? ticker.slice(colon + 1) : ticker;
}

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

  if (path === '/catalog/alternatives') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: '只接受 GET。' });
      return true;
    }
    const instrument = (url.searchParams.get('instrument') ?? '').trim();
    const parsed = parseInstrument(instrument);
    if (parsed === undefined) {
      sendJson(res, 400, { code: 'bad-args', message: 'instrument 必须是 VENUE:TICKER。' });
      return true;
    }
    const status = deps.index.status();
    if (!status.available) {
      sendJson(res, 503, { code: 'unavailable', message: status.message ?? '目录索引不可用' });
      return true;
    }
    const feed = await deps.feed();
    const venues = new Map((feed.venues ?? []).map((venue) => [venue.id, venue]));
    const current = venues.get(parsed.venue);
    if (current === undefined) {
      sendJson(res, 200, { ok: true, candidates: [] });
      return true;
    }
    const bare = bareTickerOf(current, parsed.symbol);
    const row = deps.index.symbol(parsed.venue, parsed.symbol) ?? deps.index.symbol(parsed.venue, bare);
    const name = row === undefined ? undefined : nameOf(row);
    if (row === undefined || name === undefined) {
      sendJson(res, 200, { ok: true, candidates: [] });
      return true;
    }
    /*
     * 身份判据是**名称**(目录行带名字时)或裸 ticker(没名字时):同市场类型 +
     * 同名才算同一只票。只按 ticker 猜会撞码(`000001` 是平安银行,指数源里还有
     * 别的 `000001`),而换源是用户点一下才发生的事,给错候选比给不出更糟。
     */
    const vela = (url.searchParams.get('timeframe') ?? '').trim();
    const currentRoot = rootOf(parsed.venue);
    const bareUpper = bare.toUpperCase();
    const picked = new Map<string, CatalogRow>();
    for (const candidate of deps.index.search({ q: name, limit: ALTERNATIVES_SCAN_LIMIT }).rows) {
      if (candidate.venue === parsed.venue || rootOf(candidate.venue) === currentRoot) continue;
      const candidateName = candidate.name?.trim();
      const identity = candidateName !== undefined && candidateName !== ''
        ? candidateName === name
        : candidate.ticker.toUpperCase() === bareUpper;
      if (!identity) continue;
      if (row.type !== undefined && candidate.type !== undefined && candidate.type !== row.type) continue;
      const venue = venues.get(candidate.venue);
      if (venue === undefined) continue;
      if (vela !== '' && !venue.timeframes.includes(vela)) continue;
      const previous = picked.get(candidate.venue);
      const exact = candidate.ticker.toUpperCase() === bareUpper;
      if (previous === undefined || (exact && previous.ticker.toUpperCase() !== bareUpper)) {
        picked.set(candidate.venue, candidate);
      }
    }
    /*
     * 排序:同 ticker 的优先(换源后顶栏还是同一个代码);需要 Key 的源放最后 ——
     * 没配 Key 的源点了会是一片空白,不该排在能直接用的源前面。
     */
    const keyRank = (venueId: string): number => (venues.get(venueId)?.requiresApiKey === true ? 1 : 0);
    const candidates = [...picked.values()]
      .sort((left, right) => {
        const leftExact = left.ticker.toUpperCase() === bareUpper ? 0 : 1;
        const rightExact = right.ticker.toUpperCase() === bareUpper ? 0 : 1;
        return leftExact - rightExact
          || keyRank(left.venue) - keyRank(right.venue)
          || left.venue.localeCompare(right.venue);
      })
      .slice(0, ALTERNATIVES_RESULT_LIMIT)
      .map((candidate) => {
        const venue = venues.get(candidate.venue)!;
        const multiMarket = (venue.markets?.length ?? 0) > 1;
        const target = multiMarket && candidate.market !== ''
          ? `${candidate.venue}:${candidate.market}:${candidate.ticker}`
          : `${candidate.venue}:${candidate.ticker}`;
        return {
          instrument: target,
          venue: candidate.venue,
          ticker: candidate.ticker,
          ...(candidate.market === '' ? {} : { market: candidate.market }),
          ...(candidate.type === undefined ? {} : { type: candidate.type }),
        };
      });
    sendJson(res, 200, { ok: true, name, candidates });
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
