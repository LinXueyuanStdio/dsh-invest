/**
 * 注册前的校验与冻结。
 *
 * 为什么放在这里而不是每个注册表各写一遍：六个面的校验规则如果分散，新增一个面
 * 就会忘记其中一条（例如「label 双语非空」「id 形状」「描述符不能含函数」），
 * 而漏掉的表现是装上了但界面上永远空白。这里一次说清。
 *
 * 失败抛 `TypeError`：这是**编程错误**，不是可恢复的运行时失败；插件的装配层
 * 会把它折成一行告警，不让宿主起不来。
 *
 * @module dsh-invest/shared/plugin/guard
 */

import { idOf, ID_SHAPES } from '../ids.ts';
import type { LocalizedText } from '../locale.ts';
import type { EngineContribution } from './engine.ts';
import type { ExchangeContribution } from './exchange.ts';
import type { ExecutorContribution } from './executor.ts';
import { sanitizeIcon } from './icon.ts';
import type { IconRef } from './atom.ts';
import type { LakeContribution } from './lake.ts';
import type { SourceContribution } from './source.ts';

/** 校验并冻结一条数据源贡献。 */
export function defineSource(contribution: SourceContribution): SourceContribution {
  const d = contribution.descriptor;
  assertId('venue', d.id, 'source.id');
  assertId('provider', d.providerId, 'source.providerId');
  assertId('provider-name', d.endpoint.provider, 'source.endpoint.provider');
  requireLabel(d.label, 'source.label');
  requireText(d.description, 'source.description');
  assertIcon(d.icon, 'source.icon');
  if (d.endpoint.resolutions.length === 0) throw new TypeError('source.endpoint.resolutions 不能为空');
  assertUnique(d.endpoint.resolutions, (value) => value, 'source.endpoint.resolutions');
  if (!(Number.isFinite(d.endpoint.maxLimit) && d.endpoint.maxLimit > 0)) {
    throw new TypeError('source.endpoint.maxLimit 必须是正数');
  }
  if (d.fields.length === 0) throw new TypeError('source.fields 不能为空');
  assertUnique(d.fields, (value) => value, 'source.fields');
  for (const instrument of d.instruments ?? []) {
    assertId('venue', instrument.venue, 'source.instruments[].venue');
    idOf('ticker', instrument.ticker);
  }
  const fallback = d.endpoint.defaultInstrument;
  if (fallback !== undefined) {
    if (fallback.venue !== d.id) {
      throw new TypeError('source.endpoint.defaultInstrument 必须属于这个端点');
    }
    idOf('ticker', fallback.ticker);
  }
  if (d.aliases !== undefined) {
    assertUnique(d.aliases, (value) => value, 'source.aliases');
    for (const alias of d.aliases) if (alias.trim() === '') throw new TypeError('source.aliases 不能含空串');
  }
  assertSourceBehavior(contribution);
  assertJsonSafe(d, 'source.descriptor');
  return deepFreeze(contribution);
}

/** 校验并冻结一条交易所贡献。 */
export function defineExchange(contribution: ExchangeContribution): ExchangeContribution {
  const d = contribution.descriptor;
  assertId('exchange', d.id, 'exchange.id');
  assertId('provider', d.providerId, 'exchange.providerId');
  requireLabel(d.label, 'exchange.label');
  requireText(d.description, 'exchange.description');
  assertIcon(d.icon, 'exchange.icon');
  if (d.modes.length === 0) throw new TypeError('exchange.modes 不能为空');
  assertUnique(d.modes, (value) => value, 'exchange.modes');
  if (d.executors.length === 0) throw new TypeError('exchange.executors 不能为空');
  assertUnique(d.executors, (value) => value, 'exchange.executors');
  for (const executor of d.executors) assertId('executor', executor, 'exchange.executors[]');
  assertCredentialFields(d.credentials, 'exchange.credentials');
  assertUnique(d.capabilities, (value) => value.id, 'exchange.capabilities');
  for (const capability of d.capabilities) {
    assertId('capability', capability.id, 'exchange.capabilities[].id');
    requireLabel(capability.label, 'exchange.capabilities[].label');
  }
  assertJsonSafe(d, 'exchange.descriptor');
  return deepFreeze(contribution);
}

