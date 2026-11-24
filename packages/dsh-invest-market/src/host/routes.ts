/**
 * `/dsh-invest-market/*` 的 HTTP 面：行情快照缓存的整表读与整批写，加一个健康面。
 *
 * 页面读数据走 dataset 推送（WS），**不**轮询这里；这里只有两条：
 *
 *  · `GET  /cache`   ← 页面启动时的一次性种子（上次看到的九条数据）
 *  · `PUT  /cache`   ← 页面收到新帧后的批量写回（最多 {@link MARKET_CACHE_WRITE_LIMIT} 条）
 *  · `GET  /health`  ← 库在哪、在不在（诊断用；不读表）
 *
 * 前缀路由**必须答满**：webServer 的 prefix handler 不看返回值，谁都不写响应就是挂住
 * 连接。所以前缀下不认识的路径在这里回 404（而不是 `false`）；`false` 只留给前缀之外
 * 的路径 —— 而载体把前缀剥掉之后交给我们的相对路径，由 `src/index.ts` 的包装器兜底 404。
 *
 * 本机判据**复制**核心的取值而不是 import：子插件不横向依赖核心之外的包，而「本机」
 * 这件事只有一个定义。读不到 `remoteAddress` 时拒绝 —— 不做「读不到就放行」的降级。
 *
 * @module dsh-invest-market/host/routes
 */

import { existsSync } from 'node:fs';
import type { MarketCacheDb } from './dataset-cache.ts';

/** 本插件在宿主路由表里的前缀（与包名一致，改它等于换接口）。 */
export const MARKET_ROUTE_PREFIX = '/dsh-invest-market';

/**
 * 快照缓存的路径（浏览器半写死同一份；它是契约，不是巧合）。
 *
 * 写成字面量而不是拼接：产物自检要在 host 包里看到完整的路由字符串。与
 * `MARKET_ROUTE_PREFIX + '/cache'` 的一致性由测试钉住。
 */
export const MARKET_CACHE_PATH = '/dsh-invest-market/cache';

/**
 * 缓存写回的请求体上限。
 *
 * 单条载荷上限 256 KiB、一次最多 8 条，理论上限 2 MiB；这里给同样的硬顶，既不放任
 * 客户端把整页数据无限塞进来，也不因为一份大分时快照就回 413。
 */
export const MARKET_CACHE_BODY_LIMIT = 2 * 1024 * 1024;

/** 请求的最小面（宿主 handler 的入参兼容）。 */
export interface MarketRouteRequest {
  readonly method?: string;
  readonly url?: string;
  /** 本机门的判据；读不到时按「不是本机」处理。 */
  readonly socket?: { readonly remoteAddress?: string };
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  destroy?(): void;
}

/** 响应的最小面。 */
export interface MarketRouteResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 这条路由要的依赖；路由自己不建库。 */
export interface MarketRouteDeps {
  /** 快照缓存；旧宿主/测试可以不装，路由回 503。 */
  readonly cache?: MarketCacheDb;
  /** 缓存库文件的绝对路径（健康面要如实报它在哪、在不在）。 */
  readonly cacheFile?: string;
  /** 诊断出口（目前只用于请求体读取失败这类不该静默的事）；缺省静默。 */
  readonly warn?: (message: string) => void;
}

/** 认领的路径。别的路径一律返回 `false`，不写响应。 */
const KNOWN_PATHS = new Set(['/cache', '/health']);

/** 请求体读取的四种结论。`none` = 这条请求根本没有流（测试替身/无体 GET）。 */
type BodyResult =
  | { readonly status: 'ok'; readonly text: string }
  | { readonly status: 'none' }
  | { readonly status: 'too-large' }
  | { readonly status: 'unreadable' };

/**
 * 本机判据（与核心 `src/index.ts` 的 `isLoopback` 同一份取值）。
 * @param req - 请求面。
 * @returns 来自本机时为 true。
 */
function isLoopback(req: MarketRouteRequest): boolean {
  const address = req.socket?.remoteAddress ?? '';
  return address === '127.0.0.1'
    || address === '::1'
    || address === '::ffff:127.0.0.1'
    || address === '::ffff:7f00:1';
}

