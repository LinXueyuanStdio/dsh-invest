import { SessionFormatError } from './errors.ts';
import { assertLosslessJson } from './json.ts';

/** 归本文件校验的九组；其余组各有自己的 payload guard。 */
const ACCOUNT_GROUPS: ReadonlySet<string> = new Set([
  'order', 'fill', 'book', 'reconcile', 'error', 'checkpoint', 'log', 'title', 'strategy',
]);

const CONTROL = /[\u0000-\u001f\u007f]/;

const MODES = ['paper', 'live', 'testnet', 'backtest'] as const;
const KINDS = ['standard', 'protective'] as const;
const SIDES = ['buy', 'sell'] as const;
const ORDER_TYPES = ['market', 'limit'] as const;
const SOURCES = ['session', 'external', 'reconciled'] as const;
/** book/reconcile 快照只认交易所原话；本地账本不是权威。 */
const SNAPSHOT_SOURCES = ['venue'] as const;
const ORDER_STATUSES = ['intent', 'ack', 'partial', 'filled', 'canceled', 'rejected', 'unknown', 'adopted'] as const;
const DECISIONS = ['adopt', 'ignore', 'halt', 'escalate'] as const;
const DRIFT_CAUSES = ['periodic', 'reconnect', 'restore', 'manual', 'unknown'] as const;

type FieldKind =
  | 'text'
  | 'time'
  | 'count'
  | 'counts'
  | 'amount'
  | 'positive'
  | 'boolean'
  | 'lossless'
  | 'mode'
  | 'kind'
  | 'side'
  | 'order-type'
  | 'source'
  | 'snapshot-source'
  | 'order-status'
  | 'decision'
  | 'resolved-by'
  | 'drift-cause';

interface Shape {
  readonly required: readonly string[];
  readonly optional: readonly string[];
  readonly kinds: Readonly<Record<string, FieldKind>>;
}

interface AccountPayload {
  readonly [field: string]: unknown;
}

function invalid(group: string, detail: string): never {
  throw new SessionFormatError('invalid-event', `${group} ${detail}`);
}

function plain(value: unknown, group: string): AccountPayload {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    invalid(group, 'payload must be a plain object');
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid(group, 'payload must be a plain object');
  return value as AccountPayload;
}

function text(value: unknown, group: string, label: string, max = 200): void {
  if (typeof value !== 'string' || value === '' || value.length > max || CONTROL.test(value)) {
    invalid(group, `${label} must be a non-empty string of at most ${String(max)} characters`);
  }
}

function time(value: unknown, group: string, label: string): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    invalid(group, `${label} must be a non-negative safe integer`);
  }
}

function count(value: unknown, group: string, label: string): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    invalid(group, `${label} must be a safe integer >= 0`);
  }
}

function counts(value: unknown, group: string, label: string): void {
  if (!Array.isArray(value)) invalid(group, `${label} must be an array`);
  // 稀疏数组的洞不会被 forEach 看到，先过一遍 JSON 往返再按索引校验。
  assertLosslessJson(value, 'invalid-event', label);
  for (let index = 0; index < value.length; index += 1) {
    count(value[index], group, `${label}[${String(index)}]`);
  }
}

function amount(value: unknown, group: string, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    invalid(group, `${label} must be a non-negative finite number`);
  }
}

function positive(value: unknown, group: string, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    invalid(group, `${label} must be a positive finite number`);
  }
}

function boolean(value: unknown, group: string, label: string): void {
  if (typeof value !== 'boolean') invalid(group, `${label} must be a boolean`);
}

function lossless(value: unknown, group: string, label: string): void {
  assertLosslessJson(value, 'invalid-event', label);
}

function oneOf(value: unknown, allowed: readonly string[], group: string, label: string): void {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    invalid(group, `${label} must be one of ${allowed.join(', ')}`);
  }
}

function shape(required: readonly string[], optional: readonly string[], kinds: Record<string, FieldKind>): Shape {
  return { required, optional, kinds };
}

