/**
 * 一级导航偏好的浏览器侧 HTTP 客户端。
 *
 * 与 `settings-api.ts` 同一条纪律：会话头在**调用时**读，响应先做形状再证，
 * 失败折成一句可读的 Error。区别是这里不缓存：导航偏好只在启动时读一次、
 * 保存时写一次，而且「保存后以宿主返回的为准」——客户端不重复实现合并规则。
 *
 * @module dsh-invest/client/nav-api
 */

import {
  normalizeNavPreferenceInput,
  normalizeNavPreferencesDocument,
  type NavPreferenceInput,
  type NavPreferencesDocument,
} from '../shared/nav.ts';
import { withSessionHeader } from './session.ts';
import type { FetchLike, FetchResponseLike } from './shell.ts';

/** 导航偏好客户端。 */
export interface NavPreferencesApi {
  /** 读全局偏好；空表返回 `pages: []`。 */
  read(): Promise<NavPreferencesDocument>;
  /** 整份提交（数组顺序即顺序）；返回宿主落盘后的文档。 */
  write(pages: readonly NavPreferenceInput[]): Promise<NavPreferencesDocument>;
}

/** 构造参数。 */
export interface NavPreferencesApiOptions {
  /** 注入 fetch（测试/壳）。 */
  readonly fetchImpl?: FetchLike;
  /** 单次请求时限；缺省 10 秒。 */
  readonly timeoutMs?: number;
}

/** 与设置客户端同一个缺省时限。 */
const DEFAULT_TIMEOUT_MS = 10_000;

/** 收 JSON 对象；失败/不是对象时 null。 */
async function jsonOf(response: FetchResponseLike): Promise<Record<string, unknown> | null> {
  try {
    const body = await response.json();
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? body as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

/** 从扁平 `{message}` 或 `{error:{message}}` 信封里取说明。 */
function messageOf(body: Record<string, unknown> | null): string | undefined {
  if (body === null) return undefined;
  if (typeof body['message'] === 'string') return body['message'];
  const error = body['error'];
  if (typeof error === 'object' && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return undefined;
}

/**
 * 造导航偏好客户端。
 * @param options - 注入面。
 * @returns 客户端。
 */
export function createNavPreferencesApi(options: NavPreferencesApiOptions = {}): NavPreferencesApi {
  const doFetch: FetchLike = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async read() {
      const response = await doFetch('/dsh-invest/nav-preferences', {
        method: 'GET',
        headers: withSessionHeader(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await jsonOf(response);
      if (!response.ok) {
        throw new Error(messageOf(body) ?? `读取导航偏好失败(HTTP ${response.status})`);
      }
      return normalizeNavPreferencesDocument(body);
    },

    async write(pages) {
      const checked = normalizeNavPreferenceInput({ pages });
      if (!checked.ok) throw new Error(checked.message);
      const response = await doFetch('/dsh-invest/nav-preferences', {
        method: 'PUT',
        headers: withSessionHeader({ 'content-type': 'application/json' }),
        body: JSON.stringify({ pages: checked.pages }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await jsonOf(response);
      if (!response.ok) {
        throw new Error(messageOf(body) ?? `保存导航偏好失败(HTTP ${response.status})`);
      }
      return normalizeNavPreferencesDocument(body);
    },
  };
}
