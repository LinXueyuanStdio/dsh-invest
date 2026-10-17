/**
 * WebSocket 帧的解析与序列化。
 *
 * 帧只走两个方向:宿主下发 `req`/事件,客户端回 `res`/`ready`。这里刻意**不信任**
 * 输入 —— socket 循环收到一个畸形帧时,能做的正确动作是计数并丢掉,而不是让异常
 * 冒到连接处理器外面(那会连带踢掉同一条连接上的其它在途调用)。
 *
 * 为什么形状校验不深到动作对象内部:清单是同一份代码在浏览器里生成后原样回传的,
 * 宿主只需要保证「顶层字段类型对」就能安全地把它交给代理;把每个动作字段再验一遍
 * 只会把这层变成第二套契约。
 *
 * @module dsh-invest/host/channel/frames
 */

import type { ActionErrorCode, InvestActionInfo } from '../../shared/actions.ts';
import type { EngineInfo } from '../../shared/engines.ts';

/** 宿主发给客户端的帧。与设计 §18.5 逐字一致。 */
export type HostFrame =
  | { ch: 'req'; id: string; action: string; args: unknown; deadlineMs?: number }
  | { ch: 'evt'; topic: 'doc'; revision: number; document: unknown }
  | { ch: 'evt'; topic: 'superseded' }
  | { ch: 'evt'; topic: 'navigate'; path: string };

/** 客户端发给宿主的帧。 */
export type ClientFrame =
  | { ch: 'res'; id: string; ok: true; result: unknown; revision?: number }
  | { ch: 'res'; id: string; ok: false; code: ActionErrorCode; message: string }
  | {
      ch: 'evt';
      topic: 'ready';
      path: string;
      paths: string[];
      actions: InvestActionInfo[];
      engines: EngineInfo[];
      epoch: number;
    };

/**
 * 失败码的线路校验表。
 *
 * 只用于拒绝来历不明的回包。它与 `shared/actions.ts` 的 `ActionErrorCode` 是同一
 * 个封闭集合;改那边时这里必须同步 —— 镜像存在的原因是这一层不能信任网络输入,
 * 而 `failure()` 要求一个真码才能推出 `retryable`。
 */
const ERROR_CODES: readonly ActionErrorCode[] = [
  'bad-args',
  'action-unknown',
  'client-unavailable',
  'ui-not-ready',
  'unknown-path',
  'timeout',
  'engine-missing',
  'script-error',
  'stale-revision',
  'superseded',
  'not-implemented',
];

/** 普通对象(不含 null / 数组)。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 是不是一个已知的失败码。 */
function isErrorCode(value: unknown): value is ActionErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

/** 解析 `res`;形状不对返回 undefined。 */
function parseReply(value: Record<string, unknown>): ClientFrame | undefined {
  if (typeof value.id !== 'string' || value.id === '') return undefined;
  if (value.ok === true) {
    return {
      ch: 'res',
      id: value.id,
      ok: true,
      result: value.result,
      ...(typeof value.revision === 'number' ? { revision: value.revision } : {}),
    };
  }
  if (value.ok === false && isErrorCode(value.code) && typeof value.message === 'string') {
    return { ch: 'res', id: value.id, ok: false, code: value.code, message: value.message };
  }
  return undefined;
}

/** 解析 `ready`;形状不对返回 undefined。 */
function parseReady(value: Record<string, unknown>): ClientFrame | undefined {
  if (typeof value.path !== 'string' || value.path === '') return undefined;
  const paths = value.paths;
  if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string')) return undefined;
  if (!Array.isArray(value.actions) || !Array.isArray(value.engines)) return undefined;
  if (typeof value.epoch !== 'number' || !Number.isFinite(value.epoch)) return undefined;
  return {
    ch: 'evt',
    topic: 'ready',
    path: value.path,
    paths: [...(paths as string[])],
    actions: value.actions as InvestActionInfo[],
    engines: value.engines as EngineInfo[],
    epoch: value.epoch,
  };
}

/**
 * 解析一条客户端帧。
 * @param raw - socket 上的原始文本。
 * @returns 认识的帧;非法 JSON 或未知形状返回 undefined(由调用方计数并丢弃)。
 */
export function parseClientFrame(raw: string): ClientFrame | undefined {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  if (value.ch === 'res') return parseReply(value);
  if (value.ch === 'evt' && value.topic === 'ready') return parseReady(value);
  return undefined;
}

/**
 * 把宿主帧序列化成 socket 文本。
 * @param frame - 帧。
 * @returns JSON 文本。
 */
export function serializeHostFrame(frame: HostFrame): string {
  return JSON.stringify(frame);
}
