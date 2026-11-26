/**
 * 批量报价契约：provider 的 `QuoteFacet` 与 host 的通用 quote 面共用。
 *
 * 这是行情面，不属于 detail；`QuoteRow` 只保留行情字段，name/stale/spark 等
 * 自选展示字段由消费方补。
 *
 * @module dsh-invest/shared/invest/quote
 */

import type { MarketKey } from './identity.ts';

/** 一条最小行情行。 */
export interface QuoteRow {
  /** `<venue>:<ticker>`；与自选 membership 的身份同形。 */
  readonly instrumentId: string;
  readonly price: number;
  /** 昨收；源没给时缺省，不补 0。 */
  readonly prevClose?: number;
  /** 涨跌幅（百分数）；可由 price/prevClose 反推时核心会补。 */
  readonly pct?: number;
  /** 涨跌额。 */
  readonly chg?: number;
  /** 成交额。 */
  readonly amount?: number;
  /** 成交量。 */
  readonly volume?: number;
  /** 数据点时间（epoch ms）；不是取数时间。 */
  readonly timestamp: number;
}

/** 一批报价。 */
export interface QuoteBatch {
  readonly rows: readonly QuoteRow[];
  readonly asOf: number;
  /** 批量源没覆盖到的 id；调用方据此决定是否回退。 */
  readonly missing?: readonly string[];
}

/** 批量报价能力。 */
export interface QuoteCaps {
  /** 支持的市场；缺省 = manifest 声明的全部市场。 */
  readonly markets?: readonly MarketKey[];
  /** 单次最多多少只；缺省不限制。 */
  readonly batch?: number;
}