/** 请求 url 的路径部分（不含 query）。 */
function pathOf(raw: string | undefined): string {
  const path = (raw ?? '/').split('?')[0] ?? '';
  return path === '' ? '/' : path;
}

/**
 * 这条请求是不是落在本插件的前缀下。
 *
 * 前缀用整段比较：`/dsh-invest-market-other` 不会被误认成我们的路径。
 * @param raw - `req.url`。
 * @returns 严格等于前缀或以 `前缀/` 开头时为 true。
 */
function isUnderPrefix(raw: string | undefined): boolean {
  const path = pathOf(raw);
  return path === MARKET_ROUTE_PREFIX || path.startsWith(`${MARKET_ROUTE_PREFIX}/`);
}

/**
 * 把请求 url 归一到本插件前缀之后的路径。
 *
 * 载体两种形态都给过：相对路径（`/cache`，宿主已按前缀派发）与含前缀的全路径（带
 * query）。两者都要认，否则「有的宿主能读、有的 404」。
 * @param raw - `req.url`。
 * @returns 归一后的路径（不含 query）；空路径是 `/`。
 */
function routeOf(raw: string | undefined): string {
  const path = pathOf(raw);
  const relative = path === MARKET_ROUTE_PREFIX
    ? ''
    : path.startsWith(`${MARKET_ROUTE_PREFIX}/`)
      ? path.slice(MARKET_ROUTE_PREFIX.length)
      : path;
  return relative === '' ? '/' : relative;
}

/** 写一个 JSON 响应。HEAD 回同样的头、不写 body。 */
function write(
  req: MarketRouteRequest,
  res: MarketRouteResponse,
  status: number,
  payload: unknown,
): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  // 缓存是活数据：中间层缓存一份旧快照，表现就是「刷新了还是旧值」。
  res.setHeader('cache-control', 'no-store');
  if ((req.method ?? 'GET').toUpperCase() === 'HEAD') {
    res.end();
    return;
  }
  res.end(JSON.stringify(payload));
}

/** 失败信封：调用方只按 `code` 分支。 */
function fail(
  req: MarketRouteRequest,
  res: MarketRouteResponse,
  status: number,
  code: string,
  message: string,
): void {
  write(req, res, status, { ok: false, code, message });
}

/**
 * 回一条 404 —— 前缀下不认识的路径、以及包装器兜底都走这里，JSON/头的形状只有一份。
 * @param req - 请求（决定 HEAD 是否写 body）。
 * @param res - 响应。
 */
export function writeMarketNotFound(req: MarketRouteRequest, res: MarketRouteResponse): void {
  write(req, res, 404, { ok: false, code: 'not-found', message: '没有这条 dsh-invest-market 路由。' });
}

/** 服务/DB 抛的东西 → HTTP 状态与码。 */
function failureOf(error: unknown): { readonly status: number; readonly code: string } {
  const coded = error as { code?: unknown } | null | undefined;
  if (coded?.code === 'bad-args') return { status: 400, code: 'bad-args' };
  return { status: 503, code: 'storage-unavailable' };
}

/** 读请求体，带硬上限。 */
function readBody(req: MarketRouteRequest, limit: number = MARKET_CACHE_BODY_LIMIT): Promise<BodyResult> {
  if (typeof req.on !== 'function') return Promise.resolve({ status: 'none' });
  const on = req.on.bind(req);
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    let settled = false;
    const settle = (result: BodyResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    on('data', (chunk: unknown) => {
      // 判过超限以后不再攒内存：剩下的块照收（让连接能结束）但直接丢掉。
      if (settled) return;
      const bytes = chunk instanceof Uint8Array
        ? chunk
        : new TextEncoder().encode(typeof chunk === 'string' ? chunk : String(chunk));
      size += bytes.byteLength;
      if (size > limit) {
        settle({ status: 'too-large' });
        return;
      }
      chunks.push(bytes);
    });
    on('end', () => {
      const merged = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      settle({ status: 'ok', text: new TextDecoder().decode(merged) });
    });
    on('error', () => { settle({ status: 'unreadable' }); });
    on('aborted', () => { settle({ status: 'unreadable' }); });
  });
}

