/**
 * `/dsh-invest-home/*` 的 HTTP 面:一次性的**写**、健康面与只给诊断的读。
 *
 * 页面读布局走的是 `dsh-invest-home:layout` 控制 dataset(WS),**不**轮询这里;所以
 * 这里只有四条:
 *
 *  · `PUT  /layout`       ← UI 保存 / curl;`{baseRevision?,order?,cards?}` → 快照
 *  · `POST /reset`        ← 恢复默认(兼容 Spec A.1 的 `/layout/reset`)
 *  · `GET  /health`       ← 插件名、能力、当前 revision/状态
 *  · `GET  /layout`       ← 只给诊断/curl,返回整份快照(布局行 + joined 目录)
 *
 * ## 门与上限
 *
 * 本机判据**复制**核心的取值而不是 import:核心的入口依赖本包(反向 import 会成环),
 * 而「本机」这件事只有一个定义。读不到 `remoteAddress` 时拒绝 —— 不做「读不到就放行」
 * 的降级。请求体上限 64 KiB:一份布局只有几十个 id,超过它的请求不可能是布局。
 *
 * ## 失败码
 *
 * `bad-args`→400、`stale-revision`→409(带当前 revision)、存储不可用/未知写失败→503、
 * 超限→413。505/404 这类「路径或方法不是我的」不走这里:前者由宿主兜,后者回 405。
 *
 * @module dsh-invest-home/host/routes
 */

import { layoutPatchOf, layoutResetArgsOf } from './actions.ts';
import type { HomeLayoutSnapshot, InvestHomeCardsService } from './registry.ts';

/** 本插件在宿主路由表里的前缀(与 `src/index.ts` 的 `name` 一致,改它等于换接口)。 */
export const HOME_ROUTE_PREFIX = '/dsh-invest-home';

/** 插件名:健康面与 loader id 同源。 */
const PLUGIN_NAME = 'dsh-invest-home';

/** 请求体硬上限。布局是几十个 id,64 KiB 已经远超真实需要。 */
export const HOME_BODY_LIMIT = 64 * 1024;

/** 请求的最小面(宿主 handler 的入参兼容)。 */
export interface HomeRouteRequest {
  readonly method?: string;
  readonly url?: string;
  /** 本机门的判据;读不到时按「不是本机」处理。 */
  readonly socket?: { readonly remoteAddress?: string };
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  destroy?(): void;
}

/** 响应的最小面。 */
export interface HomeRouteResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 这条路由要的依赖;路由自己不建服务。 */
export interface HomeRouteDeps {
  /** 宿主卡片服务。 */
  readonly service: InvestHomeCardsService;
  /** 诊断出口(目前只用于请求体读取失败这类不该静默的事);缺省静默。 */
  readonly warn?: (message: string) => void;
}

/** 认领的路径。别的路径一律返回 `false`,不写响应。 */
const KNOWN_PATHS = new Set(['/layout', '/layout/reset', '/reset', '/health']);

/** 请求体读取的四种结论。`none` = 这条请求根本没有流(测试替身/无体 GET)。 */
type BodyResult =
  | { readonly status: 'ok'; readonly text: string }
  | { readonly status: 'none' }
  | { readonly status: 'too-large' }
  | { readonly status: 'unreadable' };

/**
 * 本机判据(与核心 `src/index.ts` 的 `isLoopback` 同一份取值)。
 * @param req - 请求面。
 * @returns 来自本机时为 true。
 */
function isLoopback(req: HomeRouteRequest): boolean {
  const address = req.socket?.remoteAddress ?? '';
  return address === '127.0.0.1'
    || address === '::1'
    || address === '::ffff:127.0.0.1'
    || address === '::ffff:7f00:1';
}

/**
 * 把请求 url 归一到本插件前缀之后的路径。
 *
 * 载体两种形态都给过:相对路径(`/layout`)与含前缀的全路径(带 query)。前缀用整段
 * 比较,`/dsh-invest-home-other` 不会被误认成我们的路径。
 * @param raw - `req.url`。
 * @returns 归一后的路径(不含 query);空路径是 `/`。
 */
function routeOf(raw: string | undefined): string {
  const value = raw ?? '/';
  const relative = value === HOME_ROUTE_PREFIX
    ? ''
    : value.startsWith(`${HOME_ROUTE_PREFIX}/`)
      ? value.slice(HOME_ROUTE_PREFIX.length)
      : value;
  const path = relative.split('?')[0] ?? '';
  return path === '' ? '/' : path;
}

/** 写一个 JSON 响应。HEAD 回同样的头、不写 body。 */
function write(req: HomeRouteRequest, res: HomeRouteResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  // 布局是活偏好:中间层缓存一份旧布局,表现就是「保存了没生效」。
  res.setHeader('cache-control', 'no-store');
  if ((req.method ?? 'GET').toUpperCase() === 'HEAD') {
    res.end();
    return;
  }
  res.end(JSON.stringify(payload));
}

/** 失败信封:与 Spec A.1 一致,调用方只按 `code` 分支。 */
function fail(
  req: HomeRouteRequest,
  res: HomeRouteResponse,
  status: number,
  code: string,
  message: string,
  revision?: number,
): void {
  write(req, res, status, {
    ok: false,
    code,
    message,
    ...(revision === undefined ? {} : { revision }),
  });
}

/** 服务/DB 抛的东西 → HTTP 状态与码。 */
function failureOf(error: unknown): { readonly status: number; readonly code: string; readonly revision?: number } {
  const coded = error as { code?: unknown; revision?: unknown } | null | undefined;
  const revision = coded?.revision;
  if (coded?.code === 'stale-revision') {
    return {
      status: 409,
      code: 'stale-revision',
      ...(typeof revision === 'number' ? { revision } : {}),
    };
  }
  if (coded?.code === 'bad-args') return { status: 400, code: 'bad-args' };
  return { status: 503, code: 'storage-unavailable' };
}

