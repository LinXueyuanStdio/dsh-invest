/**
 * 声明式 dataset 工厂：一个 `MassiveDatasetSpec` → 一个 `DatasetProvider`。
 *
 * 各端点的公共部分 —— Key 解析、按资产类别的令牌闸、认证头、错误归一、参数
 * 校验 —— 都在这里；端点各自只写「路径、参数映射、要不要裁」。
 */

import type { DatasetProvider, DatasetReadContext, LocalizedText } from 'dsh-invest';
import type { MassiveAuthOptions } from '../auth.ts';
import type { MassiveBucket, TokenGate } from '../gate.ts';
import { callMassive, endpoint, MassiveError } from '../http.ts';

/** 数据集共用的宿主面。 */
export interface MassiveDatasetOptions {
  readonly auth: MassiveAuthOptions;
  readonly gate?: TokenGate;
  readonly base?: string;
}

/** 一个端点的声明。 */
export interface MassiveDatasetSpec {
  /** 完整 id（`massive:treasury-yields`）。 */
  readonly id: string;
  readonly title: LocalizedText;
  readonly description?: LocalizedText;
  /** 该端点计入的限流 bucket。 */
  readonly bucket: MassiveBucket;
  /** 路径；带占位符的端点给函数。 */
  readonly path: string | ((params: Readonly<Record<string, unknown>>) => string);
  /** 参数的展示 schema（形状自由，只进目录）。 */
  readonly params?: Record<string, unknown>;
  /** 参数 → query（值为 undefined 的键不下发）。 */
  readonly query?: (params: Readonly<Record<string, unknown>>) => Readonly<Record<string, string | number | boolean | undefined>>;
  /** 上游响应 → 载荷；缺省原样返回。 */
  readonly take?: (body: unknown, params: Readonly<Record<string, unknown>>) => unknown;
  readonly minIntervalMs?: number;
  readonly cacheTtlMs?: number;
  readonly readTimeoutMs?: number;
  readonly maxBytes?: number;
}

export type DatasetErrorCode = 'bad-args' | 'rate-limited' | 'not-covered' | 'unconfigured' | 'upstream-error';

export class DatasetError extends Error {
  readonly code: DatasetErrorCode;

  constructor(code: DatasetErrorCode, message: string) {
    super(message);
    this.name = 'DatasetError';
    this.code = code;
  }
}

/** 把上游异常折成数据集错误码。 */
export function classifyDatasetError(
  error: unknown,
): 'rate-limited' | 'not-covered' | 'unconfigured' | 'upstream-error' | undefined {
  if (error instanceof DatasetError) {
    if (error.code === 'bad-args') return undefined;
    return error.code;
  }
  if (error instanceof MassiveError) {
    if (error.code === 'rate-limited') return 'rate-limited';
    if (error.code === 'missing-key' || error.code === 'unauthorized') return 'unconfigured';
    if (error.code === 'forbidden') return 'not-covered';
    return 'upstream-error';
  }
  return undefined;
}

/** 文本参数。 */
export function textParam(
  params: Readonly<Record<string, unknown>>,
  key: string,
  options: { readonly required?: boolean; readonly maxLength?: number } = {},
): string | undefined {
  const raw = params[key];
  if (raw === undefined || raw === null) {
    if (options.required === true) throw new DatasetError('bad-args', `${key} 必填`);
    return undefined;
  }
  if (typeof raw !== 'string') throw new DatasetError('bad-args', `${key} 必须是字符串`);
  const value = raw.trim();
  if (value === '') {
    if (options.required === true) throw new DatasetError('bad-args', `${key} 必填`);
    return undefined;
  }
  if (value.length > (options.maxLength ?? 200)) throw new DatasetError('bad-args', `${key} 太长`);
  return value;
}

/** 整数参数，带上下界。 */
export function integerParam(
  params: Readonly<Record<string, unknown>>,
  key: string,
  options: { readonly min?: number; readonly max?: number; readonly fallback?: number } = {},
): number | undefined {
  const raw = params[key];
  if (raw === undefined || raw === null) return options.fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) throw new DatasetError('bad-args', `${key} 必须是整数`);
  const min = options.min ?? 1;
  const max = options.max ?? 100_000;
  if (raw < min || raw > max) throw new DatasetError('bad-args', `${key} 必须在 ${min}–${max} 之间`);
  return raw;
}

