import { SessionFormatError } from './errors.ts';
import { assertLosslessJson } from './json.ts';

export type ActionTarget =
  | { readonly kind: 'compose' }
  | { readonly kind: 'executor'; readonly executorId: string; readonly accountId: string };

export interface ExecutorActionCall {
  readonly actionId: string;
  readonly name: string;
  readonly actor: 'human' | 'agent' | 'loop' | 'automation';
  readonly admission: 'immediate' | 'next-step' | 'next-turn' | 'inject';
  readonly target: ActionTarget;
  readonly args: unknown;
  readonly rationale?: string;
  readonly strategyRef?: string;
  readonly agentCallId?: string | null;
}

export interface ExecutorApproval {
  readonly outcome: 'approved' | 'rejected';
  readonly decidedBy: string;
  readonly decidedAt?: number;
  readonly decisionSource: 'human' | 'agent' | 'timeout';
  readonly policy: string;
  readonly deadline: number;
}

export interface ExecutorActionResult {
  readonly actionId: string;
  readonly status: 'accepted' | 'rejected' | 'unknown';
  readonly approval?: ExecutorApproval;
  readonly data?: unknown;
}

export type ExecutorOrderStatus =
  | 'intent' | 'submitted' | 'ack' | 'partial' | 'filled' | 'canceled' | 'rejected'
  | 'expired' | 'unknown' | 'reconciled';

export interface ExecutorOrderEvent {
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly clientOrderId: string;
  readonly status: ExecutorOrderStatus;
  readonly orderId?: string;
  readonly qty?: number;
  readonly price?: number;
  readonly kind?: 'standard' | 'protective';
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly orderType?: 'market' | 'limit';
  readonly reduceOnly?: boolean;
  readonly leverage?: number;
  readonly filledQty?: number;
}

export interface ExecutorFillEvent {
  readonly fillId: string;
  readonly orderId: string;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly qty: number;
  readonly price: number;
  readonly fee: number;
  readonly source: 'session' | 'external' | 'reconciled';
}

export interface ReconcileResolved {
  readonly taskId: string;
  readonly executorId?: string;
  readonly diff: readonly { readonly field: string; readonly local: string; readonly external: string }[];
  readonly resolvedBy: string;
}

const CALL_KEYS = new Set(['actionId', 'name', 'actor', 'admission', 'target', 'args', 'rationale', 'strategyRef', 'agentCallId']);
const RESULT_KEYS = new Set(['actionId', 'status', 'approval', 'data']);
const ORDER_KEYS = new Set([
  'executorId', 'accountId', 'mode', 'clientOrderId', 'status', 'orderId', 'qty', 'price', 'kind',
  'instrument', 'side', 'orderType', 'reduceOnly', 'leverage', 'filledQty',
]);
const FILL_KEYS = new Set(['fillId', 'orderId', 'executorId', 'accountId', 'mode', 'qty', 'price', 'fee', 'source']);
const APPROVAL_KEYS = new Set(['outcome', 'decidedBy', 'decidedAt', 'decisionSource', 'policy', 'deadline']);

function invalid(detail: string): never {
  throw new SessionFormatError('invalid-event', detail);
}

function plain(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(`${label} must be a plain object`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid(`${label} must be a plain object`);
  return value as Record<string, unknown>;
}

function onlyKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): void {
  const extra = Object.keys(value).find((key) => !allowed.has(key));
  if (extra !== undefined) invalid(`${label} has unknown key ${extra}`);
}

function text(value: unknown, label: string, max = 200): string {
  if (typeof value !== 'string' || value === '' || value.length > max) {
    invalid(`${label} must be a non-empty string`);
  }
  return value;
}

function target(value: unknown): ActionTarget {
  const data = plain(value, 'target');
  const kind = data['kind'];
  if (kind === 'compose') {
    if (Object.keys(data).some((key) => key !== 'kind')) invalid('target has unexpected fields');
    return Object.freeze({ kind: 'compose' });
  }
  if (kind === 'executor') {
    onlyKeys(data, new Set(['kind', 'executorId', 'accountId']), 'target');
    return Object.freeze({
      kind: 'executor',
      executorId: text(data['executorId'], 'target.executorId'),
      accountId: text(data['accountId'], 'target.accountId'),
    });
  }
  return invalid('target must be compose or executor');
}

