/**
 * 数据源面 —— 一个端点、一份行为、一条可组合的 `Facet`。
 *
 * 这里刻意只有**四个名字**，各管一件事：
 *   · `SourceDescriptor` —— 它是什么（纯数据，过 wire）；
 *   · `SourceBehavior`   —— 它能做什么（函数，只在 host）；
 *   · `Source`           —— `Facet<SourceDescriptor, SourceBehavior>`，插件注册的单位；
 *   · `SourceConfig`     —— 用户在设置里对它的覆盖，或一条连接派生源。
 *
 * 没有 `SourceRegistration` / `PluginSourceInfo` / `SourceContribution`：
 * 它们描述的是同一件事的不同阶段，却各自长成一份接口。阶段差异交给
 * `CatalogEntry`（目录）与 `SourceConfig`（设置），不要再造第三个“源”。
 *
 * @module dsh-invest/shared/plugin/source
 */

import type { ConnectionId, ProviderName, Ticker, VenueId } from '../ids.ts';
import type { CoverageCell, DataField, Freshness, ProviderKind, ProviderLimits } from '../market/coverage.ts';
import type { AssetClass, InstrumentKey } from '../market/ids.ts';
import type { Result } from '../market/result.ts';
import type { Bar, RangeSpec } from '../market/series.ts';
import type { Resolution } from '../market/time.ts';
import type { Facet, Identified, Ordered, Owned, Presentable } from './atom.ts';
import type { MarketType, Settlement } from './kinds.ts';
import type { DataPorts, HttpRequest, ProxyConfig } from './ports.ts';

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

/** 一条数据源“是什么”。纯数据，没有函数。 */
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
 * 覆盖层的投影：一条源 = 一个端点 = 一格能力。
 *
 * 这是**函数**，不是第二个描述符。覆盖层（`planProvider` / `cellCovers`）拿
 * `CoverageCell`，不需要知道源的行为，也不需要 `ProviderDescriptor`。
 * @param source - 数据源描述符。
 * @returns 一格覆盖。
 */
export function coverageOf(source: SourceDescriptor): readonly CoverageCell[] {
  return [{
    venue: source.id,
    assetClass: source.endpoint.assetClass,
    resolutions: source.endpoint.resolutions,
    fields: source.fields,
  }];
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

/** 一条源“能做什么”。描述符过 wire，这些函数只在 host。 */
export interface SourceBehavior {
  readonly data: SourceDataPlane;
  /** 标的代码编解码；是行为，不是描述符的一部分。 */
  readonly ticker?: TickerCodec;
  readonly symbols?: SymbolPlane;
  readonly stream?: StreamPlane;
}

/** 插件注册的一条静态源。 */
export type Source = Facet<SourceDescriptor, SourceBehavior>;

/** 用户对一条静态源的覆盖（设置里只存改过的字段）。 */
export interface SourceOverride {
  readonly kind: 'override';
  readonly id: VenueId;
  readonly enabled?: boolean;
  readonly proxy?: ProxyConfig;
  readonly baseUrl?: string;
}

/**
 * 一条连接派生源 —— 它是**配置**，不是插件贡献。
 *
 * 生命周期跟连接走；`baseUrl` / 代理是用户配置；`label` 是用户起的连接名。
 * 它不注册进 `investSources`，而是在视图层按 `base` join 到静态源。
 */
export interface SourceBinding {
  readonly kind: 'binding';
  /** 派生源自己的 id（路由与 `InstrumentKey` 用它）。 */
  readonly id: VenueId;
  /** 它属于哪个静态源；湖、图表、默认标的、展示面从 base 取。 */
  readonly base: VenueId;
  readonly connectionId: ConnectionId;
  readonly marketType: MarketType;
  readonly baseUrl: string;
  /** Vela provider 段（连接级）。 */
  readonly provider: ProviderName;
  readonly enabled?: boolean;
  readonly proxy?: ProxyConfig;
}

/** 设置里的源配置：静态源覆盖，或连接派生源。 */
export type SourceConfig = SourceOverride | SourceBinding;
