/**
 * dataset 的身份与载荷形状。
 *
 * 与核心的 `DatasetProvider` 契约分开：这里只有 id、字段名与可序列化类型，
 * 没有 `read`。解析与请求在 `host/`。
 *
 * @module dsh-invest-provider-lixinger/shared/dataset
 */

/** 指数 → 跟踪它的场内 ETF。 */
export const TRACKING_FUND_DATASET = 'lixinger:tracking-fund';

/** 一只跟踪该指数的 ETF。 */
export interface TrackingFundRow {
  /** 6 位场内代码。 */
  readonly code: string;
  /** 基金全称（上游 `name`）。 */
  readonly name: string;
  /** 基金简称（上游 `shortName`）；缺省时界面用全称。 */
  readonly shortName?: string;
  /** 交易所，由代码前缀推断；上游不给这个字段。 */
  readonly market?: 'sh' | 'sz';
}

/** `lixinger:tracking-fund` 的载荷。 */
export interface TrackingFundPayload {
  /** 请求里的 6 位指数代码，原样回显（页面按它做缓存键）。 */
  readonly index: string;
  /** 只含 ETF；上游的普通指数基金在这里被过滤掉。 */
  readonly rows: readonly TrackingFundRow[];
}
