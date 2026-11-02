/**
 * 身份原子 —— 契约层与插件层共用的唯一 id 词汇表。
 *
 * ## id 是任意非空字符串
 *
 * 这里刻意**不做形状校验**：交易所的 id 可能带冒号（`ccxt:okx:spot`）、下划线
 * （`binance_spot_<connection>`）或别的字符，而「某个字符在文件系统里不安全」是
 * **存储层**的问题，不是身份层的问题。把形状写进 id，最后会变成「为了不改 id
 * 而改核心」。
 *
 * 需要文件名时用 {@link slug}：把任意 id 折成文件系统安全的字符串，有损时追加
 * 短哈希避免碰撞。
 *
 * 依赖方向：本文件**不 import 任何其它模块**。
 *
 * @module dsh-invest/shared/ids
 */

declare const BRAND: unique symbol;

/** 给一个字符串打上域标记。 */
export type Brand<K extends string> = { readonly [BRAND]: K };

/** 带域标记的字符串 id。 */
export type Id<K extends string> = string & Brand<K>;

/** 数据端点 / 场所。`binance` / `binance_spot_<conn>` / `binance-futures-usdm-perp`。 */
export type VenueId = Id<'venue'>;
/** 插件包身份（`dsh-invest-provider-binance`）。 */
export type ProviderId = Id<'provider'>;
/** Vela 的 provider 段；这是**外部格式**，只认 `[A-Za-z0-9_.]`，不能带连字符。 */
export type ProviderName = Id<'provider-name'>;
export type ExchangeId = Id<'exchange'>;
export type ExecutorId = Id<'executor'>;
export type EngineId = Id<'engine'>;
export type CapabilityId = Id<'capability'>;
export type ConnectionId = Id<'connection'>;
export type AccountId = Id<'account'>;
export type CredentialKey = Id<'credential'>;
export type Ticker = Id<'ticker'>;
export type RunId = Id<'run'>;
export type StrategyId = Id<'strategy'>;
export type OrderId = Id<'order'>;
export type ClientOrderId = Id<'client-order'>;
export type FillId = Id<'fill'>;
export type TriggerId = Id<'trigger'>;
export type SignalId = Id<'signal'>;
export type ApprovalId = Id<'approval'>;
export type PortfolioId = Id<'portfolio'>;

/**
 * 构造一个品牌 id。
 *
 * 只校验**非空**。形状由使用方负责：路由会 `encodeURIComponent`，文件系统用
 * {@link slug}，Vela 的 provider 段用 {@link isProviderName}。
 * @param kind - id 的域（只用于错误信息）。
 * @param raw - 原始字符串。
 * @returns 带域标记的 id。
 */
export function idOf<K extends string>(kind: K, raw: string): Id<K> {
  const value = raw.trim();
  if (value === '') throw new TypeError(`${kind}: 空 id`);
  return value as Id<K>;
}

/**
 * 一个值是否是非空 id。从 wire 读回来时用。
 * @param _kind - id 的域（只用于类型收窄）。
 * @param value - 待检查的值。
 * @returns 非空字符串时为 true。
 */
export function isIdOf<K extends string>(_kind: K, value: unknown): value is Id<K> {
  return typeof value === 'string' && value.trim() !== '';
}

/** Vela 的 provider 段格式。 */
const PROVIDER_NAME = /^[A-Za-z0-9_.]{1,32}$/;

/**
 * 一个字符串能不能直接当 Vela provider 段。
 *
 * 这是**外部格式的约束**，不是 id 的约束：id 可以任意，但 Vela 的 key 只能
 * `[A-Za-z0-9_.]`。需要时由插件显式声明一个 provider 段，而不是改 id。
 * @param value - 待检查的值。
 * @returns 可作 provider 段时为 true。
 */
export function isProviderName(value: string): boolean {
  return PROVIDER_NAME.test(value);
}

/**
 * 把任意 id 折成**文件系统安全**的字符串。
 *
 * 规则：小写、NFKD、非 `[a-z0-9._-]` 折成 `-`、合并分隔符、去掉首尾分隔符。
 * 如果这个过程是**有损的**（字符被替换 / 大小写被改 / 被截断），追加 8 位哈希，
 * 保证 `a:b` 与 `a-b` 不会落到同一个目录。
 * @param raw - 原始 id。
 * @param maxLength - 最大长度；默认 48。
 * @returns 只含 `[a-z0-9._-]` 的字符串。
 */
export function slug(raw: string, maxLength = 48): string {
  const text = raw.trim();
  if (text === '') throw new TypeError('slug: 空字符串');
  const base = text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/\.+/g, '.')
    .replace(/^[-._]+|[-._]+$/g, '');
  const lossy = base !== text || base.length > maxLength;
  if (!lossy) return base;
  const suffix = `-${hash8(text)}`;
  const head = (base === '' ? 'id' : base).slice(0, Math.max(1, maxLength - suffix.length));
  return `${head.replace(/[-._]+$/g, '')}${suffix}`;
}

/** FNV-1a 32 位，输出 8 位十六进制。 */
function hash8(value: string): string {
  let hash = 0x811c9dc5;
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
