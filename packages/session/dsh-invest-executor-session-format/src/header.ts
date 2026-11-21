import { SessionFormatError } from './errors.ts';
import { cloneLosslessJson, assertLosslessJson } from './json.ts';
import { parseSessionClock, type ExecutorSessionClock } from './clock.ts';

/** compose.executors[] 的一项；executorId 沿用 mode:venue:marketType[:timeframe]。 */
export interface ComposedExecutorRef {
  readonly executorId: string;
  readonly pluginId: string;
  readonly kind: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly accountId: string;
  readonly venue: string;
  readonly accountRef: string;
  /** paper 账户的起始现金；live 忽略。 */
  readonly initialCash?: number;
  /** paper 衍生品账户的杠杆；live 读账户配置。 */
  readonly leverage?: number;
}

/** 不可变的 executor session header。 */
export interface ExecutorSessionHeader {
  readonly type: 'executor-session';
  readonly version: 1;
  readonly executorSessionId: string;
  readonly createdAt: number;
  readonly origin: 'agent' | 'human';
  readonly clock: ExecutorSessionClock;
  readonly compose: { readonly executors: readonly ComposedExecutorRef[] };
  readonly risk: { readonly mode: string; readonly limits: Record<string, unknown> };
}

const SECRET_KEY = /secret|token|api[_-]?key|password|passphrase|private[_-]?key|credential|authorization|cookie/i;
const CONTROL = /[\u0000-\u001f]/;
const TOP_KEYS = ['type', 'version', 'executorSessionId', 'createdAt', 'origin', 'clock', 'compose', 'risk'] as const;
const EXECUTOR_KEYS = ['executorId', 'pluginId', 'kind', 'mode', 'accountId', 'venue', 'accountRef'] as const;
const EXECUTOR_OPTIONAL_KEYS = ['initialCash', 'leverage'] as const;

function invalid(detail: string): never {
  throw new SessionFormatError('invalid-header', detail);
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], detail: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    invalid(`${detail} has unknown or missing keys`);
  }
}

function scanSecrets(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => { scanSecrets(item, `${path}[${String(index)}]`); });
    return;
  }
  if (!isPlain(value)) return;
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) throw new SessionFormatError('secret-field', `${path}.${key}`);
    scanSecrets(item, `${path}.${key}`);
  }
}

function stringField(value: unknown, key: string, max = 200): string {
  if (typeof value !== 'string' || value === '' || value.length > max || CONTROL.test(value)) {
    invalid(`${key} must be a non-empty string of at most ${String(max)} characters`);
  }
  return value;
}

function parseExecutor(value: unknown, index: number): ComposedExecutorRef {
  if (!isPlain(value)) invalid(`compose.executors[${String(index)}] must be a plain object`);
  const allowed = new Set<string>([...EXECUTOR_KEYS, ...EXECUTOR_OPTIONAL_KEYS]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) invalid(`compose.executors[${String(index)}] has unknown key ${key}`);
  }
  for (const key of EXECUTOR_KEYS) {
    if (!(key in value)) invalid(`compose.executors[${String(index)}] is missing ${key}`);
  }
  const mode = value['mode'];
  if (mode !== 'paper' && mode !== 'live' && mode !== 'testnet' && mode !== 'backtest') invalid(`compose.executors[${String(index)}].mode must be paper, live, testnet or backtest`);
  const initialCash = value['initialCash'];
  if (initialCash !== undefined && (typeof initialCash !== 'number' || !Number.isFinite(initialCash) || initialCash < 0)) {
    invalid(`compose.executors[${String(index)}].initialCash must be a non-negative number`);
  }
  const leverage = value['leverage'];
  if (leverage !== undefined && (typeof leverage !== 'number' || !Number.isFinite(leverage) || leverage <= 0)) {
    invalid(`compose.executors[${String(index)}].leverage must be positive`);
  }
  return Object.freeze({
    executorId: stringField(value['executorId'], `compose.executors[${String(index)}].executorId`),
    pluginId: stringField(value['pluginId'], `compose.executors[${String(index)}].pluginId`),
    kind: stringField(value['kind'], `compose.executors[${String(index)}].kind`),
    mode,
    accountId: stringField(value['accountId'], `compose.executors[${String(index)}].accountId`),
    venue: stringField(value['venue'], `compose.executors[${String(index)}].venue`),
    accountRef: stringField(value['accountRef'], `compose.executors[${String(index)}].accountRef`),
    ...(initialCash === undefined ? {} : { initialCash }),
    ...(leverage === undefined ? {} : { leverage }),
  });
}

