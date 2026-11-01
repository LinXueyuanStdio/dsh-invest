/**
 * 数据源面：一个端点、一份取数行为、一组可选能力。
 *
 * 与旧 `Venue` 的区别是**描述符与行为分离**：
 *   · `SourceDescriptor` 是纯数据，直接就是 `/sources` 的 wire 形状；
 *   · `SourceDataPlane` / `SymbolPlane` / `StreamPlane` 才是函数；
 *   · 注册表存 `SourceContribution`，wire 只发 descriptor。
 *
 * 一个 descriptor = 一个端点 = 一格覆盖。多市场就注册多条，不在一个描述符里
 * 塞多个 `CoverageCell` —— 这样 `providerOf()` 是单射，覆盖层与取数层对得上。
 *
 * @module dsh-invest/shared/plugin/source
 */

import type { ProviderName, Ticker, VenueId } from '../ids.ts';
import type { ProviderDescriptor, DataField, ProviderKind, ProviderLimits, Freshness } from '../market/coverage.ts';
import { instrumentIdOf, type AssetClass, type InstrumentKey } from '../market/ids.ts';
import type { Result } from '../market/result.ts';
import type { Bar, RangeSpec } from '../market/series.ts';
import type { Resolution } from '../market/time.ts';
import type { Identified, Ordered, Owned, Presentable } from './atom.ts';
import type { MarketType, Settlement } from './kinds.ts';
import type { DataPorts, HttpRequest } from './ports.ts';

/** 一个标的的代码编解码；不同交易所的写法不同。 */
export interface TickerCodec {
  readonly parse: (text: string) => Ticker | undefined;
  readonly format: (ticker: Ticker) => string;
}

/** 一个数据端点的静态属性。 */
export interface SourceEndpoint {
  /** Vela 的 provider 段；只认 `[A-Za-z0-9_.]`，不能带连字符。 */
  readonly provider: ProviderName;
  readonly assetClass: AssetClass;
  readonly marketType: MarketType;
  readonly resolutions: readonly Resolution[];
  readonly maxLimit: number;
  readonly settlement?: Settlement;
  readonly defaultInstrument?: InstrumentKey;
}

/** 一条数据源。纯数据，没有函数。 */
export interface SourceDescriptor
  extends Identified<'venue'>, Owned, Presentable, Ordered {
  readonly providerKind: ProviderKind;
  readonly endpoint: SourceEndpoint;
  readonly fields: readonly DataField[];
  readonly freshness: Freshness;
  readonly credentials: 'none' | 'user-provided';
  readonly limits?: ProviderLimits;
  readonly instruments?: readonly InstrumentKey[];
  readonly dynamicScreen?: boolean;
  /** 旧 venue id / 旧 provider 段；只用于读迁移期数据。 */
  readonly aliases?: readonly string[];
}

/**
 * 覆盖层的对偶：从一个描述符派生 `ProviderDescriptor`。
 *
 * 这是**投影**，不是第二份注册。`planProvider()` / `cellCovers()` 因此第一次
 * 真正接在与取数相同的源目录上。
 * @param source - 数据源描述符。
 * @returns 覆盖层认识的 provider 描述。
 */
export function providerOf(source: SourceDescriptor): ProviderDescriptor {
  return {
    id: source.providerId,
    kind: source.providerKind,
    label: source.label,
    capabilities: [{
      venue: source.id,
      assetClass: source.endpoint.assetClass,
      resolutions: source.endpoint.resolutions,
      fields: source.fields,
    }],
    freshness: source.freshness,
    credentials: source.credentials,
    ...(source.limits === undefined ? {} : { limits: source.limits }),
    ...(source.instruments === undefined ? {} : { instruments: source.instruments.map(instrumentIdOf) }),
  };
}

/** 一次取数请求。 */
export interface DataQuery {
  readonly instrument: InstrumentKey;
  readonly resolution: Resolution;
  readonly range: RangeSpec;
  readonly limit: number;
}

/** 一个可枚举的标的。 */
export interface SymbolInfo {
  readonly ticker: Ticker;
  readonly name?: string;
  readonly assetClass?: AssetClass;
  readonly marketType?: MarketType;
  readonly tickSize?: number;
}

/** 一帧推送解出的 bar。 */
export interface BarEvent {
  readonly bar: Bar;
  readonly closed: boolean;
}

/** 取数行为：REST 与 SDK 二选一，不再是一堆可选字段。 */
export type SourceDataPlane =
  | {
      readonly kind: 'rest';
      readonly request: (query: DataQuery) => Result<HttpRequest>;
      readonly parse: (payload: unknown) => Result<readonly Bar[]>;
    }
  | {
      readonly kind: 'sdk';
      readonly fetch: (query: DataQuery, ports: DataPorts) => Promise<Result<readonly Bar[]>>;
    };

/** 标的枚举行为。 */
export type SymbolPlane =
  | {
      readonly kind: 'rest';
      readonly request: () => Result<HttpRequest>;
      readonly parse: (payload: unknown) => Result<readonly SymbolInfo[]>;
    }
  | {
      readonly kind: 'sdk';
      readonly list: (ports: DataPorts) => Promise<Result<readonly SymbolInfo[]>>;
    };

/** 推送行为。 */
export interface StreamPlane {
  readonly kind: 'websocket';
  /** 这个周期/标的不支持推送时返回 `ok(undefined)`，调用方回退轮询。 */
  readonly url: (query: DataQuery) => Result<string | undefined>;
  readonly decode: (payload: unknown) => Result<readonly BarEvent[]>;
  readonly subscribe?: (query: DataQuery) => Result<unknown>;
}

/** 一次注册的数据源贡献。 */
export interface SourceContribution {
  readonly descriptor: SourceDescriptor;
  readonly data: SourceDataPlane;
  /** 标的代码编解码；是行为，不是描述符的一部分。 */
  readonly ticker?: TickerCodec;
  readonly symbols?: SymbolPlane;
  readonly stream?: StreamPlane;
}

/** 一个端点 id 的便捷别名。 */
export type SourceVenueId = VenueId;