/** 读请求体,带硬上限。 */
function readBody(req: HomeRouteRequest): Promise<BodyResult> {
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
      // 判过超限以后不再攒内存:剩下的块照收(让连接能结束)但直接丢掉。
      if (settled) return;
      const bytes = chunk instanceof Uint8Array
        ? chunk
        : new TextEncoder().encode(typeof chunk === 'string' ? chunk : String(chunk));
      size += bytes.byteLength;
      if (size > HOME_BODY_LIMIT) {
        // 已经超了就别再攒内存;余下的块照收但丢弃(settled 之后不再进 chunks)。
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

/** 解析一个 JSON 对象请求体;空体在容许时给 `undefined`。 */
function parseBody(
  body: Extract<BodyResult, { status: 'ok' }>,
  allowEmpty: boolean,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  const text = body.text.trim();
  if (text === '') return allowEmpty ? { ok: true, value: {} } : { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** 快照 → 诊断载荷(与 Spec A.1 同形)。 */
function diagnosticOf(snapshot: HomeLayoutSnapshot): unknown {
  return {
    revision: snapshot.revision,
    persisted: snapshot.persisted,
    status: snapshot.status,
    cards: snapshot.cards,
    catalog: snapshot.catalog,
  };
}

/**
 * 处理 `/dsh-invest-home/*`。
 * @param req - 请求。
 * @param res - 响应。
 * @param deps - 卡片服务。
 * @returns 是否已处理;不是本插件的路径时 `false`,且不写响应。
 */
export async function handleHomeRoute(
  req: HomeRouteRequest,
  res: HomeRouteResponse,
  deps: HomeRouteDeps,
): Promise<boolean> {
  const route = routeOf(req.url);
  if (!KNOWN_PATHS.has(route)) return false;

  // 门在最前面:连「这个方法支不支持」都不该告诉非本机调用方。
  if (!isLoopback(req)) {
    fail(req, res, 403, 'forbidden', 'dsh-invest-home 路由只允许本机访问。');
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
    try {
      const snapshot = await deps.service.readLayout();
      write(req, res, 200, {
        ok: true,
        data: {
          name: PLUGIN_NAME,
          features: deps.service.features,
          revision: snapshot.revision,
          status: snapshot.status,
          persisted: snapshot.persisted,
        },
      });
    } catch (error) {
      const failure = failureOf(error);
      fail(req, res, failure.status, failure.code, '读不到布局状态。');
    }
    return true;
  }

  if (route === '/layout') {
    if (method === 'GET' || method === 'HEAD') {
      try {
        write(req, res, 200, { ok: true, data: diagnosticOf(await deps.service.readLayout()) });
      } catch (error) {
        const failure = failureOf(error);
        fail(req, res, failure.status, failure.code, '读不到布局。');
      }
      return true;
    }
    if (method !== 'PUT') {
      allow(['GET', 'HEAD', 'PUT']);
      fail(req, res, 405, 'method-not-allowed', '读用 GET/HEAD,写用 PUT。');
      return true;
    }
    const body = await readBody(req);
    if (body.status === 'too-large') {
      fail(req, res, 413, 'payload-too-large', '请求体超过 64 KiB。');
      return true;
    }
    if (body.status !== 'ok') {
      deps.warn?.('home routes: PUT /layout 的请求体读不出来(连接中断,或没有 body)');
      fail(req, res, 400, 'bad-args', '请求体读不出来(连接中断,或没有 body)。');
      return true;
    }
    const parsed = parseBody(body, false);
    if (!parsed.ok) {
      fail(req, res, 400, 'bad-args', '请求体必须是一个 JSON 对象。');
      return true;
    }
    try {
      const patch = layoutPatchOf(parsed.value);
      const snapshot = await deps.service.setLayout(patch);
      write(req, res, 200, { ok: true, data: diagnosticOf(snapshot) });
    } catch (error) {
      const failure = failureOf(error);
      fail(req, res, failure.status, failure.code, errorMessage(error), failure.revision);
    }
    return true;
  }

  // `/reset` 与 `/layout/reset`:同一个处理,两条路径(Spec A.1 与计划各写了一种)。
  if (method !== 'POST') {
    allow(['POST']);
    fail(req, res, 405, 'method-not-allowed', '只接受 POST。');
    return true;
  }
  const body = await readBody(req);
  if (body.status === 'too-large') {
    fail(req, res, 413, 'payload-too-large', '请求体超过 64 KiB。');
    return true;
  }
  if (body.status === 'unreadable') {
    deps.warn?.('home routes: POST reset 的请求体读不出来(连接中断)');
    fail(req, res, 400, 'bad-args', '请求体读不出来(连接中断)。');
    return true;
  }
  const parsed = body.status === 'none'
    ? { ok: true as const, value: {} }
    : parseBody(body, true);
  if (!parsed.ok) {
    fail(req, res, 400, 'bad-args', '请求体必须是 JSON 对象 { baseRevision? }。');
    return true;
  }
  try {
    const { baseRevision } = layoutResetArgsOf(parsed.value);
    const snapshot = await deps.service.resetLayout(baseRevision);
    write(req, res, 200, { ok: true, data: diagnosticOf(snapshot) });
  } catch (error) {
    const failure = failureOf(error);
    fail(req, res, failure.status, failure.code, errorMessage(error), failure.revision);
  }
  return true;
}

/** 人话消息:带上原错误,诊断时不必再去翻日志。 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