/** 校验 executor/account 在 header 内唯一。 */
export function assertHeaderSequence(header: ExecutorSessionHeader): void {
  const executors = new Set<string>();
  const accounts = new Set<string>();
  for (const executor of header.compose.executors) {
    if (executors.has(executor.executorId)) invalid(`duplicate executorId ${executor.executorId}`);
    executors.add(executor.executorId);
    if (accounts.has(executor.accountId)) invalid(`duplicate accountId ${executor.accountId}`);
    accounts.add(executor.accountId);
  }
}

function freezeHeader(header: ExecutorSessionHeader): ExecutorSessionHeader {
  Object.freeze(header.clock.schedule);
  Object.freeze(header.clock);
  for (const executor of header.compose.executors) Object.freeze(executor);
  Object.freeze(header.compose.executors);
  Object.freeze(header.compose);
  Object.freeze(header.risk.limits);
  Object.freeze(header.risk);
  return Object.freeze(header);
}

/** 解析并冻结一个 immutable header；不补 clock 默认。 */
export function parseExecutorSessionHeader(value: unknown): ExecutorSessionHeader {
  if (!isPlain(value)) invalid('header must be a plain object');
  scanSecrets(value, '$');
  const unknown = Object.keys(value).filter((key) => !(TOP_KEYS as readonly string[]).includes(key));
  if (unknown.length > 0) invalid(`unknown header key ${unknown[0] ?? ''}`);

  if (!('compose' in value) || !isPlain(value['compose']) || !('executors' in value['compose'])) {
    throw new SessionFormatError('missing-executors', 'compose.executors missing');
  }
  if (value['type'] !== 'executor-session') invalid('type must be executor-session');
  if (value['version'] !== 1) invalid('version must be 1');
  const executorSessionId = stringField(value['executorSessionId'], 'executorSessionId', 512);
  if (typeof value['createdAt'] !== 'number' || !Number.isSafeInteger(value['createdAt']) || value['createdAt'] < 0) {
    invalid('createdAt must be a non-negative safe integer');
  }
  if (value['origin'] !== 'agent' && value['origin'] !== 'human') invalid('origin must be agent or human');
  if (!('clock' in value)) invalid('clock missing');
  const clock = parseSessionClock(value['clock']);

  const composeValue = value['compose'];
  exactKeys(composeValue, ['executors'], 'compose');
  const rawExecutors = composeValue['executors'];
  if (!Array.isArray(rawExecutors) || rawExecutors.length < 1 || rawExecutors.length > 64) {
    throw new SessionFormatError('missing-executors', 'compose.executors must contain 1..64 entries');
  }
  const executors = rawExecutors.map((entry, index) => parseExecutor(entry, index));

  if (!('risk' in value) || !isPlain(value['risk'])) invalid('risk must be a plain object');
  const riskValue = value['risk'];
  exactKeys(riskValue, ['mode', 'limits'], 'risk');
  const riskMode = stringField(riskValue['mode'], 'risk.mode');
  if (!isPlain(riskValue['limits'])) invalid('risk.limits must be a plain object');
  assertLosslessJson(riskValue['limits'], 'invalid-header', '$.risk.limits');

  const parsed: ExecutorSessionHeader = {
    type: 'executor-session',
    version: 1,
    executorSessionId,
    createdAt: value['createdAt'],
    origin: value['origin'],
    clock,
    compose: { executors },
    risk: { mode: riskMode, limits: riskValue['limits'] },
  };
  assertHeaderSequence(parsed);
  return freezeHeader(cloneLosslessJson(parsed));
}
