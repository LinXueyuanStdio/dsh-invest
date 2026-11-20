/**
 * `sina:global` 的身份、参数与载荷契约（纯常量与类型）。
 *
 * 载荷形状是**卡片与 provider 之间的稳定契约**：不直接透传上游按逗号分隔的
 * 位置字段，上游改列序时只该坏这一层。
 *
 * 这个 dataset 刻意**不认识中文名**：`hq.sinajs.cn` 是 GBK，而宿主出站口按
 * UTF-8 解码，中文名必然乱码。标签由界面按 `id` 自己写，本包只回数值与行情时间。
 *
 * @module dsh-invest-provider-sina/shared/datasets
 */

/** dataset id（`<plugin>:<local>`）。 */
export const SINA_GLOBAL_DATASET = 'sina:global';

/** 行情端点前缀；`list=` 后面接逗号分隔的上游代码。 */
export const SINA_QUOTES_URL = 'https://hq.sinajs.cn/list=';

/** 上游要求带 Referer，否则会回空/风控。 */
export const SINA_REFERER = 'https://finance.sina.com.cn/';

/** 出站 UA（上游对没有 UA 的请求更容易风控）。 */
export const USER_AGENT = 'dsh-invest-provider-sina/0.1 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/** 全球快照的轮询下限；参考插件的全球行情卡是 10s。 */
export const GLOBAL_MIN_INTERVAL_MS = 10_000;

/** 读缓存 TTL；与轮询同一量级，不让两张卡各拉一次。 */
export const GLOBAL_CACHE_TTL_MS = 10_000;

/** 单份载荷上限；这份响应只有 1KB 量级，给 64KB 足够并留出上游加字段的余量。 */
export const GLOBAL_MAX_BYTES = 64 * 1024;

/** 七个资产的稳定 id。顺序就是界面上的顺序，也是载荷里的顺序。 */
export const GLOBAL_ASSET_IDS = [
  'sse',
  'hangSeng',
  'nasdaq',
  'kospi',
  'nikkei',
  'brent',
  'newYorkGold',
] as const;

/** 一个资产的 id。 */
export type GlobalAssetId = typeof GLOBAL_ASSET_IDS[number];

/** 一个资产在上游的代码。 */
export interface GlobalAsset {
  readonly id: GlobalAssetId;
  /** 上游 `list=` 里的写法。 */
  readonly symbol: string;
}

/**
 * 资产表。
 *
 * 整张卡只用一个源：腾讯 `qt.gtimg.cn` 实测能取恒生/纳指/道指/布伦特/纽约金，
 * 但取不到 KOSPI/日经；混两个源会让同一张卡里两个数字口径不一致。所以七个
 * 资产全部走新浪。
 */
export const GLOBAL_ASSETS: readonly GlobalAsset[] = [
  { id: 'sse', symbol: 'sh000001' },
  { id: 'hangSeng', symbol: 'int_hangseng' },
  { id: 'nasdaq', symbol: 'int_nasdaq' },
  { id: 'kospi', symbol: 'b_KOSPI' },
  { id: 'nikkei', symbol: 'b_NKY' },
  { id: 'brent', symbol: 'hf_OIL' },
  { id: 'newYorkGold', symbol: 'hf_GC' },
];

/** 一份行情。数值缺失时显式 `null`，不是省略键。 */
export interface GlobalQuote {
  readonly id: GlobalAssetId;
  readonly price: number;
  /** 昨收；上游没给且无法从涨跌推出来时 `null`。 */
  readonly previousClose: number | null;
  readonly open: number | null;
  readonly high: number | null;
  readonly low: number | null;
  readonly change: number;
  /** 百分数：`-0.91` 表示 −0.91%。 */
  readonly changePct: number;
  /** 上游的行情时间（原样拼接，可能为空）。 */
  readonly marketTime?: string;
}

/** 一次全球快照。 */
export interface GlobalPayload {
  readonly quotes: readonly GlobalQuote[];
  /** 这次没解析出有效行情的资产；不是故障，界面照样画其余行。 */
  readonly unavailable: readonly GlobalAssetId[];
}

/** 指数成分（GBK HTML 回退源）。 */
export const SINA_INDEX_CONSTITUENTS_DATASET = 'sina:index-constituents';

/** 成分页的基础 URL；`indexid=` 后面接 6 位指数代码。 */
export const SINA_COMPONENT_URL =
  'https://vip.stock.finance.sina.com.cn/corp/view/vII_NewestComponent.php';

/** 一份成分行。 */
export interface SinaConstituentRow {
  readonly code: string;
  readonly name: string;
  /** 1 = 沪，0 = 深；JSON 接口给 symbol 前缀。 */
  readonly market?: number;
  /** 纳入日期 `YYYY-MM-DD`；页面没给时不出现。 */
  readonly includedAt?: string;
}

/** `sina:index-constituents` 的载荷。 */
export interface SinaIndexConstituentsPayload {
  readonly index: string;
  readonly rows: readonly SinaConstituentRow[];
}

/** ETF 期权链（新浪近月）。 */
export const SINA_OPTION_CHAIN_DATASET = 'sina:option-chain';

/** 一个期权合约的 T 型报价。 */
export interface OptionContract {
  readonly code: string;
  readonly name: string;
  readonly type: 'call' | 'put';
  readonly strike: number;
  readonly last?: number;
  readonly changePct?: number;
  readonly openInterest?: number;
  readonly volume?: number;
}

/** `sina:option-chain` 的载荷。 */
export interface OptionChainPayload {
  readonly underlying: string;
  readonly month: string;
  readonly rows: readonly OptionContract[];
}
