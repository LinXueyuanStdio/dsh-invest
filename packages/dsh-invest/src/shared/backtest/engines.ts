/**
 * 回测引擎契约(双半共享)。
 *
 * 引擎是插件按**数据源**注册的能力,不是脚本语言:一个永续数据源可以注册一个
 * 懂 funding / margin / 盘口深度的引擎,而现货数据源可以注册更简单的引擎。
 * 核心只负责保存注册表和问「谁覆盖这组数据源」,不 import 任何实现。
 *
 * @module dsh-invest/shared/backtest/engines
 */

/** 引擎声明的资产类别。 */
export type BacktestAssetClass = 'spot' | 'perp' | 'equity' | 'future';

/** 引擎能算出的成本项。 */
export interface BacktestCapabilities {
  readonly fees: boolean;
  readonly slippage: boolean;
  readonly funding: boolean;
}

/** 可序列化的引擎描述。 */
export interface BacktestEngineInfo {
  readonly id: string;
  readonly label: string;
  /** 可处理的数据源 id,例如 `BINANCE` / `HYPERLIQUID`。 */
  readonly sources: readonly string[];
  readonly assetClasses: readonly BacktestAssetClass[];
  readonly capabilities: BacktestCapabilities;
}

/** 成本估算输入。 */
export interface BacktestCostInput {
  readonly sources: readonly string[];
  readonly assetClasses?: readonly BacktestAssetClass[];
}

/** 引擎从本地数据算出的成本。 */
export interface BacktestCostEstimate {
  readonly feeBps: number;
  readonly slippageBps: number;
  readonly fundingBps: number;
  readonly asOf: number;
}

/** 一个回测引擎。 */
export interface BacktestEngine {
  readonly info: BacktestEngineInfo;
  /** 读取本地数据估算成本;无法估时抛错而不是返回 0。 */
  estimate(input: BacktestCostInput): Promise<BacktestCostEstimate>;
}

/** 覆盖一组数据源的引擎。 */
export function engineCovers(engine: BacktestEngineInfo, sources: readonly string[]): boolean {
  return sources.length > 0 && sources.every((source) => engine.sources.includes(source));
}
