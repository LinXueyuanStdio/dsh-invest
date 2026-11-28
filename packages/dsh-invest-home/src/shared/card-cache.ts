/**
 * 发现页卡片的数据快照缓存 —— 宿主 SQLite 与浏览器半共用的**纯形状**。
 *
 * 缓存只回答一件事:上一次页面看到的那一帧是什么。它不替代 dataset 订阅,也不
 * 参与上游调度;卡片渲染先吃缓存(带 `cached: true` / `stale: true`),WS 的第一帧
 * 到了就覆盖。所以「打开页面先是一排空卡」变成「先看到上次的值,再就地刷新」。
 *
 * 键必须是 `dataset + 规范化参数`:同一张卡在两次挂载之间、两个页面之间,参数对象
 * 的键序可能不同,但那是同一份订阅。规范化函数是**唯一**的键真源,宿主与浏览器
 * 各写一份就会得到两套缓存。
 *
 * @module dsh-invest-home/shared/card-cache
 */

/** 缓存载荷的版本;provider 改了行形状就 +1,旧行自然失效。 */
export const CARD_CACHE_VERSION = 1;

/** 单条载荷的硬上限(核心 dataset 单份载荷上限是 512 KiB,留信封余量)。 */
export const CARD_CACHE_MAX_ENTRY_BYTES = 640 * 1024;

/** 缓存最多保留多少条 key;超出按 `cachedAt` 淘汰最旧的。 */
export const CARD_CACHE_MAX_ENTRIES = 160;

/** 整表载荷的硬上限;一次 GET 不能把几十 MB 缓存塞给页面。 */
export const CARD_CACHE_MAX_TOTAL_BYTES = 8 * 1024 * 1024;

/** 一条缓存最多能用多久;更旧的读出来只会误导。 */
export const CARD_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 一次写回最多带多少条(客户端批处理的硬上限)。 */
export const CARD_CACHE_WRITE_LIMIT = 8;

/** 浏览器写回一条时用的形状。 */
export interface CardCacheWrite {
  /** `<plugin>:<local>`。 */
  readonly dataset: string;
  /** 原样参数;缺省按 `{}`。 */
  readonly params?: Readonly<Record<string, unknown>>;
  /** dataset 的载荷;必须能 `JSON.stringify`。 */
  readonly data: unknown;
  /** 这一帧的时间(epoch ms)。 */
  readonly asOf: number;
}

/** 从 SQLite 读出来的一条。 */
export interface CardCacheRecord {
  readonly dataset: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly data: unknown;
  readonly asOf: number;
  /** 这条缓存写进来的时刻;与 `asOf` 分开,「缓存多久了」看它。 */
  readonly cachedAt: number;
}

/** 一次整表读。坏库只读成 `unavailable` + 空表,不让页面因此起不来。 */
export interface CardCacheSnapshot {
  readonly status: 'ready' | 'unavailable';
  readonly entries: readonly CardCacheRecord[];
  /** 不可用的原因(诊断用,不进界面文案)。 */
  readonly detail?: string;
}

/** 普通 JSON 对象;数组/类实例/`null` 都不算。 */
export function isPlainParams(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * 缓存键里的一份规范化值。
 *
 * 对象键排序、丢弃 `undefined` 键、非法数字折成 `null` —— 与核心
 * `canonicalParams` 的意图一致,但这里不允许抛错:缓存是尽力而为的加速层,一份
 * 参数写错的卡最多拿不到缓存,不能因此画不出来。
 * @param value - 任意参数值。
 * @returns 稳定的字符串。
 */
function canonicalValue(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((one) => canonicalValue(one)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Readonly<Record<string, unknown>>;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalValue(record[key])}`).join(',')}}`;
  }
  // 函数/符号/BigInt 不是合法参数;折成 null 只会让两份非法输入撞在一起。
  return 'null';
}

/**
 * 参数的规范化文本;缺省/null/非对象都按 `{}` 处理。
 * @param params - 卡片声明的参数。
 * @returns 稳定文本。
 */
export function canonicalCacheParams(params: unknown): string {
  return canonicalValue(params === undefined || params === null ? {} : params);
}

/**
 * 缓存主键:`dataset + NUL + 规范化参数`。NUL 不会出现在合法 id 里。
 * @param dataset - dataset id。
 * @param params - 参数。
 * @returns 稳定键。
 */
export function cardCacheKeyOf(dataset: string, params: unknown): string {
  return `${dataset}\u0000${canonicalCacheParams(params)}`;
}

/** 一条载荷的 UTF-8 字节数;序列化失败(循环/大整数)时给 `undefined`。 */
export function cacheBytesOf(data: unknown): number | undefined {
  try {
    const text = JSON.stringify(data);
    if (text === undefined) return undefined;
    return new TextEncoder().encode(text).byteLength;
  } catch {
    return undefined;
  }
}

/** 一条记录是否仍然可读(形状、版本与年龄)。 */
export function isUsableRecord(
  record: CardCacheRecord,
  now: number,
  maxAgeMs: number = CARD_CACHE_MAX_AGE_MS,
): boolean {
  if (record.dataset === '') return false;
  if (!Number.isFinite(record.asOf) || !Number.isFinite(record.cachedAt)) return false;
  if (now - record.cachedAt > maxAgeMs) return false;
  if (record.data === null || record.data === undefined) return false;
  return true;
}
