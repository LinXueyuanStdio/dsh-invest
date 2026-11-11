/**
 * venue manifest：一个身份 + 可选切面。
 *
 * M1 只声明并实现两个切面 —— `catalog` 与 `history`；`stream` / `snapshot` /
 * `lake` / `execution` / `detail` **刻意不在这里**，因为核心还没有能投影它们的
 * 生命周期（推送归 Hub、回填归湖、执行按工作区实例化）。提前声明会诱使 provider
 * 依赖一个本版本还不支持的字段。
 *
 * 身份（`markets`）与能力（每个切面的 `caps`）都在这里，但两者是分开的:
 * `caps.markets` 省略时表示「全部声明市场」，由 `projection.ts` 补齐。
 *
 * @module dsh-invest/shared/invest/manifest
 */

import type { Bar } from '../market/series.ts';
import type { LocalizedText } from '../locale.ts';
import type { PluginIcon, PluginLink } from '../sources.ts';
import type { VenueClock } from '../venue-clock.ts';
import type {
  Adjust,
  ContractSpec,
  MarketFamily,
  MarketKey,
  SeriesKey,
  VenueId,
} from './identity.ts';
import type { Timeframe } from './timeframe.ts';
import type { ConnectionDriver, ConnectionInit, StreamChannel, StreamSpec } from './stream.ts';

/** 一条可枚举的标的（宿主自己的形状，客户端再映射成 Vela 的 SymbolDescriptor）。 */
export interface SymbolRow {
  /** 路由的 `ticker` / 上游认的写法。 */
  readonly ticker: string;
  /** 人类可读的一行。 */
  readonly description?: string;
  /** 资产类别 / 市场类型。 */
  readonly type?: string;
  /** 最小价格变动。 */
  readonly mintick?: number;
}

/**
 * 标的语法：显式枚举，或一个纯谓词。
 *
 * 长尾交易所的符号不可能全量枚举，所以允许 `matches`；它必须是纯函数（注册期会
 * 抽样调用），不得打网络。
 */
export type SymbolGrammar = readonly string[] | { readonly matches: (symbol: string) => boolean };

/** 一个市场的声明。 */
export interface MarketDecl {
  readonly family: MarketFamily;
  /** perp / future / option 必填；其余家族不允许出现。 */
  readonly contract?: ContractSpec;
  readonly display: LocalizedText;
  readonly symbols: SymbolGrammar;
  /** 市场级时钟；缺省 = 连续市场。 */
  readonly clock?: VenueClock;
}

/**
 * 出站面：provider 不自己造 `fetch`，只从这里取。
 *
 * 结构类型，`shared/` 因此不 import `host/`；宿主把它的 `FetchJson` 传进来，
 * 形状兼容。
 */
export interface EgressPort {
  readonly fetchJson: (
    url: string,
    init?: {
      readonly method?: string;
      readonly headers?: Readonly<Record<string, string>>;
      readonly body?: string;
    },
  ) => Promise<{ readonly status: number; readonly body: unknown }>;
}

/** 标的目录的能力。 */
export interface CatalogCaps {
  /** 支持的市场；缺省 = manifest 声明的全部市场。 */
  readonly markets?: readonly MarketKey[];
}

/** 历史 K 线的能力。 */
export interface HistoryCaps {
  /** 支持的市场；缺省 = manifest 声明的全部市场。 */
  readonly markets?: readonly MarketKey[];
  readonly timeframes: readonly Timeframe[];
  /** 上游单页上限（不是路由的 5000 上限）。 */
  readonly pageSize: number;
  readonly adjust: readonly Adjust[];
  /** 这些 HTTP 状态表示「上游没有这个标的」，不是故障。 */
  readonly notCoveredStatus?: readonly number[];
}

/** 列标的。 */
export interface CatalogFacet {
  readonly caps: CatalogCaps;
  list(market: MarketKey, port: EgressPort): Promise<readonly SymbolRow[]>;
}

/** 一次历史读取。 */
export interface HistoryQuery {
  readonly series: SeriesKey;
  readonly from?: number;
  readonly to?: number;
  readonly limit?: number;
}

/** 一页历史 K 线。 */
export interface BarPage {
  readonly bars: readonly Bar[];
}

/** 历史 K 线。 */
export interface HistoryFacet {
  readonly caps: HistoryCaps;
  fetch(q: HistoryQuery, port: EgressPort): Promise<BarPage>;
  /** 把 provider 的异常折成数据面错误码；返回 undefined 按 `upstream-error`。 */
  classifyError?(error: unknown): 'rate-limited' | 'not-covered' | 'upstream-error' | undefined;
}

/** 长连接切面的能力（M3）。 */
export interface StreamCaps {
  /** 支持的通道；至少一个。 */
  readonly channels: readonly StreamChannel[];
  /**
   * 哪些 spec 共用一条物理连接；必须对 caps 覆盖的 spec 返回非空字符串。
   * 不能合并的源返回 `${venue}#${symbol}`，能合并的返回 `${venue}#public`。
   */
  connKey(spec: StreamSpec): string;
}

/** 长连接切面：provider 只描述「怎么连」，生命周期在 Hub。 */
export interface StreamFacet {
  readonly caps: StreamCaps;
  connect(init: ConnectionInit): Promise<ConnectionDriver>;
}

/** 24 小时快照里的一行。 */
export interface SnapshotTicker {
  readonly ticker: string;
  readonly price: number;
  /** 24 小时涨跌幅（百分数）。 */
  readonly changePct?: number;
  /** 24 小时计价成交额。 */
  readonly quoteVolume?: number;
}

/** 一次快照读取。 */
export interface SnapshotPage {
  readonly tickers: readonly SnapshotTicker[];
  /** 拿到这份快照的时刻（epoch ms）。 */
  readonly asOf: number;
}

/** 快照能力。 */
export interface SnapshotCaps {
  /** 支持的市场；缺省 = manifest 声明的全部市场。 */
  readonly markets?: readonly MarketKey[];
}

/** 24 小时快照切面。 */
export interface SnapshotFacet {
  readonly caps: SnapshotCaps;
  read(port: EgressPort): Promise<SnapshotPage>;
  /** 把 provider 的异常折成数据面错误码；返回 undefined 按 `upstream-error`。 */
  classifyError?(error: unknown): 'rate-limited' | 'not-covered' | 'upstream-error' | undefined;
}

/** 可选的切面集合。 */
export interface Facets {
  readonly catalog?: CatalogFacet;
  readonly history?: HistoryFacet;
  readonly snapshot?: SnapshotFacet;
  readonly stream?: StreamFacet;
}

/** 一份 venue manifest。 */
export interface VenueManifest {
  readonly id: VenueId;
  readonly display: LocalizedText;
  readonly description?: LocalizedText;
  readonly icon?: PluginIcon;
  readonly links?: readonly PluginLink[];
  /** 展示/筛股用；与 `markets[].family` 不是同一个轴。 */
  readonly assetClass?: 'crypto' | 'equity' | 'etf' | 'fund' | 'index' | 'bond'
    | 'convertible' | 'future' | 'option' | 'fx' | 'macro';
  readonly marketType?: 'spot' | 'perp' | 'future' | 'option' | 'stock' | 'fx';
  readonly order?: number;
  readonly dynamicScreen?: boolean;
  readonly defaultInstrument?: string;
  readonly aliases?: readonly string[];
  /** 至少一个；`marketKey()` 不得重复。 */
  readonly markets: readonly MarketDecl[];
  readonly facets: Facets;
}
