import { SessionFormatError } from '../errors.ts';
import { assertLosslessJson, cloneLosslessJson } from '../json.ts';

export type ComposedAccountModeV2 = 'paper' | 'live' | 'testnet' | 'backtest';

/** header.accounts[] 的一项。instruments 是该账户出生时点名的标的，不随订阅变化。 */
export interface ComposedAccountV2 {
  readonly executorId: string;
  readonly pluginId: string;
  readonly kind: string;
  readonly mode: ComposedAccountModeV2;
  readonly venue: string;
  readonly accountId: string;
  readonly accountRef: string;
  readonly instruments: readonly string[];
}

export interface SessionStrategyRefV2 {
  readonly strategyId: string;
  readonly revision: number;
  /** 缺省表示该 revision 未带脚本摘要；有值时必须非空。 */
  readonly digest?: string;
}

export interface SessionPolicyV2 {
  readonly version: number;
  readonly value: unknown;
}

/** 不可变的 v2 session header；header 只写出生事实。 */
export interface ExecutorSessionHeaderV2 {
  readonly v: 2;
  readonly kind: 'header';
  readonly sessionId: string;
  readonly seq: 0;
  readonly createdAt: number;
  readonly by: string;
  readonly timezone: string;
  readonly restore: 'auto' | 'manual';
  readonly agents: readonly string[];
  readonly accounts: readonly ComposedAccountV2[];
  readonly strategy?: SessionStrategyRefV2;
  readonly policies: Readonly<Record<string, SessionPolicyV2>>;
  readonly generation: number;
}

const HEADER_KEYS = [
  'v', 'kind', 'sessionId', 'seq', 'createdAt', 'by', 'timezone', 'restore',
  'agents', 'accounts', 'policies', 'generation',
] as const;
const HEADER_OPTIONAL_KEYS = ['strategy'] as const;
const ACCOUNT_KEYS = [
  'executorId', 'pluginId', 'kind', 'mode', 'venue', 'accountId', 'accountRef', 'instruments',
] as const;
const STRATEGY_KEYS = ['strategyId', 'revision'] as const;
const STRATEGY_OPTIONAL_KEYS = ['digest'] as const;
const POLICY_KEYS = ['version', 'value'] as const;
const CONTROL = /[\u0000-\u001f]/;

function invalid(detail: string): never {
  throw new SessionFormatError('invalid-header', detail);
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  label: string,
): void {
  const allowed = new Set<string>([...required, ...optional]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) invalid(`${label} has unknown key ${key}`);
  }
  for (const key of required) {
    if (!(key in value)) invalid(`${label} is missing ${key}`);
  }
}

function stringField(value: unknown, label: string, max = 200): string {
  if (typeof value !== 'string' || value === '' || value.length > max || CONTROL.test(value)) {
    invalid(`${label} must be a non-empty string of at most ${String(max)} characters`);
  }
  return value;
}

function integerField(value: unknown, label: string, min: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    invalid(`${label} must be a safe integer >= ${String(min)}`);
  }
  return value;
}

function stringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) invalid(`${label} must be an array`);
  return value.map((entry, index) => stringField(entry, `${label}[${String(index)}]`));
}

function assertUnique(values: readonly string[], label: string, kind: string): void {
  const seen = new Set<string>();
  for (const entry of values) {
    if (seen.has(entry)) invalid(`${label} has duplicate ${kind} ${entry}`);
    seen.add(entry);
  }
}

function parseAccount(value: unknown, index: number): ComposedAccountV2 {
  const label = `accounts[${String(index)}]`;
  if (!isPlain(value)) invalid(`${label} must be a plain object`);
  assertKeys(value, ACCOUNT_KEYS, [], label);
  const mode = value['mode'];
  if (mode !== 'paper' && mode !== 'live' && mode !== 'testnet' && mode !== 'backtest') {
    invalid(`${label}.mode must be paper, live, testnet or backtest`);
  }
  const instruments = stringArray(value['instruments'], `${label}.instruments`);
  if (instruments.length === 0) invalid(`${label}.instruments must not be empty`);
  assertUnique(instruments, `${label}.instruments`, 'instrument');
  return Object.freeze({
    executorId: stringField(value['executorId'], `${label}.executorId`),
    pluginId: stringField(value['pluginId'], `${label}.pluginId`),
    kind: stringField(value['kind'], `${label}.kind`),
    mode,
    venue: stringField(value['venue'], `${label}.venue`),
    accountId: stringField(value['accountId'], `${label}.accountId`),
    accountRef: stringField(value['accountRef'], `${label}.accountRef`),
    instruments: Object.freeze(instruments),
  });
}

