/**
 * venue 驱动契约：交易所协议的唯一落点。
 *
 * 核心、同步器、控制面都不出现任何交易所字段名（`klines` / `exchangeInfo` / …）。
 * 新增一个交易所 = 新增一个实现 + 一次注册。
 *
 * @module dsh-invest/host/lake/venues/types
 */

import type { InstrumentFile } from '../instrument.ts';
import type { Bar, DataKind, Timeframe } from '../types.ts';

/** 一次取数请求（归一化）。 */
export interface BarRequest {
  readonly venue: string;
  readonly marketType: string;
  readonly symbol: string;
  readonly kind: DataKind;
  readonly tf: Timeframe;
  readonly from: number;
  readonly to: number;
  readonly limit: number;
}

/** 一页 bar。 */
export interface BarPage {
  readonly records: readonly Bar[];
  readonly nextFrom?: number;
}

/** 错误分类。 */
export type VenueErrorKind = {
  readonly kind: 'rate-limit' | 'transient' | 'fatal';
  readonly retryAfterMs?: number;
};

/** 一个交易所（一个 marketType 集合）的驱动。 */
export interface BarSource {
  readonly id: string;
  readonly marketTypes: readonly string[];
  readonly kinds: readonly DataKind[];
  readonly limits: {
    readonly weightPerMinute: number;
    cost(request: BarRequest): number;
  };
  listInstruments(): Promise<readonly InstrumentFile[]>;
  fetchBars(request: BarRequest): Promise<BarPage>;
  classifyError(error: unknown): VenueErrorKind;
}