/** 解析一个 JSON 对象请求体。 */
function parseBody(
  body: Extract<BodyResult, { status: 'ok' }>,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  const text = body.text.trim();
  if (text === '') return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** 异常 → 一句可读文本。 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 处理 `/dsh-invest-market/*`。
 * @param req - 请求。
 * @param res - 响应。
 * @param deps - 缓存与诊断出口。
 * @returns 是否已处理；不是本插件的路径时 `false`，且不写响应。
 */
export async function handleMarketRoute(
  req: MarketRouteRequest,
  res: MarketRouteResponse,
  deps: MarketRouteDeps,
): Promise<boolean> {
  const route = routeOf(req.url);
  const known = KNOWN_PATHS.has(route);
  // 前缀之外的路径不认领（宿主还有别的插件）；前缀之下一律答满，见文件头。
  if (!known && !isUnderPrefix(req.url)) return false;

  // 门在最前面：连「这个方法支不支持」「这个路径在不在」都不该告诉非本机调用方。
  if (!isLoopback(req)) {
    fail(req, res, 403, 'forbidden', 'dsh-invest-market 路由只允许本机访问。');
    return true;
  }
  if (!known) {
    writeMarketNotFound(req, res);
    return true;
  }
  const method = (req.method ?? 'GET').toUpperCase();
  const allow = (methods: readonly string[]): void => {
    res.setHeader('allow', methods.join(', '));
  };

  if (route === '/health') {
    if (method !== 'GET' && method !== 'HEAD') {
      allow(['GET', 'HEAD']);
      fail(req, res, 405, 'method-not-allowed', '只支持 GET / HEAD。');
      return true;
    }
    write(req, res, 200, {
      ok: true,
      data: {
        cache: deps.cacheFile === undefined
          ? { connected: deps.cache !== undefined, path: MARKET_CACHE_PATH }
          : { file: deps.cacheFile, exists: existsSync(deps.cacheFile), path: MARKET_CACHE_PATH },
      },
    });
    return true;
  }

  // `/cache`：整表读 + 整批写。读不到缓存只是分区晚一点出数，不能变成页面失败。
  if (method === 'GET' || method === 'HEAD') {
    if (deps.cache === undefined) {
      fail(req, res, 503, 'storage-unavailable', '行情缓存不可用。');
      return true;
    }
    try {
      const snapshot = await deps.cache.read();
      write(req, res, 200, { ok: true, data: snapshot });
    } catch (error) {
      const failure = failureOf(error);
      fail(req, res, failure.status, failure.code, '读不到行情缓存。');
    }
    return true;
  }
  if (method !== 'PUT') {
    allow(['GET', 'HEAD', 'PUT']);
    fail(req, res, 405, 'method-not-allowed', '读用 GET/HEAD，写用 PUT。');
    return true;
  }
  if (deps.cache === undefined) {
    fail(req, res, 503, 'storage-unavailable', '行情缓存不可用。');
    return true;
  }
  const body = await readBody(req);
  if (body.status === 'too-large') {
    fail(req, res, 413, 'payload-too-large', `缓存写回超过 ${MARKET_CACHE_BODY_LIMIT} 字节。`);
    return true;
  }
  if (body.status !== 'ok') {
    deps.warn?.('market routes: PUT /cache 的请求体读不出来(连接中断,或没有 body)');
    fail(req, res, 400, 'bad-args', '请求体读不出来(连接中断,或没有 body)。');
    return true;
  }
  const parsed = parseBody(body);
  if (
    !parsed.ok
    || typeof parsed.value !== 'object'
    || parsed.value === null
    || Array.isArray(parsed.value)
  ) {
    fail(req, res, 400, 'bad-args', '请求体必须是 JSON 对象 { entries }。');
    return true;
  }
  const entries = (parsed.value as Record<string, unknown>)['entries'];
  if (!Array.isArray(entries)) {
    fail(req, res, 400, 'bad-args', 'entries 必须是数组。');
    return true;
  }
  try {
    const result = await deps.cache.write(entries as Parameters<MarketCacheDb['write']>[0]);
    write(req, res, 200, { ok: true, data: result });
  } catch (error) {
    const failure = failureOf(error);
    fail(req, res, failure.status, failure.code, errorMessage(error));
  }
  return true;
}
