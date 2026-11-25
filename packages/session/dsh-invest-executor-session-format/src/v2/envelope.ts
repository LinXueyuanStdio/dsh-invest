import { SessionFormatError } from '../errors.ts';
import type { SessionFormatErrorCode } from '../errors.ts';
import { assertLosslessJson, cloneLosslessJson } from '../json.ts';
import { isV2EventType } from './events.ts';
import type { ExecutorV2EventType } from './events.ts';

export type PluginRecordV2Type = `plugin:${string}`;

export interface ExecutorEventV2 {
  readonly v: 2;
  readonly seq: number;
  readonly at: number;
  readonly type: ExecutorV2EventType | PluginRecordV2Type;
  readonly refs?: Readonly<Record<string, string | number>>;
  readonly data: unknown;
  readonly ignorable?: true;
}

const KEYS: ReadonlySet<string> = new Set(['v', 'seq', 'at', 'type', 'refs', 'data', 'ignorable']);

type EnvelopeV2ErrorCode = 'invalid-envelope' | 'unknown-event';

/** v1 的 code union 是封闭集合；v2 的新码先留在 v2 子树，避免提前改 v1 契约。 */
function v1Code(code: EnvelopeV2ErrorCode): SessionFormatErrorCode {
  return code as string as SessionFormatErrorCode;
}

function invalid(detail: string): never {
  throw new SessionFormatError(v1Code('invalid-envelope'), detail);
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function parseRefs(value: unknown): Readonly<Record<string, string | number>> {
  if (!isPlain(value)) invalid('refs must be a plain object');
  const refs: Record<string, string | number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      refs[key] = entry;
    } else if (typeof entry === 'number' && Number.isFinite(entry)) {
      refs[key] = entry;
    } else {
      invalid(`refs.${key} must be a string or number`);
    }
  }
  return Object.freeze(refs);
}

/** 解析并冻结一条 v2 事件信封；v1 信封按 invalid-envelope 拒绝。 */
export function parseExecutorEventV2(value: unknown): ExecutorEventV2 {
  if (!isPlain(value)) invalid('event must be a plain object');
  const extra = Object.keys(value).filter((key) => !KEYS.has(key));
  if (extra.length > 0) invalid(`event has unknown key ${extra[0] ?? ''}`);

  if (value['v'] !== 2) invalid('v must be 2');

  const seq = value['seq'];
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) {
    invalid('seq must be a safe integer >= 1');
  }
  const at = value['at'];
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || at < 0) {
    invalid('at must be a safe integer >= 0');
  }
  const type = value['type'];
  if (typeof type !== 'string' || type === '') invalid('type must be a non-empty string');
  const ignorable = value['ignorable'];
  if (ignorable !== undefined && ignorable !== true) invalid('ignorable must be true when present');

  let resolved: ExecutorV2EventType | PluginRecordV2Type;
  if (isV2EventType(type)) {
    if (ignorable !== undefined) invalid('first-class event must not be ignorable');
    resolved = type;
  } else if (type.startsWith('plugin:')) {
    if (ignorable !== true) invalid('plugin record must be ignorable');
    if (type.length === 'plugin:'.length) invalid('plugin record type must have a suffix');
    resolved = type as PluginRecordV2Type;
  } else {
    throw new SessionFormatError(v1Code('unknown-event'), type);
  }

  if (!('data' in value)) invalid('data is required');
  assertLosslessJson(value['data'], v1Code('invalid-envelope'), '$.data');

  const refs = value['refs'];
  return Object.freeze({
    v: 2,
    seq,
    at,
    type: resolved,
    ...(refs !== undefined ? { refs: parseRefs(refs) } : {}),
    data: Object.freeze(cloneLosslessJson(value['data'])),
    ...(ignorable === true ? { ignorable: true as const } : {}),
  });
}
