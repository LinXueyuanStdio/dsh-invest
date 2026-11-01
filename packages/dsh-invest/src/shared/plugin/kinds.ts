/**
 * 插件契约里的封闭枚举 —— 一个概念只在这里定义一次。
 *
 * 这些不是「标签」而是**规则**：`MarketType` 决定归一化与撮合口径，
 * `ConnectionMode` 决定凭据与审批，`DataKind` 决定湖里存哪一族序列。
 * 所以它们是封闭联合，不是自由字符串。
 *
 * @module dsh-invest/shared/plugin/kinds
 */

/** 交易所连接的两种模式。`paper` 不是连接模式，它是执行模式。 */
export type ConnectionMode = 'live' | 'testnet';

/** 市场类型。 */
export type MarketType = 'spot' | 'perp' | 'future' | 'option' | 'stock' | 'fx';

/** 衍生品结算方式；`usdm` = USDT 本位，`coinm` = 币本位。 */
export type Settlement = 'usdm' | 'coinm' | 'linear' | 'inverse';

/** 能力目录的三种面：行情、账户、执行。 */
export type CapabilityKind = 'data' | 'account' | 'execution';

/** 行情湖的序列族。 */
export type DataKind = 'trade' | 'markPrice' | 'indexPrice' | 'premiumIndex';

/** 回测引擎能算的成本项。 */
export type CostKind = 'fees' | 'slippage' | 'funding';