/** 八个 order 状态共用一个形状；status 与类型后缀的一致性由 dependent 校验。 */
function orderShape(): Shape {
  return shape(
    ['clientOrderId', 'status'],
    [
      'executorId', 'accountId', 'mode', 'orderId', 'venueOrderId', 'qty', 'price', 'kind',
      'instrument', 'side', 'orderType', 'reduceOnly', 'leverage', 'filledQty', 'source',
    ],
    {
      clientOrderId: 'text', status: 'order-status', executorId: 'text', accountId: 'text',
      mode: 'mode', orderId: 'text', venueOrderId: 'text', qty: 'amount', price: 'amount',
      kind: 'kind', instrument: 'text', side: 'side', orderType: 'order-type',
      reduceOnly: 'boolean', leverage: 'positive', filledQty: 'amount', source: 'source',
    },
  );
}

/** §09 catalog 的 account 九组；字段即该 type 的全部合法键。 */
const SHAPES: Readonly<Record<string, Shape>> = {
  'order/intent': orderShape(),
  'order/ack': orderShape(),
  'order/partial': orderShape(),
  'order/filled': orderShape(),
  'order/canceled': orderShape(),
  'order/rejected': orderShape(),
  'order/unknown': orderShape(),
  'order/adopted': orderShape(),

  'fill/fill': shape(
    ['fillId', 'orderId', 'qty', 'price', 'source'],
    ['executorId', 'accountId', 'mode', 'fee'],
    {
      fillId: 'text', orderId: 'text', qty: 'positive', price: 'positive', source: 'source',
      executorId: 'text', accountId: 'text', mode: 'mode', fee: 'amount',
    },
  ),

  'book/snapshot': shape(
    ['executorId', 'accountId', 'source'],
    ['positions', 'balances', 'at'],
    {
      executorId: 'text', accountId: 'text', source: 'snapshot-source',
      positions: 'lossless', balances: 'lossless', at: 'time',
    },
  ),

  'reconcile/started': shape(
    ['reconcileId'],
    ['round', 'cause', 'scope', 'executorId', 'accountId'],
    {
      reconcileId: 'text', round: 'count', cause: 'drift-cause', scope: 'text',
      executorId: 'text', accountId: 'text',
    },
  ),
  'reconcile/snapshot': shape(
    ['executorId', 'accountId', 'source'],
    ['orders', 'positions', 'balances'],
    {
      executorId: 'text', accountId: 'text', source: 'snapshot-source',
      orders: 'lossless', positions: 'lossless', balances: 'lossless',
    },
  ),
  'reconcile/drift': shape(
    ['driftId', 'class', 'policyId', 'decision'],
    ['field', 'local', 'venue', 'instrument', 'severity', 'executorId', 'accountId'],
    {
      driftId: 'text', class: 'text', policyId: 'text', decision: 'decision',
      field: 'text', local: 'lossless', venue: 'lossless', instrument: 'text', severity: 'text',
      executorId: 'text', accountId: 'text',
    },
  ),
  'reconcile/resolved': shape(
    ['driftId', 'decision', 'policyId', 'by'],
    ['resultingSeqs', 'outstanding'],
    {
      driftId: 'text', decision: 'decision', policyId: 'text', by: 'resolved-by',
      resultingSeqs: 'counts', outstanding: 'boolean',
    },
  ),
  'reconcile/finished': shape(['driftCount', 'unresolvedCount'], ['executorId', 'accountId'], {
    driftCount: 'count', unresolvedCount: 'count', executorId: 'text', accountId: 'text',
  }),
  'reconcile/failed': shape(['reason', 'retryable'], ['executorId', 'accountId'], {
    reason: 'text', retryable: 'boolean', executorId: 'text', accountId: 'text',
  }),

  'error/raised': shape(['code', 'scope', 'retryable', 'message'], [], {
    code: 'text', scope: 'text', retryable: 'boolean', message: 'text',
  }),
  'error/cleared': shape(['code', 'scope', 'retryable', 'message'], [], {
    code: 'text', scope: 'text', retryable: 'boolean', message: 'text',
  }),

  'checkpoint/created': shape(['coversThroughSeq', 'projectionDigest'], [], {
    coversThroughSeq: 'count', projectionDigest: 'text',
  }),
  'log/repaired': shape(['truncatedToSeq'], [], { truncatedToSeq: 'count' }),
  'title/title': shape(['title'], [], { title: 'text' }),
  'strategy/revision': shape(['revision', 'digest'], [], { revision: 'count', digest: 'text' }),
};

