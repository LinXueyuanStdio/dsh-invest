/**
 * 读取结果与失败说明(契约层)。
 *
 * ## 这一层存在的唯一理由
 *
 * 「每一次读取都必须落到**数据**或**可重试的失败说明**,永远不落进永恒的转圈」——
 * 这条约定在 [`AGENTS.md`](../../../../AGENTS.md) 里已经管着界面,这里把它推给数据面:
 * **失败是一种返回值,不是一种异常**。
 *
 * 用异常表达失败的代价在这个领域特别大:一个 provider 的 4xx 会被上层的通用
 * `catch` 吃成"这个面板坏了",而它真正想说的是"这个市场我没有,换一个源就有了"。
 * 所以失败带着**机器可读的 code** 一起回来,界面据此决定说哪一句话。
 *
 * @module dsh-invest/shared/market/result
 */

import { asOfKey, type AsOf } from './time.ts';
import type { ProviderId } from '../ids.ts';

/**
 * 失败的原因分类。
 *
 * 刻意**区分"没有数据源"与"有源但拉失败"**:前者重试一万次也一样,
 * 后者才是 `retry()` 按钮该出现的地方。把两者合成一个 `error` 是这个领域里
 * 最常见的体验退化 —— 用户对着一个永远转不完的圈点重试。
 */
export type DataErrorCode =
  /** 请求本身不合法(参数缺失/越界)。重试无用。 */
  | 'bad-request'
  /** 一个 provider 都没装。重试无用,但装一个就有了。 */
  | 'no-provider'
  /** 有 provider,但没有一个覆盖这个 `(市场, 品种, 频率, 字段)` 组合。 */
  | 'not-covered'
  /** 被上游限速。**可重试**,通常要等一会儿。 */
  | 'rate-limited'
  /** 上游出错(网络/5xx/解析失败)。**可重试**。 */
  | 'upstream-error'
  /**
   * 数据源本身坏了(用户手写的 CSV 少一列、日期写不成日期)。
   *
   * 与 `upstream-error` **刻意分开**:它重试一万次也一样,要等人去改文件。
   * 合成一个码的后果是界面给一个永远点不好的"重试"按钮 ——
   * 那正是这份分类存在的理由。
   */
  | 'malformed-source'
  /** 本地存储没打开成功。**可重试**(通常是配置问题)。 */
  | 'storage-unavailable'
  /** 契约已经定义、实现还没做。重试无用。 */
  | 'not-implemented';

/**
 * 一次失败的说明。
 *
 * `retryable` 由 {@link isRetryable} 从 `code` 推导,**不允许调用方自己填** ——
 * 让每个调用点自己判断"这个错要不要重试",结果是同一个 code 在两处有不同答案。
 */
export interface DataError {
  /** 机器可读的原因。界面按它选文案,不是按 message 做字符串匹配。 */
  readonly code: DataErrorCode;
  /** 给人看的一句话。可以是中文/英文混合,界面**不解析**它。 */
  readonly message: string;
  /** 是否值得重试。由 code 推导。 */
  readonly retryable: boolean;
  /** 哪个 provider 报的(有上游时填)。用于"换一个源试试"的界面提示。 */
  readonly providerId?: string;
  /** 建议的重试等待毫秒数(限速响应会带)。 */
  readonly retryAfterMs?: number;
}

/**
 * 读取结果。
 * @typeParam T - 成功时的值类型。
 */
export type DataResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: DataError };

/**
 * 天然可重试的原因。
 *
 * **不在这里的都不要自动重试** —— 尤其 `not-covered` 与 `no-provider`:
 * 自动重试它们只会在日志里刷出一万条一模一样的话,把真正的故障埋掉。
 */
const RETRYABLE_CODES: readonly DataErrorCode[] = [
  'rate-limited',
  'upstream-error',
  'storage-unavailable',
];

/**
 * 判断一个失败原因是否值得重试。
 * @param code - 失败原因。
 * @returns 可重试时为 true。
 */
export function isRetryable(code: DataErrorCode): boolean {
  return RETRYABLE_CODES.includes(code);
}

/**
 * 构造一次成功结果。
 * @typeParam T - 值类型。
 * @param value - 读到的值。
 * @returns 成功结果。
 */
export function dataOk<T>(value: T): DataResult<T> {
  return { ok: true, value };
}

/**
 * 构造一次失败说明。
 * @param code - 失败原因。
 * @param message - 给人看的一句话。
 * @param detail - 可选的 provider 与重试建议。
 * @returns 失败说明(已经把 `retryable` 推导好)。
 */
