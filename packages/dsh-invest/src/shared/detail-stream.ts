/**
 * 标的详情的浏览器推送协议。
 *
 * 详情面板不再自己定时轮询：它只发订阅帧，宿主把「初次/后续」快照推回来。
 * 这与行情推送同一套形状（一条连接、多路复用、连接级订阅），但载荷是
 * `DetailResponse`，不是 K 线。宿主侧现在用 REST 轮询填充快照；将来某个源有
 * WebSocket 时，只需在宿主侧换掉取数循环，浏览器协议不变。
 *
 * @module dsh-invest/shared/detail-stream
 */

import { DETAIL_SECTIONS, type DetailResponse, type DetailSection } from './detail.ts';

/** 详情推送的独立 upgrade 路径。 */
export const DETAIL_STREAM_PATH = '/dsh-invest/detail/ws';

/** 订阅的一段。 */
export interface DetailStreamQuery {
  readonly venue: string;
  readonly ticker: string;
  readonly section: DetailSection;
  readonly locale: 'zh' | 'en';
}

/** 浏览器 → 宿主。 */
export type DetailStreamClientFrame =
  | { readonly topic: 'hello'; readonly sessionId?: string }
  | { readonly topic: 'subscribe'; readonly id: string; readonly venue: string; readonly ticker: string; readonly section: DetailSection; readonly locale: 'zh' | 'en' }
  | { readonly topic: 'unsubscribe'; readonly id: string };

/** 宿主 → 浏览器。 */
export type DetailStreamHostFrame =
  | { readonly topic: 'subscribed'; readonly id: string; readonly mode: 'poll' | 'stream'; readonly intervalMs: number }
  | { readonly topic: 'snapshot'; readonly id: string; readonly response: DetailResponse<unknown> }
  | { readonly topic: 'error'; readonly id: string; readonly code: string; readonly message: string };

/** 把一个值收成对象。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 解析浏览器帧；读不懂返回 undefined。 */
export function parseDetailClientFrame(raw: unknown): DetailStreamClientFrame | undefined {
  let value = raw;
  if (value instanceof Uint8Array) {
    try { value = new TextDecoder().decode(value); } catch { return undefined; }
  }
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return undefined; }
  }
  const frame = recordOf(value);
  if (frame === undefined) return undefined;
  if (frame['topic'] === 'hello') {
    return typeof frame['sessionId'] === 'string' && frame['sessionId'] !== ''
      ? { topic: 'hello', sessionId: frame['sessionId'] }
      : { topic: 'hello' };
  }
  if (frame['topic'] === 'unsubscribe') {
    return typeof frame['id'] === 'string' && frame['id'] !== '' ? { topic: 'unsubscribe', id: frame['id'] } : undefined;
  }
  if (frame['topic'] !== 'subscribe') return undefined;
  const id = frame['id'];
  const venue = frame['venue'];
  const ticker = frame['ticker'];
  const section = frame['section'];
  const locale = frame['locale'];
  if (typeof id !== 'string' || id === '') return undefined;
  if (typeof venue !== 'string' || venue === '') return undefined;
  if (typeof ticker !== 'string' || ticker === '') return undefined;
  if (typeof section !== 'string' || !DETAIL_SECTIONS.includes(section as DetailSection)) return undefined;
  if (locale !== 'zh' && locale !== 'en') return undefined;
  return { topic: 'subscribe', id, venue, ticker, section: section as DetailSection, locale };
}

/** 序列化宿主帧。 */
export function serializeDetailHostFrame(frame: DetailStreamHostFrame): string {
  return JSON.stringify(frame);
}

/** 解析宿主帧；浏览器只在收到自己的 id 时使用。 */
export function parseDetailHostFrame(raw: unknown): DetailStreamHostFrame | undefined {
  let value = raw;
  if (value instanceof Uint8Array) {
    try { value = new TextDecoder().decode(value); } catch { return undefined; }
  }
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return undefined; }
  }
  const frame = recordOf(value);
  if (frame === undefined || typeof frame['id'] !== 'string' || frame['id'] === '') return undefined;
  if (frame['topic'] === 'subscribed') {
    const intervalMs = typeof frame['intervalMs'] === 'number' && Number.isFinite(frame['intervalMs'])
      ? frame['intervalMs'] : 0;
    return {
      topic: 'subscribed',
      id: frame['id'],
      mode: frame['mode'] === 'stream' ? 'stream' : 'poll',
      intervalMs,
    };
  }
  if (frame['topic'] === 'snapshot') {
    const response = recordOf(frame['response']);
    if (response === undefined) return undefined;
    return { topic: 'snapshot', id: frame['id'], response: response as unknown as DetailResponse<unknown> };
  }
  if (frame['topic'] === 'error') {
    const code = frame['code'];
    const message = frame['message'];
    if (typeof code !== 'string' || typeof message !== 'string') return undefined;
    return { topic: 'error', id: frame['id'], code, message };
  }
  return undefined;
}
