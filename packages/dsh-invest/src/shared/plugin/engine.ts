/**
 * 回测引擎面：声明「能算什么市场」，不是一串大写源名。
 *
 * 旧 `BacktestEngineInfo.sources` 让引擎必须列举 `BINANCE` / `BINANCE_TESTNET`，
 * 于是策略里的小写 source id、插件里的连字符 id、引擎里的大写常量三者一对不上，
 * 引擎就静默不覆盖。新契约按 `AssetClass × MarketType × Venue` 声明，匹配是类型
 * 上的集合判断，不再靠字符串大小写。
 *
 * @module dsh-invest/shared/plugin/engine
 */

import type { EngineId, VenueId } from '../ids.ts';
import type { AssetClass, InstrumentKey } from '../market/ids.ts';
import type { Result } from '../market/result.ts';
import type { Bar } from '../market/series.ts';
import type { EpochMs, Resolution } from '../market/time.ts';
import type { Identified, Ordered, Owned, Presentable } from './atom.ts';
import type { CostKind, MarketType } from './kinds.ts';

/** 引擎目录。 */
export interface EngineDescriptor
  extends Identified<'engine'>, Owned, Presentable, Ordered {
  readonly assetClasses: readonly AssetClass[];
  readonly marketTypes: readonly MarketType[];
  /** 缺省 = 所有 venue。 */
  readonly venues?: readonly VenueId[];
  readonly costs: readonly CostKind[];
}

/** 一次回测请求。 */
export interface BacktestRequest {
  readonly instrument: InstrumentKey;
  readonly resolution: Resolution;
  readonly bars: readonly Bar[];
  readonly initialCash: number;
}

/** 成本估算输入。 */
export interface CostInput {
  readonly instrument: InstrumentKey;
  readonly resolution: Resolution;
  readonly notional: number;
}

/** 成本估算结果。 */
export interface CostEstimate {
  readonly feeBps: number;
  readonly slippageBps: number;
  readonly fundingBps: number;
  readonly asOf: EpochMs;
}

/** 一笔回测成交。 */
export interface BacktestTrade {
  readonly side: 'buy' | 'sell';
  readonly eventTime: EpochMs;
  readonly price: number;
  readonly qty: number;
  readonly fee: number;
}

/** 一次回测结果。 */
export interface RunResult {
  readonly engineId: EngineId;
  readonly initialCash: number;
  readonly finalEquity: number;
  readonly pnl: number;
  readonly pnlPct: number;
  readonly maxDrawdownPct: number;
  readonly trades: readonly BacktestTrade[];
  readonly cost: CostEstimate;
}

/** 引擎行为。 */
export interface EngineBehavior {
  readonly estimate: (input: CostInput) => Promise<Result<CostEstimate>>;
  readonly run: (input: BacktestRequest) => Promise<Result<RunResult>>;
}

/** 一次注册的引擎贡献。 */
export interface EngineContribution {
  readonly descriptor: EngineDescriptor;
  readonly behavior: EngineBehavior;
}

/** 一次回测需要覆盖的市场。 */
export interface EngineNeed {
  readonly venue: VenueId;
  readonly assetClass: AssetClass;
  readonly marketType: MarketType;
}

/**
 * 引擎是否覆盖一次回测。
 * @param engine - 引擎目录。
 * @param need - 这次回测的市场。
 * @returns 覆盖时为 true。
 */
export function engineCovers(engine: EngineDescriptor, need: EngineNeed): boolean {
  if (!engine.assetClasses.includes(need.assetClass)) return false;
  if (!engine.marketTypes.includes(need.marketType)) return false;
  return engine.venues === undefined || engine.venues.includes(need.venue);
}
