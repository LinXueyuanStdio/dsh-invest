import { SessionFormatError } from './errors.ts';
import { assertLosslessJson, cloneLosslessJson } from './json.ts';
import { isExecutorEventType, type ExecutorEventType } from './events.ts';

export type PluginRecordType = `plugin:${string}`;

export interface ExecutorEvent {
  seq: number;
  time: number;
  type: ExecutorEventType | PluginRecordType;
  data: unknown;
  ignorable?: true;
}

const KEYS = new Set(['seq', 'time', 'type', 'data', 'ignorable']);

function invalid(detail: string): never {
  throw new SessionFormatError('invalid-event', detail);
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** 解析并冻结一条事件信封。 */
export function parseExecutorEvent(value: unknown): ExecutorEvent {
  if (!isPlain(value)) invalid('event must be a plain object');
  const extra = Object.keys(value).filter((key) => !KEYS.has(key));
  if (extra.length > 0) invalid(`event has unknown key ${extra[0] ?? ''}`);

  const seq = value['seq'];
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) {
    invalid('seq must be a safe integer >= 1');
  }
  const time = value['time'];
  if (typeof time !== 'number' || !Number.isSafeInteger(time) || time < 0) {
    invalid('time must be a safe integer >= 0');
  }
  const type = value['type'];
  if (typeof type !== 'string' || type === '') invalid('type must be a non-empty string');
  const ignorable = value['ignorable'];
  if (ignorable !== undefined && ignorable !== true) invalid('ignorable must be true when present');

  let resolved: ExecutorEventType | PluginRecordType;
  if (isExecutorEventType(type)) {
    if (ignorable !== undefined) invalid('first-class event must not be ignorable');
    resolved = type;
  } else if (type.startsWith('plugin:')) {
    if (ignorable !== true) invalid('plugin record must be ignorable');
    if (type.length === 'plugin:'.length) invalid('plugin record type must have a suffix');
    resolved = type as PluginRecordType;
  } else {
    throw new SessionFormatError('unknown-event', type);
  }

  if (!('data' in value)) invalid('data is required');
  assertLosslessJson(value['data'], 'invalid-event', '$.data');
  return Object.freeze({
    seq,
    time,
    type: resolved,
    data: Object.freeze(cloneLosslessJson(value['data'])),
    ...(ignorable === true ? { ignorable: true as const } : {}),
  });
}

/** 事件 seq 从 1 开始且严格连续；空数组是合法 header-only log。 */
export function assertEventSequence(events: readonly ExecutorEvent[]): void {
  for (let index = 0; index < events.length; index += 1) {
    const current = events[index];
    if (current === undefined) throw new SessionFormatError('sequence', `missing event at ${String(index)}`);
    const expected = index + 1;
    if (current.seq !== expected) {
      const previous = events[index - 1];
      throw new SessionFormatError(
        'sequence',
        `event ${String(index)} has seq ${String(current.seq)}; expected ${String(expected)}`
          + (previous === undefined ? '' : ` after ${String(previous.seq)}`),
      );
    }
  }
}