export function dataError(
  code: DataErrorCode,
  message: string,
  detail: { readonly providerId?: string; readonly retryAfterMs?: number } = {},
): DataError {
  return {
    code,
    message,
    retryable: isRetryable(code),
    providerId: detail.providerId,
    retryAfterMs: detail.retryAfterMs,
  };
}

/**
 * 构造一次失败结果。
 * @param code - 失败原因。
 * @param message - 给人看的一句话。
 * @param detail - 可选的 provider 与重试建议。
 * @returns 失败结果。
 */
export function dataFail(
  code: DataErrorCode,
  message: string,
  detail: { readonly providerId?: string; readonly retryAfterMs?: number } = {},
): DataResult<never> {
  return { ok: false, error: dataError(code, message, detail) };
}

/**
 * 读取请求的缓存键组成部分。
 *
 * 名字里带 `asOf` 是刻意的:它**必须**参与缓存键(见 `time.ts` 的 `asOfKey`)。
 */
export interface RequestKeyParts {
  /** 标的。 */
  readonly instrumentId: string;
  /** 频率。 */
  readonly resolution: string;
  /** 时间基准。 */
  readonly asOf: AsOf;
  /** 需要的字段。顺序不影响身份。 */
  readonly fields: readonly string[];
}

/**
 * 生成一次读取的缓存键。
 *
 * `fields` 会先排序:同一组字段的不同书写顺序必须命中同一个缓存条目,
 * 否则"先看收盘再看成交"与反过来会各拉一次上游。
 * @param parts - 键的组成部分。
 * @returns 稳定字符串。
 */
export function requestKey(parts: RequestKeyParts): string {
  return [
    parts.instrumentId,
    parts.resolution,
    asOfKey(parts.asOf),
    [...parts.fields].sort().join(','),
  ].join('|');
}

/*
 * ── 插件面的统一失败模型 ──────────────────────────────────────────────
 *
 * `DataError` 是数据面已有的形状（`code` 是封闭的 `DataErrorCode`）。插件契约
 * 需要更宽的失败面：凭据缺失、下单被拒、结果未知、湖驱动坏了。它们共享同一套
 * `Result`，但**分类**必须比数据面多。所以这里加的是 `Failure` / `Result`，
 * 不改既有 `DataError` —— 迁移期两者并存，数据面逐步把 `code` 换成 `kind`。
 */

/** 失败分类。`kind` 决定「要不要重试」，`code` 只是机器码。 */
export type FailureKind =
  | 'bad-request'
  | 'no-provider'
  | 'not-covered'
  | 'rate-limited'
  | 'upstream'
  | 'malformed'
  | 'unavailable'
  | 'not-implemented'
  | 'rejected'
  | 'unknown';

/** 一次失败的完整说明。 */
export interface Failure {
  readonly kind: FailureKind;
  /**
   * 机器码。插件自己的码必须带命名空间（`binance/order-too-small`）；
   * 核心只按 `kind` 决定重试与文案分组，不解析这个字符串。
   */
  readonly code: string;
  /** 给人看的一句话。界面不解析它。 */
  readonly message: string;
  /** 由 {@link retryableOf} 推导，不允许调用方自己填。 */
  readonly retryable: boolean;
  readonly providerId?: import('../ids.ts').ProviderId;
  readonly retryAfterMs?: number;
  readonly detail?: unknown;
}

/** 插件面的结果：成功带值，失败带说明。 */
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Failure };

/**
 * 构造一次失败；`retryable` 从 `kind` 推导。
 * @param kind - 失败分类。
 * @param code - 机器码（插件码必须命名空间化）。
 * @param message - 人读说明。
 * @param detail - 可选的 provider / 重试建议 / 细节。
 * @returns 失败说明。
 */
export function failure(
  kind: FailureKind,
  code: string,
  message: string,
  detail: {
    readonly providerId?: Failure['providerId'];
    readonly retryAfterMs?: number;
    readonly detail?: unknown;
  } = {},
): Failure {
  return {
    kind,
    code,
    message,
    retryable: retryableOf(kind),
    ...(detail.providerId === undefined ? {} : { providerId: detail.providerId }),
    ...(detail.retryAfterMs === undefined ? {} : { retryAfterMs: detail.retryAfterMs }),
    ...(detail.detail === undefined ? {} : { detail: detail.detail }),
  };
}

/**
 * 哪些分类值得自动重试。
 *
 * `not-covered` 与 `no-provider` **刻意不在**：重试一万次也还是同一个答案，
 * 只会把真正的故障埋进日志。
 * @param kind - 失败分类。
 * @returns 可重试时为 true。
 */
export function retryableOf(kind: FailureKind): boolean {
  return kind === 'rate-limited' || kind === 'upstream' || kind === 'unavailable';
}