/** 校验并冻结一条执行器贡献。 */
export function defineExecutor(contribution: ExecutorContribution): ExecutorContribution {
  const d = contribution.descriptor;
  assertId('executor', d.id, 'executor.id');
  assertId('provider', d.providerId, 'executor.providerId');
  requireLabel(d.label, 'executor.label');
  requireText(d.description, 'executor.description');
  assertIcon(d.icon, 'executor.icon');
  if (d.modes.length === 0) throw new TypeError('executor.modes 不能为空');
  assertUnique(d.modes, (value) => value, 'executor.modes');
  if (d.orderTypes.length === 0) throw new TypeError('executor.orderTypes 不能为空');
  assertUnique(d.orderTypes, (value) => value, 'executor.orderTypes');
  if (d.venue !== undefined) assertId('venue', d.venue, 'executor.venue');
  assertCredentialFields(d.credentials, 'executor.credentials');
  if (typeof contribution.behavior.place !== 'function') throw new TypeError('executor.behavior.place 必须是函数');
  assertJsonSafe(d, 'executor.descriptor');
  return deepFreeze(contribution);
}

/** 校验并冻结一条湖贡献。 */
export function defineLake(contribution: LakeContribution): LakeContribution {
  const d = contribution.descriptor;
  assertId('venue', d.id, 'lake.id');
  assertId('provider', d.providerId, 'lake.providerId');
  requireLabel(d.label, 'lake.label');
  requireText(d.description, 'lake.description');
  assertIcon(d.icon, 'lake.icon');
  if (d.kinds.length === 0) throw new TypeError('lake.kinds 不能为空');
  assertUnique(d.kinds, (value) => value, 'lake.kinds');
  if (!(Number.isFinite(d.limits.weightPerMinute) && d.limits.weightPerMinute > 0)) {
    throw new TypeError('lake.limits.weightPerMinute 必须是正数');
  }
  for (const key of ['rps', 'concurrent'] as const) {
    const value = d.limits[key];
    if (value !== undefined && !(Number.isFinite(value) && value > 0)) {
      throw new TypeError(`lake.limits.${key} 必须是正数`);
    }
  }
  if (d.defaultScope !== undefined && d.defaultScope.venue !== d.id) {
    throw new TypeError('lake.defaultScope.venue 必须等于 lake.id');
  }
  if (typeof contribution.behavior.listInstruments !== 'function' || typeof contribution.behavior.fetch !== 'function') {
    throw new TypeError('lake.behavior 缺少 listInstruments / fetch');
  }
  assertJsonSafe(d, 'lake.descriptor');
  return deepFreeze(contribution);
}

/** 校验并冻结一条引擎贡献。 */
export function defineEngine(contribution: EngineContribution): EngineContribution {
  const d = contribution.descriptor;
  assertId('engine', d.id, 'engine.id');
  assertId('provider', d.providerId, 'engine.providerId');
  requireLabel(d.label, 'engine.label');
  requireText(d.description, 'engine.description');
  assertIcon(d.icon, 'engine.icon');
  if (d.assetClasses.length === 0) throw new TypeError('engine.assetClasses 不能为空');
  assertUnique(d.assetClasses, (value) => value, 'engine.assetClasses');
  if (d.marketTypes.length === 0) throw new TypeError('engine.marketTypes 不能为空');
  assertUnique(d.marketTypes, (value) => value, 'engine.marketTypes');
  if (d.costs.length === 0) throw new TypeError('engine.costs 不能为空');
  assertUnique(d.costs, (value) => value, 'engine.costs');
  if (d.venues !== undefined) {
    assertUnique(d.venues, (value) => value, 'engine.venues');
    for (const venue of d.venues) assertId('venue', venue, 'engine.venues[]');
  }
  assertJsonSafe(d, 'engine.descriptor');
  return deepFreeze(contribution);
}

