/** 16 个 first-class 事件组，顺序即 spec 的分类树顺序。 */
export const EXECUTOR_EVENT_GROUPS = [
  'session', 'link', 'turn', 'step', 'clock', 'market', 'action', 'risk', 'venue',
  'order', 'fill', 'position', 'account', 'reconcile', 'error', 'title',
] as const;

export type ExecutorEventGroup = (typeof EXECUTOR_EVENT_GROUPS)[number];

/** 53 个 first-class 事件类型。 */
export const EXECUTOR_EVENT_TYPES = [
  'session/created', 'session/running', 'session/paused', 'session/stopped', 'session/interrupted',
  'session/failed', 'session/policy',
  'link/agent', 'link/unlinked', 'link/repaired',
  'turn/start', 'turn/end',
  'step/start', 'step/end',
  'clock/started', 'clock/tick', 'clock/coalesced', 'clock/stopped',
  'market/stream/open', 'market/stream/error', 'market/stream/close', 'market/bar',
  'market/observation', 'market/gap',
  'action/call', 'action/result', 'action/rejected',
  'risk/assess', 'risk/kill-switch',
  'venue/call', 'venue/result', 'venue/error',
  'order/intent', 'order/submitted', 'order/ack', 'order/partial', 'order/filled', 'order/canceled',
  'order/rejected', 'order/expired', 'order/unknown', 'order/reconciled',
  'fill/fill', 'position/snapshot', 'account/snapshot',
  'reconcile/started', 'reconcile/drift', 'reconcile/assigned', 'reconcile/resolved', 'reconcile/finished', 'reconcile/failed',
  'error/error', 'title/title',
] as const;

export type ExecutorEventType = (typeof EXECUTOR_EVENT_TYPES)[number];

const TYPE_SET: ReadonlySet<string> = new Set(EXECUTOR_EVENT_TYPES);

/** 类型名前缀。 */
export function groupOf(type: ExecutorEventType): ExecutorEventGroup {
  return type.slice(0, type.indexOf('/')) as ExecutorEventGroup;
}

/** 判断一个字符串是否是 first-class 事件类型。 */
export function isExecutorEventType(value: string): value is ExecutorEventType {
  return TYPE_SET.has(value);
}
