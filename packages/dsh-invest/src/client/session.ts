/**
 * 当前页面所属的会话 id(模块级持有者)。
 *
 * ## 为什么需要它
 *
 * 文档客户端与行情适配器都是**模块级**单例(`documents` 在 `mountShell` 里建一次,
 * `hostProviders` 是三个常驻实例),而会话 id 只有 tab 正文拿得到。请求头必须在
 * **发起请求时**读这里,不能在建对象时捕获 —— 否则晚到的会话 id 永远进不了请求,
 * 而且切会话后旧值会一直用下去。
 *
 * 每个浏览器页面各自一份模块实例,所以这个持有者不会跨标签页泄漏;同一页里
 * 「后渲染的 tab 正文」写它,请求读它,二者在同一个 JS 上下文。
 *
 * @module dsh-invest/client/session
 */

import { LOCALE_HEADER, SESSION_HEADER } from '../shared/session.ts';

/** 当前页面的会话 id;没有声明时 undefined。 */
let currentSessionId: string | undefined;
/**
 * 当前页面语言(发给 Host 的审批文案用)。
 *
 * 它不是会话的一部分:切语言不需要重建连接,下一次请求带上新值就够了。
 */
let currentLocale: string | undefined;
const listeners = new Set<() => void>();

/**
 * 记录当前页面的会话 id。
 *
 * 非字符串/空串一律视为「没有会话」:把 `undefined` 拼进请求头只会让 Host 去查
 * 一个永远不存在的会话。
 * @param value - 槽位给的会话 id(来自 `sessionId` 或 `useSession` 选择器)。
 */
export function setSessionId(value: unknown): void {
  const next = typeof value === 'string' && value.trim() !== '' ? value : undefined;
  if (next === currentSessionId) return;
  currentSessionId = next;
  for (const listener of listeners) listener();
}

/** 订阅会话 id 变化；供 useSyncExternalStore 使用。 */
export function subscribeSessionId(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 当前页面的会话 id(测试与诊断用)。 */
export function getSessionId(): string | undefined {
  return currentSessionId;
}

/**
 * 记录当前页面语言。空串/非字符串当作「不知道」,下一次请求不带这个头。
 * @param value - 语言 id,例如 `zh` / `en`。
 */
export function setRequestLocale(value: unknown): void {
  currentLocale = typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 当前页面语言(测试与诊断用)。 */
export function getRequestLocale(): string | undefined {
  return currentLocale;
}

/**
 * 在给定请求头上补上会话头。
 *
 * 没有会话 id 时**原样返回**,连空头都不写:Host 因此能区分「这个客户端不声明
 * 会话」与「声明了一个空会话」。
 * @param headers - 已有请求头(不会被修改)。
 * @returns 带 `x-dsh-invest-session` 的新对象,或原对象。
 */
export function withSessionHeader(
  headers: Record<string, string> = {},
): Record<string, string> {
  const sessionId = getSessionId();
  const locale = currentLocale;
  if (sessionId === undefined && locale === undefined) return headers;
  return {
    ...headers,
    ...(sessionId === undefined ? {} : { [SESSION_HEADER]: sessionId }),
    ...(locale === undefined ? {} : { [LOCALE_HEADER]: locale }),
  };
}
