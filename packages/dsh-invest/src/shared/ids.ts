/**
 * 身份原子 —— 契约层与插件层共用的唯一 id 词汇表。
 *
 * 为什么不是一堆裸 `string`：这个仓库里已经发生过「venue 与 executor 互传」
 * 「`BTC/USDT` 与 `BINANCE:BTCUSDT` 被当成同一标的」这类错误，而它们在类型上
 * 都是同一个 `string`。品牌化让这类错误变成编译错误，代价只在边界处一次 cast。
 *
 * 依赖方向：本文件**不 import 任何其它模块**（只依赖 TS 的 unique symbol）。
 * `shared/market/**` 与 `shared/plugin/**` 都从它取 id；反过来不成立。
 *
 * @module dsh-invest/shared/ids
 */

declare const BRAND: unique symbol;

/** 给一个字符串打上域标记。 */
export type Brand<K extends string> = { readonly [BRAND]: K };

/** 带域标记的字符串 id。 */
export type Id<K extends string> = string & Brand<K>;

/** 数据端点 / 场所。可带连字符：`binance-futures-usdm-perp`。 */
export type VenueId = Id<'venue'>;
/** 插件包身份（`dsh-invest-provider-binance`）。 */
export type ProviderId = Id<'provider'>;
/** Vela 的 provider 段；只认 `[A-Za-z0-9_.]`，不能带连字符。 */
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
 * 已知 id 的形状。注册时校验，避免「装上了但路由/图表永远解析不到」。
 *
 * 不在表里的 kind（`run` / `strategy` 等）只校验非空：它们的形状由各自的生成方
 * 决定，写进契约会让「换一种 id 生成策略」变成全局改动。
 */
export const ID_SHAPES: Readonly<Record<string, RegExp>> = {
  venue: /^[a-z0-9][a-z0-9-]{0,47}$/,
  provider: /^[a-z][a-z0-9_-]{0,47}$/,
  'provider-name': /^[A-Za-z0-9_.]{1,32}$/,
  exchange: /^[a-z][a-z0-9_-]{0,31}$/,
  executor: /^[a-z][a-z0-9_-]{0,31}$/,
  engine: /^[a-z][a-z0-9_-]{0,31}$/,
  capability: /^[a-z][a-z0-9-]{0,31}$/,
  account: /^[a-z][a-z0-9-]{1,47}$/,
  connection: /^[a-z][a-z0-9-]{1,47}$/,
  ticker: /^\S{1,64}$/,
};

/**
 * 构造一个品牌 id。
 *
 * 已知 kind 会按 {@link ID_SHAPES} 校验；未知 kind 只校验非空。校验失败抛
 * `TypeError` —— 这是**编程错误**，不是可恢复的失败，所以不进 `Result`。
 * @param kind - id 的域（同时是形状表的键）。
 * @param raw - 原始字符串。
 * @returns 带域标记的 id。
 */
export function idOf<K extends string>(kind: K, raw: string): Id<K> {
  const value = raw.trim();
  if (value === '') throw new TypeError(`${kind}: 空 id`);
  const shape = ID_SHAPES[kind];
  if (shape !== undefined && !shape.test(value)) {
    throw new TypeError(`${kind}: id 形状不合法（${shape.source}）：${value}`);
  }
  return value as Id<K>;
}

/**
 * 一个值是否满足某个 kind 的形状。用于从 wire 读回来的宽容校验。
 * @param kind - id 的域。
 * @param value - 待检查的值。
 * @returns 是合法 id 时为 true。
 */
export function isIdOf<K extends string>(kind: K, value: unknown): value is Id<K> {
  if (typeof value !== 'string') return false;
  const shape = ID_SHAPES[kind];
  return value.trim() !== '' && (shape === undefined || shape.test(value.trim()));
}
