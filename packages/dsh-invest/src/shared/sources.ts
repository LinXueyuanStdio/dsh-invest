/**
 * 数据源描述:核心内置源与其它 DSH 插件注册的源共用这一形状。
 *
 * 这一层承载「有哪些源、能不能用于动态选股」的元数据,不承载取数协议:
 * 数据源挂在 `ctx.investSources` 注册表上,设置页/动态分组通过 Host 只读路由读它。
 * 真正的行情接入仍由各源自己的 host/client 适配器负责,核心不 import 它们。
 *
 * @module dsh-invest/shared/sources
 */

/**
 * 插件 venue 的可过 wire 元数据。
 *
 * 只放标量/数组:`Venue` 上的 `request` / `parse` / `accepts` 是函数,
 * `JSON.stringify` 会把它们静默丢掉 —— 表现是「设置页看得见源、图表取不到数」。
 * 函数留在 host 半的注册表里,这一份是它给浏览器看的投影。
 */
export interface ProviderVenueInfo {
  /** 领域 id(无冒号);同时也是 `/data/:venue/bars` 的 venue。 */
  readonly id: string;
  /** 支持的 Vela 周期。 */
  readonly timeframes: readonly string[];
  /** 单次上游请求的根数上限。 */
  readonly maxLimit: number;
}

/** 一条数据源。核心内置源与插件源共用同一形状。 */
export interface PluginSourceInfo {
  /** 稳定 id;同一插件重复注册由注册表拒绝。 */
  readonly id: string;
  /** 展示名。 */
  readonly label: string;
  /** 一句话说明(可选)。 */
  readonly description?: string;
  /** 核心内置源。设置页的「插件数据源」不重复列它。 */
  readonly builtin?: boolean;
  /** 是否允许动态分组用它筛股;默认 false。 */
  readonly dynamicScreen?: boolean;
  /** 资产类别(动态分组展示用)。 */
  readonly assetClass?: 'crypto' | 'equity' | 'etf' | 'fund' | 'index' | 'bond'
    | 'convertible' | 'future' | 'option' | 'fx' | 'macro';
  /** 市场类型(动态分组展示用)。 */
  readonly marketType?: 'spot' | 'perp' | 'future' | 'option' | 'stock' | 'fx';
  /** 排序(小的在前);缺省按 label。 */
  readonly order?: number;
  /**
   * 有它 = 这条源能取数。wire 上只有 {@link ProviderVenueInfo} 那份投影;
   * host 半注册时传的是完整的 `Venue`(带 request/parse),投影由注册表完成。
   */
  readonly venue?: ProviderVenueInfo;
}

/**
 * 核心内置的公开行情源。
 *
 * 它们和插件源走同一个 `ctx.investSources` 注册表,所以动态分组不需要再维护
 * 第二份「可用数据源」清单。
 */
export const BUILTIN_SOURCES: readonly Omit<PluginSourceInfo, 'venue'>[] = [
  {
    id: 'binance',
    label: 'Binance',
    description: 'Binance USDT spot public data',
    builtin: true,
    dynamicScreen: true,
    assetClass: 'crypto',
    marketType: 'spot',
    order: 0,
  },
  {
    id: 'coinbase',
    label: 'Coinbase',
    description: 'Coinbase USD spot public data',
    builtin: true,
    dynamicScreen: true,
    assetClass: 'crypto',
    marketType: 'spot',
    order: 1,
  },
  {
    id: 'hyperliquid',
    label: 'Hyperliquid',
    description: 'Hyperliquid perpetual public data',
    builtin: true,
    dynamicScreen: true,
    assetClass: 'crypto',
    marketType: 'perp',
    order: 2,
  },
  {
    // id 与 `BUILTIN_PROVIDERS` 一致(不能带连字符,原因见那里的注释)。
    id: 'binancefutures',
    label: 'Binance 永续合约',
    description: 'Binance USDⓈ-M perpetual public data',
    builtin: true,
    /*
     * 不标 dynamicScreen:自选插件的候选目录仍是现货的(exchangeInfo + 现货 ticker),
     * 给它一个「能动态选股」的开关会得到一个点了没有结果的假开关。等那条目录能按
     * 市场类型取数时再打开。
     */
    assetClass: 'crypto',
    marketType: 'perp',
    order: 3,
  },
];
