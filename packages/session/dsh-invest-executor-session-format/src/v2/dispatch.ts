import { SessionFormatError } from '../errors.ts';
import { parseExecutorEventV2 } from './envelope.ts';
import type { ExecutorEventV2 } from './envelope.ts';
import { groupOfV2, isV2EventType } from './events.ts';
import type { ExecutorV2EventGroup } from './events.ts';
import { assertV2AccountPayload } from './payloads-account.ts';
import { assertV2ControlPayload } from './payloads-control.ts';
import { assertV2ExecutionPayload } from './payloads-execution.ts';

type PayloadGuard = (type: string, data: unknown) => void;

/** 三份 payload guard 各管自己的组；并集正好是目录的 22 组。 */
const GUARD_GROUPS: ReadonlyArray<readonly [PayloadGuard, readonly ExecutorV2EventGroup[]]> = [
  [assertV2ControlPayload, ['session', 'link', 'scheduler', 'trigger', 'cycle', 'market']],
  [assertV2ExecutionPayload, ['inject', 'agent', 'action', 'policy', 'risk', 'approval', 'venue']],
  [assertV2AccountPayload, [
    'order', 'fill', 'book', 'reconcile', 'error', 'checkpoint', 'log', 'title', 'strategy',
  ]],
];

const GUARDS: ReadonlyMap<ExecutorV2EventGroup, PayloadGuard> = new Map(
  GUARD_GROUPS.flatMap(([guard, groups]) => groups.map((group) => [group, guard] as const)),
);

function guardOf(group: ExecutorV2EventGroup): PayloadGuard {
  const guard = GUARDS.get(group);
  // 目录里的组都在表内；这里只防目录与 dispatch 表漂移。
  if (guard === undefined) throw new SessionFormatError('unknown-event', `no payload guard for group ${group}`);
  return guard;
}

/**
 * 校验一条 v2 事件：先过信封（版本、seq/at、type 目录、refs、data 无损），
 * 再按 type 的组派发到对应 payload guard。`plugin:` 记录只过信封。
 */
export function assertExecutorV2Event(value: unknown): asserts value is ExecutorEventV2 {
  const event = parseExecutorEventV2(value);
  if (!isV2EventType(event.type)) return;
  guardOf(groupOfV2(event.type))(event.type, event.data);
}

export type ExecutorLogFormat = 'v1' | 'v2' | 'legacy-format';

function field(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return (value as Record<string, unknown>)[key];
}

/**
 * 判日志行属于哪一代。v1 的出生标记是 `type + version`，v2 是 `v + kind`；
 * 两种标记并存的行不猜（混合日志一律 legacy-format）。
 */
export function detectLogFormat(value: unknown): ExecutorLogFormat {
  const v = field(value, 'v');
  const kind = field(value, 'kind');
  const type = field(value, 'type');
  const version = field(value, 'version');
  // v1 出生时没有 v 字段；出现 v 就是另一代的血统，两者并存只可能是混合日志。
  const v2Marked = v !== undefined || kind === 'header';
  const v1Marked = type === 'executor-session' || version === 1;
  if (v2Marked && v1Marked) return 'legacy-format';
  if (v === 2 && kind === 'header') return 'v2';
  if (type === 'executor-session' && version === 1) return 'v1';
  return 'legacy-format';
}
