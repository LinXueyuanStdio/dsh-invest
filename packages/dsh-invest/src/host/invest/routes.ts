/**
 * Router 的 HTTP 薄层：只做查询串解析与状态码映射。
 *
 * 路径（调用方已剥掉 `/dsh-invest`）:
 *  - `GET|HEAD /router/catalog?venue=&market=`
 *  - `GET|HEAD /router/history?instrument=&timeframe=&from=&to=&limit=`
 *
 * 业务判断全在 `router.ts`；这一层不 import `HostFeed`，因此可以用一个纯替身
 * 测全部分支。返回 `false` 表示「不是我的路径」，调用方继续走旧分派。
 *
 * @module dsh-invest/host/invest/routes
 */

import type { DataErrorCode, DataResult, InvestRouter } from './router.ts';

/** 请求的最小面（与宿主 handler 的入参兼容）。 */
export interface RouterRequest {
  readonly method?: string;
  readonly url?: string;
}

/** 响应的最小面。 */
export interface RouterResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 失败码 → HTTP 状态。 */
const STATUS: Readonly<Record<DataErrorCode, number>> = Object.freeze({
  'bad-args': 400,
  'not-covered': 404,
  'rate-limited': 429,
  'upstream-error': 502,
  cancelled: 499,
});

/** 只接受 GET/HEAD。 */
const METHODS = new Set(['GET', 'HEAD']);

/** 写一个 JSON 响应；HEAD 不写 body。 */
function write(res: RouterResponse, req: RouterRequest, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  if ((req.method ?? 'GET').toUpperCase() === 'HEAD') {
    res.end();
    return;
  }
  res.end(JSON.stringify(payload));
}

/** 读一个可选的数字查询参数；非法（给了但不是有限数）返回 undefined。 */
function numberParam(params: URLSearchParams, name: string): number | undefined {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** 可选字符串参数（空串按缺省处理）。 */
function stringParam(params: URLSearchParams, name: string): string | undefined {
  const value = params.get(name);
  return value === null || value.trim() === '' ? undefined : value;
}

/** 失败信封 → HTTP。 */
function writeResult<T>(req: RouterRequest, res: RouterResponse, result: DataResult<T>): void {
  if (!result.ok) {
    write(res, req, STATUS[result.code], result);
    return;
  }
  write(res, req, 200, result);
}

/**
 * 处理 `/router/*`。
 * @param req - 请求（`url` 已含查询串）。
 * @param res - 响应。
 * @param router - Router 面。
 * @returns 是否已处理。
 */
export async function handleRouterRoute(
  req: RouterRequest,
  res: RouterResponse,
  router: InvestRouter,
): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://router.local');
  if (url.pathname !== '/router/catalog' && url.pathname !== '/router/history' && url.pathname !== '/router/quote') return false;
  if (!METHODS.has((req.method ?? 'GET').toUpperCase())) {
    write(res, req, 405, { ok: false, code: 'bad-args', message: '只支持 GET / HEAD' });
    return true;
  }

  if (url.pathname === '/router/quote') {
    const instrument = stringParam(url.searchParams, 'instrument');
    if (instrument === undefined) {
      write(res, req, 400, { ok: false, code: 'bad-args', message: 'instrument 必填' });
      return true;
    }
    writeResult(req, res, await router.quote({ instrument }));
    return true;
  }

  if (url.pathname === '/router/catalog') {
    const venue = stringParam(url.searchParams, 'venue');
    const market = stringParam(url.searchParams, 'market');
    writeResult(req, res, await router.catalog({
      ...(venue === undefined ? {} : { venue }),
      ...(market === undefined ? {} : { market }),
    }));
    return true;
  }

  const instrument = stringParam(url.searchParams, 'instrument');
  const timeframe = stringParam(url.searchParams, 'timeframe');
  if (instrument === undefined || timeframe === undefined) {
    write(res, req, 400, { ok: false, code: 'bad-args', message: 'instrument 与 timeframe 必填' });
    return true;
  }
  const session = stringParam(url.searchParams, 'session');
  if (session !== undefined && session !== 'regular' && session !== 'extended') {
    write(res, req, 400, { ok: false, code: 'bad-args', message: 'session 只能是 regular 或 extended' });
    return true;
  }
  for (const name of ['from', 'to', 'limit']) {
    if (url.searchParams.has(name) && numberParam(url.searchParams, name) === undefined) {
      write(res, req, 400, { ok: false, code: 'bad-args', message: `${name} 必须是有限数` });
      return true;
    }
  }
  writeResult(req, res, await router.history({
    instrument,
    timeframe,
    ...(numberParam(url.searchParams, 'from') === undefined ? {} : { from: numberParam(url.searchParams, 'from')! }),
    ...(numberParam(url.searchParams, 'to') === undefined ? {} : { to: numberParam(url.searchParams, 'to')! }),
    ...(numberParam(url.searchParams, 'limit') === undefined ? {} : { limit: numberParam(url.searchParams, 'limit')! }),
    ...(session === undefined ? {} : { session }),
  }));
  return true;
}