/** `YYYY-MM-DD` 日期参数。 */
export function dateParam(
  params: Readonly<Record<string, unknown>>,
  key: string,
  options: { readonly required?: boolean } = {},
): string | undefined {
  const value = textParam(params, key, { required: options.required === true, maxLength: 10 });
  if (value === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))
    || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new DatasetError('bad-args', `${key} 必须是 YYYY-MM-DD`);
  }
  return value;
}

/** 布尔参数。 */
export function booleanParam(
  params: Readonly<Record<string, unknown>>,
  key: string,
): boolean | undefined {
  const raw = params[key];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'boolean') throw new DatasetError('bad-args', `${key} 必须是布尔值`);
  return raw;
}

/** 枚举参数。 */
export function choiceParam<T extends string>(
  params: Readonly<Record<string, unknown>>,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = textParam(params, key);
  if (value === undefined) return undefined;
  const lower = value.toLowerCase() as T;
  if (!allowed.includes(lower)) throw new DatasetError('bad-args', `${key} 只能是 ${allowed.join(' / ')}`);
  return lower;
}

/** 给 id 加 `massive:` 前缀的简写。 */
export function massiveId(local: string): string {
  return `massive:${local}`;
}

/** 路径里的 ticker 段：编码并校验非空。 */
export function tickerPath(params: Readonly<Record<string, unknown>>, key = 'ticker'): string {
  const value = textParam(params, key, { required: true, maxLength: 64 });
  return encodeURIComponent(value!.toUpperCase());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 保留上游完整 JSON 和分页信息。直接返回字段、数组和 results 信封的接口各有空值语义。
function validEnvelope(id: string, body: unknown): boolean {
  if (id === 'massive:market-holidays') return Array.isArray(body) && body.every(isRecord);
  if (!isRecord(body) || body.error || body.status === 'ERROR' || body.status === 'NOT_AUTHORIZED') return false;
  switch (id) {
    case 'massive:market-status': return typeof body.market === 'string' || isRecord(body.exchanges);
    case 'massive:stock-day-bar': return typeof body.symbol === 'string' && Number.isFinite(body.close);
    case 'massive:fx-conversion': return Number.isFinite(body.converted);
    case 'massive:fx-last-quote':
    case 'massive:crypto-last-trade': return isRecord(body.last);
  }
  if (id.endsWith('-movers')) return Array.isArray(body.tickers) && body.tickers.every(isRecord);
  if (body.results === undefined) {
    return (body.status === 'OK' || body.status === 'DELAYED') && (body.count === 0 || body.resultsCount === 0);
  }
  return Array.isArray(body.results) ? body.results.every(isRecord) : isRecord(body.results);
}

/**
 * 生成一批 dataset。
 * @param specs - 端点声明。
 * @param options - 认证、令牌闸与 origin。
 * @returns dataset provider 列表。
 */
export function createMassiveDatasets(
  specs: readonly MassiveDatasetSpec[],
  options: MassiveDatasetOptions,
): readonly DatasetProvider[] {
  return specs.map((spec): DatasetProvider => ({
    id: spec.id,
    title: spec.title,
    ...(spec.description === undefined ? {} : { description: spec.description }),
    ...(spec.params === undefined ? {} : { params: spec.params }),
    ...(spec.minIntervalMs === undefined ? {} : { minIntervalMs: spec.minIntervalMs }),
    ...(spec.cacheTtlMs === undefined ? {} : { cacheTtlMs: spec.cacheTtlMs }),
    ...(spec.readTimeoutMs === undefined ? {} : { readTimeoutMs: spec.readTimeoutMs }),
    ...(spec.maxBytes === undefined ? {} : { maxBytes: spec.maxBytes }),
    classifyError: classifyDatasetError,
    async read(ctx: DatasetReadContext) {
      const path = typeof spec.path === 'function' ? spec.path(ctx.params) : spec.path;
      const query = spec.query?.(ctx.params) ?? {};
      const body = await callMassive({
        fetch: ctx.port.fetchJson,
        signal: ctx.signal,
        url: endpoint(path, query, options.base),
        auth: { ...options.auth, workspaceRoot: ctx.workspace ?? options.auth.workspaceRoot },
        bucket: spec.bucket,
        ...(options.gate === undefined ? {} : { gate: options.gate }),
      });
      if (!validEnvelope(spec.id, body)) {
        throw new DatasetError('upstream-error', 'Massive 响应不符合该接口的数据格式。');
      }
      return spec.take === undefined ? body : spec.take(body, ctx.params);
    },
  }));
}
