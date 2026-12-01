/**
 * `/dsh-invest/watchlist` 的 HTTP 面。
 *
 * 三条路由:
 *  · `GET  /dsh-invest/watchlist`          → `{ document, revision, source }`;
 *  · `PUT  /dsh-invest/watchlist`          → `{ document, revision } | 409 stale | 400 invalid`;
 *  · `GET  /dsh-invest/watchlist/quotes`   → `{ quotes } | 503 no-source | 502 upstream`。
 *
 * ## 作用域由**服务端**解析
 *
 * 客户端只发 `x-dsh-invest-session` / `x-dsh-invest-workspace`(或 `?scope=global`),
 * 从不发路径。路径一旦由客户端决定,任何页面都能读写任意工作区的自选 —— 而本机
 * 路由没有更强的授权面。工作区头只是**提示**:解析顺序仍是会话 cwd → 工作区头 →
 * 环境变量 → `process.cwd()`(见 `host/workspace.ts`)。
 *
 * ## 为什么写操作是 `{ ops }` 而不是「把整份 items PUT 回来」
 *
 * 整份回写要求客户端先读、再改、再发,窗口 A 在两步之间插入的改动会被整份覆盖。
 * `ops` 把「加这一条 / 删这一条 / 移到那一组」连同一个 `baseRevision` 一起发,
 * 服务端在**同一把锁**里校验并应用 —— 冲突时返回 409,而不是静默丢改动。
 * `{ patch }` 与 `{ document }` 仍然保留(导入/重置/测试用)。
 *
 * @module dsh-invest/host/watchlist/routes
 */

import { SESSION_HEADER, WORKSPACE_HEADER, decodeWorkspaceHeader } from '../../shared/session.ts';
import { isQuoteFieldId } from '../../shared/invest/quote.ts';
import type { WatchlistFieldDecl } from '../../shared/watchlist-fields.ts';
import {
  WATCHLIST_LIMITS,
  type WatchlistDocument,
  type WatchlistHostService,
  type WatchlistOp,
  type WatchlistReadResult,
  type WatchlistScope,
} from '../../shared/watchlist.ts';

/** 请求面(只声明用到的字段)。 */
export interface WatchlistRequestLike {
  readonly url?: string;
  readonly method?: string;
  readonly socket?: { readonly remoteAddress?: string };
  readonly headers?: Record<string, string | string[] | undefined>;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  destroy?(): void;
}

/** 响应面。 */
export interface WatchlistResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
  /** SSE 用；生产实现是 `http.ServerResponse`，测试替身可以没有。 */
  write?(chunk: string): boolean;
  flushHeaders?(): void;
  readonly writableEnded?: boolean;
}

/** 作用域线索。 */
export interface WatchlistScopeHints {
  /** 请求头声明的会话 id(空串按缺席处理)。 */
  readonly sessionId?: string;
  /** 请求头声明的工作区绝对路径(会话服务给不出 cwd 时用)。 */
  readonly workspace?: string;
  /** 客户端显式要全局自选。 */
  readonly wantsGlobal: boolean;
}

/** 路由依赖。 */
export interface WatchlistRouteOptions {
  readonly service: WatchlistHostService;
  /** 服务端解析作用域:工作区走会话 cwd,全局走固定目录。 */
  resolveScope(hints: WatchlistScopeHints): Promise<WatchlistScope>;
  /** 已注册报价面能提供的字段;缺席时目录为空。 */
  fieldCatalog?: () => readonly WatchlistFieldDecl[];
  /**
   * 文件级变更监听（外部编辑）。服务内写入由 `service.subscribe` 覆盖；
   * 这个口子只补「另一个进程直接改 watchlist.json」。
   */
  watchScope?(scope: WatchlistScope, listener: () => void): () => void;
}

/** 请求体上限:一次导入可能很大,但 2 MB 已经远超 10,000 行的真实需要。 */
export const WATCHLIST_BODY_LIMIT = 2 * 1024 * 1024;