/** 校验 action/call 载荷；target 是必填且只有 compose/executor 两种。 */
export function assertActionCall(value: unknown): asserts value is ExecutorActionCall {
  const data = plain(value, 'action');
  onlyKeys(data, CALL_KEYS, 'action');
  if (!('target' in data)) invalid('target is required');
  if (!('args' in data)) invalid('args is required');
  const actor = data['actor'];
  if (actor !== 'human' && actor !== 'agent' && actor !== 'loop' && actor !== 'automation') {
    invalid('action.actor is invalid');
  }
  const admission = data['admission'];
  if (admission !== 'immediate' && admission !== 'next-step' && admission !== 'next-turn' && admission !== 'inject') {
    invalid('action.admission is invalid');
  }
  assertLosslessJson(data['args'], 'invalid-event', '$.action.args');
  const call: ExecutorActionCall = {
    actionId: text(data['actionId'], 'action.actionId'),
    name: text(data['name'], 'action.name'),
    actor,
    admission,
    target: target(data['target']),
    args: data['args'],
    ...(data['rationale'] === undefined ? {} : { rationale: text(data['rationale'], 'action.rationale') }),
    ...(data['strategyRef'] === undefined ? {} : { strategyRef: text(data['strategyRef'], 'action.strategyRef') }),
    ...(data['agentCallId'] === undefined
      ? {}
      : { agentCallId: data['agentCallId'] === null ? null : text(data['agentCallId'], 'action.agentCallId') }),
  };
  Object.freeze(call);
}

function approval(value: unknown): ExecutorApproval {
  const data = plain(value, 'approval');
  onlyKeys(data, APPROVAL_KEYS, 'approval');
  const outcome = data['outcome'];
  if (outcome !== 'approved' && outcome !== 'rejected') invalid('approval.outcome is invalid');
  const source = data['decisionSource'];
  if (source !== 'human' && source !== 'agent' && source !== 'timeout') invalid('approval.decisionSource is invalid');
  if (typeof data['deadline'] !== 'number' || !Number.isSafeInteger(data['deadline']) || data['deadline'] < 0) {
    invalid('approval.deadline must be a non-negative safe integer');
  }
  if (data['decidedAt'] !== undefined
    && (typeof data['decidedAt'] !== 'number' || !Number.isSafeInteger(data['decidedAt']) || data['decidedAt'] < 0)) {
    invalid('approval.decidedAt must be a non-negative safe integer');
  }
  return Object.freeze({
    outcome,
    decidedBy: text(data['decidedBy'], 'approval.decidedBy'),
    decisionSource: source,
    policy: text(data['policy'], 'approval.policy'),
    deadline: data['deadline'],
    ...(data['decidedAt'] === undefined ? {} : { decidedAt: data['decidedAt'] }),
  });
}

/** 校验 action/result；approval 只能是结果字段。 */
export function assertActionResult(value: unknown): asserts value is ExecutorActionResult {
  const data = plain(value, 'result');
  onlyKeys(data, RESULT_KEYS, 'result');
  const status = data['status'];
  if (status !== 'accepted' && status !== 'rejected' && status !== 'unknown') invalid('result.status is invalid');
  text(data['actionId'], 'result.actionId');
  if (data['data'] !== undefined) assertLosslessJson(data['data'], 'invalid-event', '$.result.data');
  if (data['approval'] !== undefined) approval(data['approval']);
}

/** 校验 link/agent：1:1 绑定的 agent session 必须有 id。 */
export function assertLinkAgent(value: unknown): void {
  const data = plain(value, 'link');
  onlyKeys(data, new Set(['sessionId', 'linkId']), 'link');
  text(data['sessionId'], 'link.sessionId');
  if (data['linkId'] !== undefined) text(data['linkId'], 'link.linkId');
}

