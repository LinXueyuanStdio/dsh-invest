import type { FetchJson, InvestHostCtx, VenueManifest } from 'dsh-invest';
import type { CtxLike, InjectedCtxLike } from '../src/shared/register.ts';

/** 一次请求的记录。 */
export interface Call {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string | undefined;
}

/** 假响应的最小形状。 */
export interface FakeResponse {
  readonly status: number;
  readonly body: string;
}

/** 按 URL/init 造响应;抛错也允许(测网络失败)。 */
export type Handler = (call: Call) => FakeResponse | Promise<FakeResponse>;

function callOf(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Call {
  return {
    url,
    method: (init?.method ?? 'GET').toUpperCase(),
    headers: init?.headers ?? {},
    body: init?.body,
  };
}

/**
 * 交易/适配器用的假出站面:返回原文,并记录每次请求。
 * @param handler - 按请求造响应。
 * @returns `fetch` 与调用记录。
 */
export function fakeTransport(handler: Handler) {
  const calls: Call[] = [];
  const fetch = async (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => {
    const call = callOf(url, init);
    calls.push(call);
    const response = await handler(call);
    return { status: response.status, text: async () => response.body };
  };
  return { fetch, calls };
}

/**
 * 行情 venue 用的假 `FetchJson`:核心先把 JSON 解析好再交给 venue。
 * @param handler - 按请求造响应;`body` 是已经解析的 JSON。
 * @returns `fetchJson` 与调用记录。
 */
export function fakeFetchJson(handler: (call: Call) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetchJson: FetchJson = async (url, init) => {
    const call = callOf(url, init);
    calls.push(call);
    return await handler(call);
  };
  return { fetchJson, calls };
}

/** 一张只记账的注册表。 */
export function table<T>() {
  const entries: T[] = [];
  return {
    entries,
    register(entry: T) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
    registerFactory(entry: T) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

/** 替身宿主:四张服务表都在,effect 立即执行并记住 disposer。 */
export function host() {
  const manifests: VenueManifest[] = [];
  const sources = table<Record<string, unknown>>();
  const executors = table<Record<string, unknown>>();
  const exchanges = table<Record<string, unknown>>();
  const details = table<Record<string, unknown>>();
  const registries = new Map<string, unknown>([
    ['investSources', sources],
    ['investExecutors', executors],
    ['investExchanges', exchanges],
    ['investDetails', details],
  ]);
  const disposers: (() => void)[] = [];
  const ctx = {
    inject(_deps: readonly string[], fn: (injected: InjectedCtxLike) => void) {
      fn({
        get: (key: string) => registries.get(key),
        effect: (callback: () => (() => void) | void) => {
          const dispose = callback();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      });
    },
    effect: (callback: () => (() => void) | void) => {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        manifests.push(...batch);
        return () => { manifests.splice(0, manifests.length); };
      },
    },
  } as unknown as InvestHostCtx & CtxLike;
  return { ctx, manifests, sources, executors, exchanges, details, disposers };
}

/** 解析一个 JSON 请求体。 */
export function jsonBody(call: Call): Record<string, unknown> {
  if (call.body === undefined) throw new Error(`请求没有 body:${call.method} ${call.url}`);
  return JSON.parse(call.body) as Record<string, unknown>;
}