/** 写一个 JSON 响应。 */
function sendJson(res: WatchlistResponseLike, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

/** 只允许本机。地址读不到时**拒绝**,不做「读不到就放行」的降级。 */
export function isWatchlistLoopback(req: WatchlistRequestLike): boolean {
  const address = req.socket?.remoteAddress ?? '';
  return address === '127.0.0.1'
    || address === '::1'
    || address === '::ffff:127.0.0.1'
    || address === '::ffff:7f00:1';
}

/** 取 header 的第一个值。 */
function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** 取会话线索。 */
function hintsOf(req: WatchlistRequestLike, url: URL, allowQuery = false): WatchlistScopeHints {
  /*
   * EventSource 不能带自定义请求头，所以 SSE 把同一组线索放在查询参数里；
   * 普通请求仍以请求头为准，查询串不会成为第二条作用域入口。
   */
  const querySession = allowQuery ? url.searchParams.get('session') ?? undefined : undefined;
  const queryWorkspace = allowQuery ? url.searchParams.get('workspace') ?? undefined : undefined;
  const raw = firstHeader(req.headers?.[SESSION_HEADER]) ?? querySession;
  const sessionId = typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
  const rawWorkspace = firstHeader(req.headers?.[WORKSPACE_HEADER]) ?? queryWorkspace;
  const workspace = decodeWorkspaceHeader(rawWorkspace);
  return {
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(workspace === undefined ? {} : { workspace }),
    wantsGlobal: url.searchParams.get('scope') === 'global',
  };
}

/** 请求体读取的三种结论。 */
type BodyResult =
  | { readonly status: 'ok'; readonly text: string }
  | { readonly status: 'too-large' }
  | { readonly status: 'unreadable' };

/** 读请求体,带硬上限。 */
function readBody(req: WatchlistRequestLike): Promise<BodyResult> {
  if (typeof req.on !== 'function') return Promise.resolve({ status: 'unreadable' });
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
      const bytes = chunk instanceof Uint8Array
        ? chunk
        : new TextEncoder().encode(typeof chunk === 'string' ? chunk : String(chunk));
      size += bytes.byteLength;
      if (size > WATCHLIST_BODY_LIMIT) {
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

/** 读失败的 HTTP 状态。 */
function statusOfRead(result: Extract<WatchlistReadResult, { ok: false }>): number {
  if (result.code === 'not-implemented') return 501;
  if (result.code === 'too-large') return 413;
  if (result.code === 'invalid') return 409;
  return 503;
}

/** 写失败的 HTTP 状态。 */
function statusOfWrite(code: string): number {
  switch (code) {
    case 'stale-revision': return 409;
    case 'invalid': return 400;
    case 'too-large': return 413;
    case 'unavailable': return 503;
    default: return 500;
  }
}

/** patch 操作的载荷。 */
type WatchlistPatch = NonNullable<Extract<WatchlistOp, { kind: 'patch' }>['patch']>;

/** PUT 的请求体形状。 */
interface CommitBody {
  readonly baseRevision?: unknown;
  readonly ops?: unknown;
  readonly patch?: unknown;
  readonly document?: unknown;
}

/**
 * 分派一条已经归一到 `/watchlist` 前缀之后的路径。
 * @param req - 请求。
 * @param res - 响应。
 * @param route - 相对路径,例如 `/watchlist` 或 `/watchlist/quotes`。
 * @param options - 服务与作用域解析。
 * @returns 是否处理了这条路径。
 */
export async function handleWatchlistRoute(
  req: WatchlistRequestLike,
  res: WatchlistResponseLike,
  route: string,
  options: WatchlistRouteOptions,
): Promise<boolean> {
  if (route !== '/watchlist' && !route.startsWith('/watchlist/')) return false;
  if (!isWatchlistLoopback(req)) {
    sendJson(res, 403, { code: 'forbidden', message: '自选路由只允许本机访问。' });
    return true;
  }
  const method = (req.method ?? 'GET').toUpperCase();
  // base 让任何路径都能被解析;真正不合法的情况在查询参数/请求体上。
  const url = new URL(req.url ?? route, 'http://dsh-invest.local');

  if (route === '/watchlist/events') {
    if (method !== 'GET') {
      sendJson(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
      return true;
    }
    if (typeof res.write !== 'function' || typeof res.flushHeaders !== 'function') {
      sendJson(res, 501, { code: 'not-implemented', message: '这个宿主不支持自选事件流。' });
      return true;
    }
    let scope: WatchlistScope;
    try {
      scope = await options.resolveScope(hintsOf(req, url, true));
    } catch (error) {
      sendJson(res, 503, { code: 'unavailable', message: `解析工作区失败:${String(error)}` });
      return true;
    }
    res.statusCode = 200;
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    // 反向代理别把事件流攒成一整块。
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders();

    let closed = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const sendChanged = (): void => {
      if (closed || debounce !== undefined) return;
      // 一次写入会触发目录里的临时文件 + rename 两次事件，合成一帧。
      debounce = setTimeout(() => {
        debounce = undefined;
        if (closed) return;
        try {
          res.write?.('event: changed\ndata: {}\n\n');
        } catch {
          // 连接断了由 close 清理。
        }
      }, 80);
    };
    let unsubscribe = (): void => { /* 订阅失败时无事可撤 */ };
    try {
      unsubscribe = options.service.subscribe(scope, sendChanged);
    } catch {
      // 服务不支持订阅:连接保留，只是永远没有事件。
    }
    let unwatch = (): void => { /* 没有文件监听时无事可撤 */ };
    try {
      unwatch = options.watchScope?.(scope, sendChanged) ?? unwatch;
    } catch {
      // 目录监听建不起来时仍保留服务内事件。
    }
    const heartbeat = setInterval(() => {
      if (closed) return;
      try {
        res.write?.(': ping\n\n');
      } catch {
        // close 会清理。
      }
    }, 25_000);
    (heartbeat as { unref?: () => void }).unref?.();
    const cleanup = (): void => {
      if (closed) return;
      closed = true;
      if (debounce !== undefined) {
        clearTimeout(debounce);
        debounce = undefined;
      }
      clearInterval(heartbeat);
      unsubscribe();
      unwatch();
    };
    req.on?.('close', cleanup);
    return true;
  }

  if (route === '/watchlist/fields') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
      return true;
    }
    sendJson(res, 200, { fields: options.fieldCatalog?.() ?? [] });
    return true;
  }

  if (route === '/watchlist/quotes') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
      return true;
    }
    const rawIds = url.searchParams.get('ids') ?? '';
    const ids = [...new Set(rawIds.split(',').map((one) => one.trim()).filter((one) => one !== ''))];
    if (ids.length === 0) {
      sendJson(res, 400, { code: 'bad-args', message: '缺少 ids 查询参数(逗号分隔)。' });
      return true;
    }
    const rawFields = url.searchParams.get('fields');
    let fields: string[] | undefined;
    if (rawFields !== null) {
      const parts = rawFields.split(',').map((one) => one.trim()).filter((one) => one !== '');
      if (
        parts.length === 0
        || parts.length > WATCHLIST_LIMITS.quoteFields
        || parts.some((field) => !isQuoteFieldId(field))
      ) {
        sendJson(res, 400, { code: 'bad-args', message: 'fields 必须是逗号分隔的合法字段 id。' });
        return true;
      }
      fields = [...new Set(parts)];
    }
    let scope: WatchlistScope;
    try {
      scope = await options.resolveScope(hintsOf(req, url));
    } catch (error) {
      sendJson(res, 503, { code: 'unavailable', message: `解析工作区失败:${String(error)}` });
      return true;
    }
    const result = await options.service.getQuotes(scope, ids as never, fields);
    if (result.ok) {
      sendJson(res, 200, { quotes: result.quotes });
      return true;
    }
    sendJson(res, result.code === 'quote-source-missing' ? 503 : 502, {
      code: result.code,
      message: result.message,
    });
    return true;
  }

  if (route !== '/watchlist') {
    sendJson(res, 404, { code: 'not-found', message: `没有这条自选路由:${route}` });
    return true;
  }

  if (method === 'GET' || method === 'HEAD') {
    let scope: WatchlistScope;
    try {
      scope = await options.resolveScope(hintsOf(req, url));
    } catch (error) {
      sendJson(res, 503, { code: 'unavailable', message: `解析工作区失败:${String(error)}` });
      return true;
    }
    const read = await options.service.get(scope);
    if (read.ok) {
      sendJson(res, 200, {
        document: read.document,
        revision: read.document.revision,
        source: read.source,
      });
      return true;
    }
    sendJson(res, statusOfRead(read), {
      code: read.code,
      message: read.message,
      retryable: read.retryable,
    });
    return true;
  }

  if (method !== 'PUT' && method !== 'POST') {
    sendJson(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
    return true;
  }

  /*
   * body 监听先注册,再解析作用域 —— 作用域解析是异步的,而分片由事件循环投递,
   * 先 await 会丢掉早到的数据。
   */
  const bodyPromise = readBody(req);
  let scope: WatchlistScope;
  try {
    scope = await options.resolveScope(hintsOf(req, url));
  } catch (error) {
    sendJson(res, 503, { code: 'unavailable', message: `解析工作区失败:${String(error)}` });
    return true;
  }
  const body = await bodyPromise;
  if (body.status === 'too-large') {
    sendJson(res, 413, { code: 'payload-too-large', message: '请求体超过 2 MB。' });
    req.destroy?.();
    return true;
  }
  if (body.status === 'unreadable') {
    sendJson(res, 400, { code: 'bad-args', message: '请求体读不出来(连接中断,或没有 body)。' });
    return true;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(body.text);
  } catch {
    sendJson(res, 400, { code: 'bad-args', message: '请求体不是合法 JSON。' });
    return true;
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    sendJson(res, 400, { code: 'bad-args', message: '请求体必须是 JSON 对象。' });
    return true;
  }
  const commitBody = payload as CommitBody;
  const baseRevision = commitBody.baseRevision;
  if (typeof baseRevision !== 'number' || !Number.isInteger(baseRevision) || baseRevision < 0) {
    sendJson(res, 400, { code: 'bad-args', message: 'baseRevision 必须是非负整数。' });
    return true;
  }
  const hasOps = Array.isArray(commitBody.ops);
  const hasPatch = typeof commitBody.patch === 'object' && commitBody.patch !== null && !Array.isArray(commitBody.patch);
  const hasDocument = typeof commitBody.document === 'object' && commitBody.document !== null && !Array.isArray(commitBody.document);
  if ([hasOps, hasPatch, hasDocument].filter(Boolean).length !== 1) {
    sendJson(res, 400, {
      code: 'bad-args',
      message: 'ops / patch / document 必须恰好给一个。',
    });
    return true;
  }

  const result = hasDocument
    ? await options.service.replace(scope, commitBody.document as WatchlistDocument, baseRevision)
    : await options.service.commit(
      scope,
      hasOps
        ? commitBody.ops as readonly WatchlistOp[]
        : [{ kind: 'patch', patch: commitBody.patch as WatchlistPatch }],
      baseRevision,
    );
  if (result.ok) {
    sendJson(res, 200, { document: result.document, revision: result.document.revision });
    return true;
  }
  sendJson(res, statusOfWrite(result.code), {
    code: result.code,
    message: result.message,
    ...(result.revision === undefined ? {} : { revision: result.revision }),
  });
  return true;
}