/** 一条数据源的行为必须二选一，且函数齐全。 */
function assertSourceBehavior(contribution: SourceContribution): void {
  const data = contribution.data;
  if (data.kind === 'rest') {
    if (typeof data.request !== 'function' || typeof data.parse !== 'function') {
      throw new TypeError('source.data(rest) 需要 request / parse');
    }
  } else if (typeof data.fetch !== 'function') {
    throw new TypeError('source.data(sdk) 需要 fetch');
  }
  if (contribution.ticker !== undefined && (typeof contribution.ticker.parse !== 'function' || typeof contribution.ticker.format !== 'function')) {
    throw new TypeError('source.ticker 需要 parse / format');
  }
  const symbols = contribution.symbols;
  if (symbols !== undefined) {
    if (symbols.kind === 'rest') {
      if (typeof symbols.request !== 'function' || typeof symbols.parse !== 'function') {
        throw new TypeError('source.symbols(rest) 需要 request / parse');
      }
    } else if (typeof symbols.list !== 'function') {
      throw new TypeError('source.symbols(sdk) 需要 list');
    }
  }
  const stream = contribution.stream;
  if (stream !== undefined) {
    if (typeof stream.url !== 'function' || typeof stream.decode !== 'function') {
      throw new TypeError('source.stream 需要 url / decode');
    }
  }
}

/** 校验 id 形状。 */
function assertId(kind: string, value: string, path: string): void {
  const shape = ID_SHAPES[kind];
  if (typeof value !== 'string' || value.trim() === '') throw new TypeError(`${path}: 空 id`);
  if (shape !== undefined && !shape.test(value)) throw new TypeError(`${path}: id 形状不合法（${shape.source}）：${value}`);
}

/** 双语文案必须两份都非空。 */
function requireLabel(value: LocalizedText | undefined, path: string): void {
  if (value === undefined || value.zh.trim() === '' || value.en.trim() === '') {
    throw new TypeError(`${path}: label 必须双语且非空`);
  }
}

/** 可选的说明文案：给了就不能是空串。 */
function requireText(value: LocalizedText | undefined, path: string): void {
  if (value === undefined) return;
  if (value.zh.trim() === '' || value.en.trim() === '') throw new TypeError(`${path}: description 不能只写一种语言`);
}

/** 图标：SVG 必须过 sanitizer；坏值让注册失败而不是静默降级。 */
function assertIcon(icon: IconRef | undefined, path: string): void {
  const checked = sanitizeIcon(icon);
  if (!checked.ok) throw new TypeError(`${path}: ${checked.error.message}`);
}

/** 凭据字段：key 非空、不重复。 */
function assertCredentialFields(fields: readonly { readonly key: string; readonly label: LocalizedText }[], path: string): void {
  const seen = new Set<string>();
  for (const field of fields) {
    if (field.key.trim() === '') throw new TypeError(`${path}[].key 不能为空`);
    if (seen.has(field.key)) throw new TypeError(`${path}: 重复的凭据键 ${field.key}`);
    seen.add(field.key);
    requireLabel(field.label, `${path}[].label`);
  }
}

/** 集合内按 key 去重。 */
function assertUnique<T>(items: readonly T[], keyOf: (item: T) => string, path: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    const key = keyOf(item);
    if (seen.has(key)) throw new TypeError(`${path}: 重复项 ${key}`);
    seen.add(key);
  }
}

/**
 * 描述符只能含 JSON 值。
 *
 * 这是「描述符是纯数据」那条设计律的运行时门：类型上写了 `readonly` 也挡不住
 * 插件用 JS 传一个函数进来，而函数会在 wire 上被静默丢掉。
 */
function assertJsonSafe(value: unknown, path: string): void {
  if (value === null) return;
  const kind = typeof value;
  if (kind === 'string' || kind === 'number' || kind === 'boolean' || kind === 'undefined') return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => { assertJsonSafe(item, `${path}[${index}]`); });
    return;
  }
  if (kind === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      assertJsonSafe(child, `${path}.${key}`);
    }
    return;
  }
  throw new TypeError(`${path}: 描述符只能含 JSON 值（收到 ${kind}）`);
}

/** 深冻结；注册表里的对象不允许被调用方事后改写。 */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  return value;
}
