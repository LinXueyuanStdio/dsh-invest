/**
 * 默认接入的交易所。
 *
 * CCXT 覆盖 100+ 交易所;这里只放**公开 K 线可用、无需 Key** 的源。加一个交易所
 * = 多一条这里的数据 + 一个相同的 venue,不需要改核心。
 *
 * `coinbase` / `hyperliquid` 原本是核心自带的 venue。微内核之后它们也在这里:
 * 核心不再持有任何交易所协议。
 *
 * @module dsh-invest-provider-ccxt/shared/descriptor
 */

/** 插件名(宿主 loader 诊断用)。 */
export const PLUGIN_NAME = 'dsh-invest-provider-ccxt';

/** 一个源以哪个规范市场身份提供(`spot` / `linear-usdc` …)。 */
export type CcxtMarketKind = string;

/** 一条默认源。 */
export interface CcxtSource {
  /** venue id(同时是 ccxt 交易所 id)。 */
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly order: number;
  /** 只在这个市场身份里枚举标的;`bars` 不受它限制。 */
  readonly market: CcxtMarketKind;
  /** Vela 周期;缺省用 `CCXT_TIMEFRAMES` 的全集。 */
  readonly timeframes?: readonly string[];
  /** 单页上限;缺省 1000。 */
  readonly maxLimit?: number;
  /** curated 源是否支持 sandbox;缺省 false。 */
  readonly sandbox?: boolean;
}

/** Binance 之外、ccxt 统一写法下的常用周期。 */
const FULL = ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'] as const;

/** 默认源列表。 */
export const SOURCES: readonly CcxtSource[] = [
  {
    id: 'coinbase',
    label: 'Coinbase',
    description: 'Coinbase USD spot public data (ccxt)',
    order: 1,
    market: 'spot',
    // Coinbase Exchange 只提供这六档;多写会让用户点到就报错。
    timeframes: ['1', '5', '15', '60', '360', 'D'],
    maxLimit: 300,
  },
  {
    id: 'hyperliquid',
    label: 'Hyperliquid',
    description: 'Hyperliquid perpetual public data (ccxt)',
    order: 2,
    // Hyperliquid 的永续以 USDC 结算；这不是默认值，是这家交易所的协议知识。
    market: 'linear-usdc',
    timeframes: FULL,
    maxLimit: 5000,
  },
  { id: 'okx', label: 'OKX', description: 'OKX spot public data (ccxt)', order: 20, market: 'spot', sandbox: true },
  { id: 'bybit', label: 'Bybit', description: 'Bybit spot public data (ccxt)', order: 21, market: 'spot', sandbox: true },
  { id: 'kraken', label: 'Kraken', description: 'Kraken spot public data (ccxt)', order: 22, market: 'spot', sandbox: true },
];
