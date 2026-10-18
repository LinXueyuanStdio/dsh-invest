/**
 * 核心 `/dsh-invest/watchlist` 的客户端封装。
 *
 * 这里**只做 wire 层**:拼 URL、带会话头、把非 2xx 折成可读结果。业务(重试、
 * 轮询、选中、写冲突提示)在 `store.ts`。客户端从不读文件、从不直连上游行情 ——
 * 自选与行情都只有这一条服务面。
 *
 * @module dsh-invest-watchlist/client/api
 */

import type { WatchlistDocument, WatchlistOp, WatchlistQuote } from 'dsh-invest/client/service';

/** 最小 fetch 面(测试注入)。 */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

/** 最小请求面。 */
export interface FetchInitLike {
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly signal?: unknown;
}

/** fetch 的结构类型。 */
export type FetchLike = (input: string, init?: FetchInitLike) => Promise<FetchResponseLike>;

/** 自选作用域。 */
export type WatchlistScopeKind = 'workspace' | 'global';

/** 读文档的结论。 */
export type ReadResult =
  | {
      readonly ok: true;
      readonly document: WatchlistDocument;
      readonly revision: number;
      readonly source: 'file' | 'backup' | 'default';
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      readonly retryable: boolean;
      readonly revision?: number;
    };

/** 写文档的结论。 */
export type WriteResult =
  | { readonly ok: true; readonly document: WatchlistDocument; readonly revision: number }
  | { readonly ok: false; readonly code: string; readonly message: string; readonly revision?: number };

/** 行情结论。 */
export type QuotesResult =
  | { readonly ok: true; readonly quotes: readonly WatchlistQuote[] }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** API 依赖。 */
export interface WatchlistApiOptions {
  readonly fetcher: FetchLike;
  /** 当前页面的会话 id(宿主解析工作区用;不是凭据)。 */
  readonly sessionId?: () => string | undefined;
  /** 路由前缀(测试可覆盖)。 */
  readonly basePath?: string;
}

/** 客户端 API。 */
export interface WatchlistApi {
  /** 读宿主设置里的 `activeProvider`(裸代码补 venue 用);读不到返回 undefined。 */
  settings(): Promise<{ readonly activeProvider?: string } | undefined>;
  read(scope: WatchlistScopeKind): Promise<ReadResult>;
  write(scope: WatchlistScopeKind, body: {
    readonly baseRevision: number;
    readonly ops?: readonly WatchlistOp[];
    readonly patch?: Record<string, unknown>;
    readonly document?: WatchlistDocument;
  }): Promise<WriteResult>;
  quotes(scope: WatchlistScopeKind, ids: readonly string[]): Promise<QuotesResult>;
}

/** 从响应体里取一句可读错误。 */
function messageOf(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null) {
    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string' && message !== '') return message;
  }
  return fallback;
}

/** 从响应体里取失败码。 */
function codeOf(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null) {
    const code = (payload as { code?: unknown }).code;
    if (typeof code === 'string' && code !== '') return code;
  }
  return fallback;
}

/** 从响应体里取 revision(冲突时有用)。 */
function revisionOf(payload: unknown): number | undefined {
  if (typeof payload === 'object' && payload !== null) {
    const revision = (payload as { revision?: unknown }).revision;
    if (typeof revision === 'number' && Number.isFinite(revision)) return revision;
  }
  return undefined;
}

/**
 * 造一个客户端 API。
 * @param options - fetch、会话与路由前缀。
 * @returns API。
 */
export function createWatchlistApi(options: WatchlistApiOptions): WatchlistApi {
  const base = options.basePath ?? '/dsh-invest/watchlist';
  const headersOf = (extra: Record<string, string> = {}): Record<string, string> => {
    const sessionId = options.sessionId?.();
    return {
      ...extra,
      ...(sessionId === undefined || sessionId === '' ? {} : { 'x-dsh-invest-session': sessionId }),
    };
  };
  const query = (scope: WatchlistScopeKind, extra = ''): string =>
    `${base}${extra}${scope === 'global' ? (extra.includes('?') ? '&' : '?') + 'scope=global' : ''}`;

  /** 统一发请求并把网络异常折成结果。 */
  const send = async (url: string, init?: FetchInitLike): Promise<
    { ok: true; payload: unknown } | { ok: false; status: number; payload: unknown }
  > => {
    try {
      const response = await options.fetcher(url, init);
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      return response.ok ? { ok: true, payload } : { ok: false, status: response.status, payload };
    } catch (error) {
      return { ok: false, status: 0, payload: { message: String(error) } };
    }
  };

  return {
    async settings() {
      const response = await send('/dsh-invest/settings', { method: 'GET', headers: headersOf() });
      if (!response.ok) return undefined;
      const payload = response.payload as { settings?: { activeProvider?: unknown } };
      const activeProvider = payload?.settings?.activeProvider;
      return typeof activeProvider === 'string' && activeProvider !== ''
        ? { activeProvider }
        : undefined;
    },

    async read(scope) {
      const response = await send(query(scope), { method: 'GET', headers: headersOf() });
      if (!response.ok) {
        return {
          ok: false,
          code: codeOf(response.payload, 'network'),
          message: messageOf(response.payload, `读取自选失败(HTTP ${response.status})`),
          retryable: response.status === 0 || response.status >= 500,
        };
      }
      const payload = response.payload as {
        document?: unknown;
        revision?: unknown;
        source?: unknown;
      };
      if (typeof payload?.document !== 'object' || payload.document === null) {
        return { ok: false, code: 'invalid-response', message: '核心返回的自选文档形状不对', retryable: true };
      }
      const source = payload.source === 'backup' || payload.source === 'default' ? payload.source : 'file';
      const revision = typeof payload.revision === 'number'
        ? payload.revision
        : (payload.document as { revision?: number }).revision ?? 0;
      return { ok: true, document: payload.document as WatchlistDocument, revision, source };
    },

    async write(scope, body) {
      const response = await send(query(scope), {
        method: 'PUT',
        headers: headersOf({ 'content-type': 'application/json' }),
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        return {
          ok: false,
          code: codeOf(response.payload, 'network'),
          message: messageOf(response.payload, `写入自选失败(HTTP ${response.status})`),
          ...(revisionOf(response.payload) === undefined ? {} : { revision: revisionOf(response.payload) }),
        };
      }
      const payload = response.payload as { document?: unknown; revision?: unknown };
      if (typeof payload?.document !== 'object' || payload.document === null) {
        return { ok: false, code: 'invalid-response', message: '核心返回的自选文档形状不对' };
      }
      return {
        ok: true,
        document: payload.document as WatchlistDocument,
        revision: typeof payload.revision === 'number'
          ? payload.revision
          : (payload.document as { revision?: number }).revision ?? 0,
      };
    },

    async quotes(scope, ids) {
      if (ids.length === 0) return { ok: true, quotes: [] };
      const encoded = ids.map((id) => encodeURIComponent(id)).join(',');
      const response = await send(query(scope, `/quotes?ids=${encoded}`), {
        method: 'GET',
        headers: headersOf(),
      });
      if (!response.ok) {
        return {
          ok: false,
          code: codeOf(response.payload, 'network'),
          message: messageOf(response.payload, `读取行情失败(HTTP ${response.status})`),
        };
      }
      const payload = response.payload as { quotes?: unknown };
      if (!Array.isArray(payload?.quotes)) {
        return { ok: false, code: 'invalid-response', message: '核心返回的行情形状不对' };
      }
      return { ok: true, quotes: payload.quotes as readonly WatchlistQuote[] };
    },
  };
}