function parseStrategy(value: unknown): SessionStrategyRefV2 {
  if (!isPlain(value)) invalid('strategy must be a plain object');
  assertKeys(value, STRATEGY_KEYS, STRATEGY_OPTIONAL_KEYS, 'strategy');
  const revision = integerField(value['revision'], 'strategy.revision', 0);
  const digest = value['digest'];
  return Object.freeze({
    strategyId: stringField(value['strategyId'], 'strategy.strategyId'),
    revision,
    ...(digest === undefined ? {} : { digest: stringField(digest, 'strategy.digest') }),
  });
}

function parsePolicies(value: unknown): Readonly<Record<string, SessionPolicyV2>> {
  if (!isPlain(value)) invalid('policies must be a plain object');
  const policies: Record<string, SessionPolicyV2> = {};
  for (const [rawName, entry] of Object.entries(value)) {
    const name = stringField(rawName, 'policies key', 200);
    const label = `policies.${name}`;
    if (!isPlain(entry)) invalid(`${label} must be a plain object`);
    assertKeys(entry, POLICY_KEYS, [], label);
    const version = integerField(entry['version'], `${label}.version`, 1);
    const policyValue = entry['value'];
    assertLosslessJson(policyValue, 'invalid-header', `$.${label}.value`);
    policies[name] = Object.freeze({
      version,
      value: Object.freeze(cloneLosslessJson(policyValue)),
    });
  }
  return Object.freeze(policies);
}

/** v1 header 只读；v2 reader 遇到 v1 出生事实必须报 legacy-format，不能当 v2 解析。 */
function isLegacyHeader(value: Record<string, unknown>): boolean {
  return value['type'] === 'executor-session' || (value['version'] === 1 && !('v' in value));
}

/** 解析并冻结一个 v2 header。 */
export function parseExecutorSessionHeaderV2(value: unknown): ExecutorSessionHeaderV2 {
  if (!isPlain(value)) invalid('header must be a plain object');
  if (isLegacyHeader(value)) {
    throw new SessionFormatError('legacy-format', 'v1 executor-session header is read-only');
  }
  assertKeys(value, HEADER_KEYS, HEADER_OPTIONAL_KEYS, 'header');

  if (value['v'] !== 2) invalid('v must be 2');
  if (value['kind'] !== 'header') invalid('kind must be header');
  if (value['seq'] !== 0) invalid('seq must be 0');
  const sessionId = stringField(value['sessionId'], 'sessionId', 512);
  const createdAt = integerField(value['createdAt'], 'createdAt', 0);
  const by = stringField(value['by'], 'by');
  const timezone = stringField(value['timezone'], 'timezone', 64);

  const restore = value['restore'];
  if (restore !== 'auto' && restore !== 'manual') invalid('restore must be auto or manual');

  const agents = stringArray(value['agents'], 'agents');
  if (agents.length === 0) invalid('agents must not be empty');
  assertUnique(agents, 'agents', 'agent');

  const rawAccounts = value['accounts'];
  if (!Array.isArray(rawAccounts)) invalid('accounts must be an array');
  const accounts = rawAccounts.map((entry, index) => parseAccount(entry, index));
  assertUnique(accounts.map((entry) => entry.executorId), 'accounts', 'executorId');
  assertUnique(accounts.map((entry) => entry.accountId), 'accounts', 'accountId');

  const rawStrategy = value['strategy'];
  const strategy = rawStrategy === undefined ? undefined : parseStrategy(rawStrategy);

  const policies = parsePolicies(value['policies']);
  const generation = integerField(value['generation'], 'generation', 1);

  return Object.freeze({
    v: 2,
    kind: 'header',
    sessionId,
    seq: 0,
    createdAt,
    by,
    timezone,
    restore,
    agents: Object.freeze(agents),
    accounts: Object.freeze(accounts),
    ...(strategy === undefined ? {} : { strategy }),
    policies,
    generation,
  });
}