/** 本文件能校验的 type 全集；测试用它钉住「目录里九组的每个 type 都有形状」。 */
export const ACCOUNT_PAYLOAD_TYPES: readonly string[] = Object.freeze(Object.keys(SHAPES));

function field(group: string, name: string, kind: FieldKind, value: unknown, label: string): void {
  switch (kind) {
    case 'text':
      return text(value, group, `${label}.${name}`);
    case 'time':
      return time(value, group, `${label}.${name}`);
    case 'count':
      return count(value, group, `${label}.${name}`);
    case 'counts':
      return counts(value, group, `${label}.${name}`);
    case 'amount':
      return amount(value, group, `${label}.${name}`);
    case 'positive':
      return positive(value, group, `${label}.${name}`);
    case 'boolean':
      return boolean(value, group, `${label}.${name}`);
    case 'lossless':
      return lossless(value, group, `${label}.${name}`);
    case 'mode':
      return oneOf(value, MODES, group, `${label}.${name}`);
    case 'kind':
      return oneOf(value, KINDS, group, `${label}.${name}`);
    case 'side':
      return oneOf(value, SIDES, group, `${label}.${name}`);
    case 'order-type':
      return oneOf(value, ORDER_TYPES, group, `${label}.${name}`);
    case 'source':
      return oneOf(value, SOURCES, group, `${label}.${name}`);
    case 'snapshot-source':
      return oneOf(value, SNAPSHOT_SOURCES, group, `${label}.${name}`);
    case 'order-status':
      return oneOf(value, ORDER_STATUSES, group, `${label}.${name}`);
    case 'decision':
      return oneOf(value, DECISIONS, group, `${label}.${name}`);
    case 'resolved-by':
      return oneOf(value, ['policy'], group, `${label}.${name}`);
    case 'drift-cause':
      return oneOf(value, DRIFT_CAUSES, group, `${label}.${name}`);
    default:
      return invalid(group, `${label}.${name} has no validator`);
  }
}

/** 单条 payload 内部的字段依赖；跨事件不变量不在格式层。 */
function dependent(type: string, payload: AccountPayload, label: string): void {
  if (!type.startsWith('order/')) return;
  const suffix = type.slice('order/'.length);
  if (payload.status !== suffix) invalid('order', `${label}.status must be ${suffix}`);
}

/**
 * 校验 §09 account 组的一条 payload：必填键、可选键类型、枚举、order 状态与类型同名；
 * 不推断跨事件不变量（一条 drift 只 resolved 一次、终态后不再变之类属于 projection）。
 */
export function assertAccountPayload(type: string, data: unknown): void {
  const slash = type.indexOf('/');
  const group = slash < 0 ? type : type.slice(0, slash);
  const shapeOf = slash < 0 ? undefined : SHAPES[type];
  if (shapeOf === undefined || !ACCOUNT_GROUPS.has(group)) {
    throw new SessionFormatError('unknown-event', `account payload does not cover ${type}`);
  }
  const payload = plain(data, group);
  const label = type.slice(slash + 1);
  const allowed = new Set([...shapeOf.required, ...shapeOf.optional]);
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) invalid(group, `${label} has unknown key ${key}`);
  }
  for (const key of shapeOf.required) {
    if (!(key in payload)) invalid(group, `${label}.${key} is required`);
  }
  for (const key of allowed) {
    if (!(key in payload)) continue;
    const value = payload[key];
    if (value === undefined) {
      if (shapeOf.required.includes(key)) invalid(group, `${label}.${key} is required`);
      continue;
    }
    const kind = shapeOf.kinds[key];
    if (kind === undefined) invalid(group, `${label}.${key} has no validator`);
    field(group, key, kind, value, label);
  }
  dependent(type, payload, label);
}
