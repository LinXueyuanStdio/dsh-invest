/**
 * `szse:etf-shares` 的身份、端点与载荷契约（纯常量与类型）。
 *
 * @module dsh-invest-provider-szse/shared/datasets
 */

/** 深交所 ETF 份额（万份）。 */
export const ETF_SHARES_DATASET = 'szse:etf-shares';

/** 报表端点。 */
export const SHARES_BASE = 'https://fund.szse.cn';

/** 报表端点要的 Referer。 */
export const SHARES_REFERER = 'https://fund.szse.cn/';

/** 基金列表报表 id。 */
export const SHARES_CATALOG_ID = '1000_lf';

/** ETF 页签。 */
export const SHARES_TABKEY = 'tab1';

/** 份额一天只更新一次；6 小时足够，也避免同日反复翻 40 页。 */
export const SHARES_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 份额的一行；`shares10k` 的单位是万份。 */
export interface SzseShareRow {
  /** 裸 6 位代码。 */
  readonly code: string;
  readonly name: string;
  /** 基金类别（上游 `jjlb`，ETF 页签下就是 `ETF`）。 */
  readonly fundCategory: string;
  /** 份额，万份。 */
  readonly shares10k: number;
}

/** 最新快照的全部深市 ETF 份额。 */
export interface SzseSharesPayload {
  readonly date: string;
  readonly total: number;
  readonly rows: readonly SzseShareRow[];
}