/** 校验 order/* 载荷；unknown/reconciled 都是合法状态。 */
export function assertOrderEvent(value: unknown): asserts value is ExecutorOrderEvent {
  const data = plain(value, 'order');
  onlyKeys(data, ORDER_KEYS, 'order');
  const mode = data['mode'];
  if (mode !== 'paper' && mode !== 'live') invalid('mode must be paper or live');
  const status = data['status'];
  const statuses: readonly string[] = ['intent', 'submitted', 'ack', 'partial', 'filled', 'canceled', 'rejected', 'expired', 'unknown', 'reconciled'];
  if (typeof status !== 'string' || !statuses.includes(status)) invalid('status is invalid');
  text(data['executorId'], 'order.executorId');
  text(data['accountId'], 'order.accountId');
  text(data['clientOrderId'], 'order.clientOrderId');
  if (data['orderId'] !== undefined) text(data['orderId'], 'order.orderId');
  for (const key of ['qty', 'price'] as const) {
    if (data[key] !== undefined && (typeof data[key] !== 'number' || !Number.isFinite(data[key]) || data[key] < 0)) {
      invalid(`order.${key} must be a non-negative finite number`);
    }
  }
  if (data['kind'] !== undefined && data['kind'] !== 'standard' && data['kind'] !== 'protective') {
    invalid('order.kind is invalid');
  }
  if (data['instrument'] !== undefined) text(data['instrument'], 'order.instrument');
  if (data['side'] !== undefined && data['side'] !== 'buy' && data['side'] !== 'sell') invalid('order.side is invalid');
  if (data['orderType'] !== undefined && data['orderType'] !== 'market' && data['orderType'] !== 'limit') invalid('order.orderType is invalid');
  if (data['reduceOnly'] !== undefined && typeof data['reduceOnly'] !== 'boolean') invalid('order.reduceOnly must be boolean');
  if (data['leverage'] !== undefined && (typeof data['leverage'] !== 'number' || !Number.isFinite(data['leverage']) || data['leverage'] <= 0)) {
    invalid('order.leverage must be positive');
  }
  if (data['filledQty'] !== undefined && (typeof data['filledQty'] !== 'number' || !Number.isFinite(data['filledQty']) || data['filledQty'] < 0)) {
    invalid('order.filledQty must be non-negative');
  }
}

/** 校验 fill/fill；fillId 必须存在且数量/价格为负。 */
export function assertFillEvent(value: unknown): asserts value is ExecutorFillEvent {
  const data = plain(value, 'fill');
  onlyKeys(data, FILL_KEYS, 'fill');
  for (const key of ['fillId', 'orderId', 'executorId', 'accountId'] as const) text(data[key], `fill.${key}`);
  if (data['mode'] !== 'paper' && data['mode'] !== 'live') invalid('fill.mode is invalid');
  if (data['source'] !== 'session' && data['source'] !== 'external' && data['source'] !== 'reconciled') {
    invalid('fill.source is invalid');
  }
  if (typeof data['qty'] !== 'number' || !Number.isFinite(data['qty']) || data['qty'] <= 0) {
    invalid('fill.qty must be positive');
  }
  if (typeof data['price'] !== 'number' || !Number.isFinite(data['price']) || data['price'] <= 0) {
    invalid('fill.price must be positive');
  }
  if (typeof data['fee'] !== 'number' || !Number.isFinite(data['fee']) || data['fee'] < 0) {
    invalid('fill.fee must be non-negative');
  }
}

/** 校验 reconcile/resolved 的 diff 与 resolvedBy。 */
export function assertReconcileResolved(value: unknown): asserts value is ReconcileResolved {
  const data = plain(value, 'reconcile');
  onlyKeys(data, new Set(['taskId', 'executorId', 'diff', 'resolvedBy']), 'reconcile');
  if (!Array.isArray(data['diff'])) invalid('reconcile.diff must be an array');
  for (const entry of data['diff']) {
    const row = plain(entry, 'reconcile.diff entry');
    onlyKeys(row, new Set(['field', 'local', 'external']), 'reconcile.diff entry');
    text(row['field'], 'reconcile.diff.field');
    text(row['local'], 'reconcile.diff.local');
    text(row['external'], 'reconcile.diff.external');
  }
  text(data['taskId'], 'reconcile.taskId');
  text(data['resolvedBy'], 'reconcile.resolvedBy');
  if (data['executorId'] !== undefined) text(data['executorId'], 'reconcile.executorId');
  assertLosslessJson(data['diff'], 'invalid-event', '$.reconcile.diff');
}
