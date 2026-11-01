/**
 * 行情湖面：历史序列的采集驱动。
 *
 * 身份只出现一次（`InstrumentRecord.key`），不再同时存 `instrumentId` + `venue`
 * + `marketType` + `symbol` 四份。序列键由 `InstrumentKey` 派生。
 *
 * @module dsh-invest/shared/plugin/lake
 */

import type { VenueId } from '../ids.ts';
import type { AssetClass, InstrumentKey } from '../market/ids.ts';
import type { Result } from '../market/result.ts';
import type { Bar, RangeSpec } from '../market/series.ts';
import type { EpochMs, Resolution } from '../market/time.ts';
import type { ProviderLimits } from '../market/coverage.ts';
import type { Identified, Ordered, Owned, Presentable } from './atom.ts';
import type { DataKind, MarketType, Settlement } from './kinds.ts';

/** 一个相对时间窗。`-90d` 这种字符串不再进契约。 */
export type Window =
  | {
      readonly kind: 'relative';
      readonly amount: number;
      readonly unit: 'd' | 'w' | 'y';
    }
  | { readonly kind: 'from'; readonly from: EpochMs };

/** 一条订阅。 */
export interface ScopeEntry {
  readonly venue: VenueId;
  readonly instruments: readonly InstrumentKey[] | '*';
  readonly kinds: readonly DataKind[];
  readonly resolutions: readonly Resolution[];
  readonly since: Window;
  /** 首选排序；`amount` = 成交额，`volume` = 成交量，`none` = 不排序。 */
  readonly order?: 'amount' | 'volume' | 'none';
}

/** 湖驱动的限速。 */
export interface LakeLimits extends ProviderLimits {
  readonly weightPerMinute: number;
}

/** 湖驱动目录。 */
export interface LakeDescriptor
  extends Identified<'venue'>, Owned, Presentable, Ordered {
  readonly assetClass: AssetClass;
  readonly marketType: MarketType;
  readonly settlement?: Settlement;
  readonly kinds: readonly DataKind[];
  readonly limits: LakeLimits;
  readonly defaultScope?: ScopeEntry;
}

/** 一次历史读取。 */
export interface SeriesRequest {
  readonly instrument: InstrumentKey;
  readonly resolution: Resolution;
  readonly kind: DataKind;
  readonly range: RangeSpec;
  readonly limit: number;
}

/** 一页历史。 */
export interface SeriesPage {
  readonly bars: readonly Bar[];
  readonly nextFrom?: EpochMs;
}

/** 标的的挂牌状态。 */
export type InstrumentStatus = 'trading' | 'halted' | 'delisted' | 'unknown';

/** 合约规格。 */
export interface ContractSpec {
  readonly tickSize?: number;
  readonly stepSize?: number;
  readonly minQty?: number;
  readonly minNotional?: number;
  readonly pricePrecision?: number;
  readonly quantityPrecision?: number;
}

/** 一段挂牌区间 `[validFrom, validTo)`。 */
export interface ListingWindow {
  readonly validFrom: EpochMs;
  readonly validTo?: EpochMs;
}

/** 一条标的元数据。身份只有 `key` 一处。 */
export interface InstrumentRecord {
  readonly key: InstrumentKey;
  readonly status: InstrumentStatus;
  readonly contract?: ContractSpec;
  readonly listings: readonly ListingWindow[];
  readonly adjustments?: readonly Readonly<Record<string, unknown>>[];
}

/** 湖驱动行为。 */
export interface LakeBehavior {
  readonly listInstruments: () => Promise<Result<readonly InstrumentRecord[]>>;
  readonly fetch: (request: SeriesRequest) => Promise<Result<SeriesPage>>;
}

/** 一次注册的湖贡献。 */
export interface LakeContribution {
  readonly descriptor: LakeDescriptor;
  readonly behavior: LakeBehavior;
}
