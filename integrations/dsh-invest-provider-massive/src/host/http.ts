/**
 * 出站请求的唯一入口：解析 Key → 过令牌闸 → 带上认证头 → 按状态码折成带码的异常。
 *
 * `401` 是 Key 无效、`403` 是这把 Key 的套餐没有这个端点（Massive 的 403 同时覆盖
 * 「需要付费档」和「基础档的时间范围不够」），`429` 是限流。三者混成一个「请求失败」
 * 会让界面本该分别显示「去配置 Key」「升级套餐」「稍后重试」的动作变成同一句话。
 *
 * @module dsh-invest-provider-massive/host/http
 */

import { BASE } from '../shared/descriptor.ts';
import { resolveKey, authHeaders, type MassiveAuthOptions } from './auth.ts';
import type { MassiveBucket, TokenGate } from './gate.ts';

/** 出站 JSON 读的最小面；`EgressPort.fetchJson` 与 `DetailPorts.fetchJson` 都满足它。 */
export type FetchJsonLike = (
  url: string,
  init?: {
    readonly redirect?: 'manual';
    readonly method?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
  },
) => Promise<{ readonly status: number; readonly body: unknown; readonly location?: string }>;

/** 本包会折的失败种类。 */
export type MassiveErrorCode =
  | 'missing-key'
  | 'unauthorized'
  | 'forbidden'
  | 'rate-limited'
  | 'upstream';

/** 带错误码的异常；数据面按 `code` 折成客户端错误码。 */
export class MassiveError extends Error {
  readonly code: MassiveErrorCode;
  readonly status: number | undefined;

  constructor(code: MassiveErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'MassiveError';
    this.code = code;
    this.status = status;
  }
}

/** 没有 Key 时的统一错误：提示去哪里填，而不是只发一个空请求。 */
export function tokenlessError(): MassiveError {
  return new MassiveError('missing-key', '缺少 MASSIVE_API_KEY：在设置里填，或写进工作区 .env。');
}

/** 拼一个带 query 的端点 URL。`query` 里值为 undefined 的键不下发。 */
export function endpoint(
  path: string,
  query: Readonly<Record<string, string | number | boolean | undefined>> = {},
  base: string = BASE,
): string {
  const url = new URL(path.startsWith('http') ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/** 一次出站读的入参（Key 已解析）。 */
export interface JsonRequestOptions {
  readonly fetch: FetchJsonLike;
  readonly url: string;
  readonly key: string;
  readonly gate?: TokenGate;
  readonly bucket: MassiveBucket;
  readonly kind?: 'catalog';
  readonly signal?: AbortSignal;
}

/**
 * 同源出站读一次 JSON。
 * @param options - 出站面、完整 URL、Key 与令牌闸。
 * @returns 解析后的响应体。
 * @throws MassiveError 非 2xx、限流或传输失败。
 */
export async function requestJson(options: JsonRequestOptions): Promise<unknown> {
  const release = await options.gate?.take(options.bucket, options.kind, options.signal);
  try {
    options.signal?.throwIfAborted();
    return await fetchOnce(options);
  } finally {
    release?.();
  }
}

async function fetchOnce(options: JsonRequestOptions): Promise<unknown> {
  let response: Awaited<ReturnType<FetchJsonLike>>;
  try {
    response = await options.fetch(options.url, {
      method: 'GET',
      redirect: 'manual',
      headers: { ...authHeaders(options.key) },
    });
  } catch {
    // 出站层异常可能包含请求头，不把原文传到数据面。
    throw new MassiveError('upstream', 'Massive 请求失败，请检查网络或代理。');
  }
  if (response.status === 429) {
    options.gate?.penalize?.(options.bucket);
    throw new MassiveError('rate-limited', 'Massive 限流（HTTP 429），请稍后再读。', 429);
  }
  if (response.status === 401) {
    throw new MassiveError('unauthorized', 'Massive 拒绝了这个 Key（HTTP 401）。', 401);
  }
  if (response.status === 403) {
    throw new MassiveError('forbidden', 'Massive 的这把 Key 没有这个端点的权限（HTTP 403）。', 403);
  }
  if (response.status < 200 || response.status >= 300) {
    throw new MassiveError('upstream', `Massive 返回 HTTP ${response.status}。`, response.status);
  }
  return response.body;
}

/**
 * 解析 Key 再读一次：数据集、目录这类「每次一个请求」的路径用它。
 * @param options - 出站面、完整 URL、宿主认证面与令牌闸。
 * @returns 响应体。
 */
export async function callMassive(options: {
  readonly fetch: FetchJsonLike;
  readonly url: string;
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly bucket: MassiveBucket;
  readonly kind?: 'catalog';
  readonly signal?: AbortSignal;
  readonly supplied?: Readonly<Record<string, string>> | undefined;
}): Promise<unknown> {
  const key = await resolveKey({ ...options.auth, supplied: options.supplied });
  if (key === undefined) throw tokenlessError();
  return await requestJson({
    fetch: options.fetch,
    url: options.url,
    key,
    bucket: options.bucket,
    signal: options.signal,
    ...(options.gate === undefined ? {} : { gate: options.gate }),
    ...(options.kind === undefined ? {} : { kind: options.kind }),
  });
}

/** 把异常折成数据面错误码：401/403 都是「这把 Key 服务不了这个请求」，重试不会变好。 */
export function classifyMassiveError(
  error: unknown,
): 'rate-limited' | 'not-covered' | 'upstream-error' | undefined {
  if (error instanceof MassiveError) {
    if (error.code === 'rate-limited') return 'rate-limited';
    if (error.code === 'unauthorized' || error.code === 'forbidden') return 'not-covered';
    return 'upstream-error';
  }
  return undefined;
}
