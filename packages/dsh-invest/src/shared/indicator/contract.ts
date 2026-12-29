import type { ScriptStrategyResult } from './engine.ts';

/** 单标的单向全仓。每档上限以结算资产计，费率与维持率为基点。 */
export interface MarginConfig {
  leverage: number;
  takerBps: number;
  tiers: { cap: number; maintenanceBps: number; maxLeverage: number }[];
}

export interface MarginPoint {
  time: number;
  mark: number;
  quantity: number;
  entry: number;
  wallet: number;
  unrealized: number;
  equity: number;
  notional: number;
  initial: number;
  maintenance: number;
  available: number;
  tier: number;
  liquidationPrice?: number;
}

export interface ContractReport {
  model: 'linear' | 'inverse';
  currency: string;
  symbol: string;
  contractSize: number;
  config: MarginConfig;
  parameterSource: 'user';
  markSource: string;
  fundingSource: string;
  specSource: string;
  limits: { tick: number; lot: number; minQty: number; maxQty: number; minNotional: number };
  fees: number;
  funding: number;
  realized: number;
  peakInitial: number;
  peakMaintenance: number;
  events: (MarginPoint & { kind: 'open' | 'close' | 'funding' | 'risk'; amount: number; price: number; rate?: number })[];
  last: MarginPoint;
  risk?: { minute: number; reason: 'maintenance-margin'; phase: 'open' | 'funding' | 'extreme' };
}

/** 行情源拥有合约规则；脚本引擎只负责按时间交付实际成交。 */
export interface ContractReplay {
  currency: string;
  tick: number;
  start(capital: number): {
    advance(time: number, fills: readonly { quantity: number; price: number }[]): MarginPoint;
    result: ScriptStrategyResult & { contract: ContractReport };
  };
}

export interface ContractQuery {
  ticker: string;
  market: string;
  from: number;
  to: number;
  step: number;
  margin?: unknown;
}
