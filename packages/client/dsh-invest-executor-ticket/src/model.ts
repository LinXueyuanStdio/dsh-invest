import type { ActionCapabilities, ActionView } from 'dsh-invest-executor-api';

export type TicketKind = 'perp' | 'spot' | 'hk' | 'ashare' | 'stock' | 'etf' | 'fx' | 'prediction';
export type QuantityUnit = 'coin' | 'quote' | 'share' | 'lot' | 'base';
export type OrderSide = 'buy' | 'sell';
export type OrderType =
  | 'limit'
  | 'market'
  | 'stop-limit'
  | 'stop-market'
  | 'take-profit-limit'
  | 'take-profit-market'
  | 'trailing-stop';
export type TimeInForce = 'GTC' | 'IOC' | 'FOK';
export const ORDER_TYPES: readonly OrderType[] = ['limit', 'market', 'stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market', 'trailing-stop'];

export type TicketCapability = ActionCapabilities;

export interface TicketModel {
  readonly kind: TicketKind;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: 'paper' | 'live' | 'testnet' | 'backtest';
  readonly pluginId: string;
  readonly instruments: readonly { readonly symbol: string; readonly label?: string }[];
  readonly quantityUnit: QuantityUnit;
  readonly priceUnit: string;
  readonly lotSize: number;
  readonly tickSize: number;
  readonly supportsTpSl: boolean;
  /** 只减仓开关只在支持的品种上出现。 */
  readonly supportsReduceOnly: boolean;
  readonly orderTypes: readonly OrderType[];
  readonly timeInForces: readonly TimeInForce[];
  readonly postOnly: boolean;
  readonly priceLimit?: { readonly up: string; readonly down: string };
  /** 涨跌停幅度（百分比，10 = ±10%）；没有绝对价格时的提示。 */
  readonly priceLimitPct?: { readonly up: number; readonly down: number };
  /** 结算周期：0 = T+0、1 = T+1；缺省不显示。 */
  readonly settlementDays?: number;
  /** 费用明细；现金账户票据用它估算佣金/印花税/过户费。 */
  readonly feeSchedule?: {
    readonly commissionBps: number;
    readonly commissionMin: number;
    readonly transferBps?: number;
    readonly stampDutyBps?: number;
    readonly stampDutyOnSellOnly?: boolean;
    readonly handlingBps?: number;
    readonly regulatoryBps?: number;
  };
}

export class ExecutorTicketError extends Error {
  constructor(readonly code: 'unsupported-kind' | 'missing-target' | 'missing-instruments' | 'mode-mismatch' | 'unsupported-order-type', message: string) {
    super(`${code}: ${message}`);
    this.name = 'ExecutorTicketError';
  }
}

type VariantDefaults = Omit<TicketModel, 'executorId' | 'accountId' | 'mode' | 'pluginId' | 'instruments' | 'priceLimit' | 'priceLimitPct' | 'settlementDays' | 'feeSchedule'>;

export const TICKET_VARIANTS: Readonly<Record<TicketKind, VariantDefaults>> = {
  perp: { kind: 'perp', quantityUnit: 'coin', priceUnit: 'USDT', lotSize: 1, tickSize: 0.1, supportsTpSl: true, supportsReduceOnly: true, orderTypes: ['market', 'limit'], timeInForces: ['GTC'], postOnly: false },
  spot: { kind: 'spot', quantityUnit: 'coin', priceUnit: 'USDT', lotSize: 1, tickSize: 0.01, supportsTpSl: true, supportsReduceOnly: false, orderTypes: ['market', 'limit'], timeInForces: ['GTC'], postOnly: false },
  hk: { kind: 'hk', quantityUnit: 'share', priceUnit: 'HKD', lotSize: 100, tickSize: 0.01, supportsTpSl: true, supportsReduceOnly: false, orderTypes: ['market', 'limit'], timeInForces: ['GTC'], postOnly: false },
  ashare: { kind: 'ashare', quantityUnit: 'lot', priceUnit: 'CNY', lotSize: 100, tickSize: 0.01, supportsTpSl: false, supportsReduceOnly: false, orderTypes: ['market', 'limit'], timeInForces: ['GTC'], postOnly: false },
  // 没有 provider 专用 UI 的市场：美股/韩股等 stock、场内 ETF、预测市场。
  // 具体币种、整手与 tick 由 action.capabilities 覆盖，这里只给能渲染的默认值。
  stock: { kind: 'stock', quantityUnit: 'share', priceUnit: 'USD', lotSize: 1, tickSize: 0.01, supportsTpSl: false, supportsReduceOnly: false, orderTypes: ['market', 'limit'], timeInForces: ['GTC'], postOnly: false },
  etf: { kind: 'etf', quantityUnit: 'lot', priceUnit: 'CNY', lotSize: 100, tickSize: 0.01, supportsTpSl: false, supportsReduceOnly: false, orderTypes: ['market', 'limit'], timeInForces: ['GTC'], postOnly: false },
  fx: { kind: 'fx', quantityUnit: 'base', priceUnit: 'USD', lotSize: 1, tickSize: 0.00001, supportsTpSl: false, supportsReduceOnly: false, orderTypes: ['market', 'limit'], timeInForces: ['GTC'], postOnly: false },
  prediction: { kind: 'prediction', quantityUnit: 'share', priceUnit: 'USDC', lotSize: 1, tickSize: 0.001, supportsTpSl: false, supportsReduceOnly: false, orderTypes: ['market', 'limit'], timeInForces: ['GTC'], postOnly: false },
};

function legalUnit(kind: TicketKind, unit: QuantityUnit | undefined, fallback: QuantityUnit): QuantityUnit {
  if (unit === undefined) return fallback;
  if (kind === 'fx') return 'base';
  if (kind === 'perp' || kind === 'spot') return unit === 'coin' || unit === 'quote' ? unit : fallback;
  if (kind === 'hk') return unit === 'share' || unit === 'lot' ? unit : fallback;
  if (kind === 'stock' || kind === 'prediction') return unit === 'share' ? unit : fallback;
  return unit === 'lot' || unit === 'share' ? unit : 'lot';
}

/** 从 action view 派生单一品种的 ticket；不选择 executor，也不编 symbol。 */
export function createTicketModel(action: ActionView, capability?: TicketCapability, options: { readonly allowEmptyInstruments?: boolean } = {}): TicketModel {
  const kind = action.kind as TicketKind;
  const defaults = TICKET_VARIANTS[kind];
  if (defaults === undefined) throw new ExecutorTicketError('unsupported-kind', action.kind);
  if (action.target.kind !== 'executor') throw new ExecutorTicketError('missing-target', 'ticket needs an executor target');
  if (action.mode !== 'paper' && action.mode !== 'live' && action.mode !== 'testnet' && action.mode !== 'backtest') throw new ExecutorTicketError('mode-mismatch', String(action.mode));
  const cap = capability ?? action.capabilities;
  const instruments = cap?.instruments ?? action.capabilities?.instruments ?? [];
  if (instruments.length === 0 && options.allowEmptyInstruments !== true) throw new ExecutorTicketError('missing-instruments', action.actionId);
  const requestedTypes = (cap?.orderTypes ?? defaults.orderTypes) as readonly OrderType[];
  const unsupportedType = requestedTypes.find((type) => !ORDER_TYPES.includes(type));
  if (unsupportedType !== undefined) {
    throw new ExecutorTicketError('unsupported-order-type', `${action.pluginId}/${kind}: ${unsupportedType}`);
  }
  const requestedTimeInForces = (cap?.timeInForces ?? defaults.timeInForces) as readonly TimeInForce[];
  const timeInForces = requestedTimeInForces.filter((value) => value === 'GTC' || value === 'IOC' || value === 'FOK');
  if (timeInForces.length === 0) timeInForces.push('GTC');
  const priceLimit = cap?.priceLimit !== undefined && typeof cap.priceLimit.up === 'string' && typeof cap.priceLimit.down === 'string'
    ? Object.freeze({ up: cap.priceLimit.up, down: cap.priceLimit.down })
    : undefined;
  const priceLimitPct = cap?.priceLimitPct !== undefined
    && Number.isFinite(cap.priceLimitPct.up) && Number.isFinite(cap.priceLimitPct.down)
    ? Object.freeze({ up: cap.priceLimitPct.up, down: cap.priceLimitPct.down })
    : undefined;
  const feeSchedule = cap?.feeSchedule !== undefined
    && Number.isFinite(cap.feeSchedule.commissionBps)
    && Number.isFinite(cap.feeSchedule.commissionMin)
    ? Object.freeze({
      commissionBps: cap.feeSchedule.commissionBps,
      commissionMin: cap.feeSchedule.commissionMin,
      ...(cap.feeSchedule.transferBps === undefined ? {} : { transferBps: cap.feeSchedule.transferBps }),
      ...(cap.feeSchedule.stampDutyBps === undefined ? {} : { stampDutyBps: cap.feeSchedule.stampDutyBps }),
      ...(cap.feeSchedule.stampDutyOnSellOnly === undefined ? {} : { stampDutyOnSellOnly: cap.feeSchedule.stampDutyOnSellOnly }),
      ...(cap.feeSchedule.handlingBps === undefined ? {} : { handlingBps: cap.feeSchedule.handlingBps }),
      ...(cap.feeSchedule.regulatoryBps === undefined ? {} : { regulatoryBps: cap.feeSchedule.regulatoryBps }),
    })
    : undefined;
  return Object.freeze({
    kind,
    executorId: action.target.executorId,
    accountId: action.target.accountId,
    mode: action.mode,
    pluginId: action.pluginId,
    instruments: Object.freeze(instruments.map((instrument) => Object.freeze({ ...instrument }))),
    quantityUnit: legalUnit(kind, cap?.quantityUnit, defaults.quantityUnit),
    priceUnit: cap?.priceUnit ?? defaults.priceUnit,
    lotSize: cap?.lotSize ?? defaults.lotSize,
    tickSize: cap?.tickSize ?? defaults.tickSize,
    supportsTpSl: cap?.supportsTpSl ?? defaults.supportsTpSl,
    supportsReduceOnly: cap?.supportsReduceOnly ?? defaults.supportsReduceOnly,
    orderTypes: Object.freeze(requestedTypes),
    timeInForces: Object.freeze(timeInForces),
    postOnly: cap?.postOnly ?? defaults.postOnly,
    ...(priceLimit === undefined ? {} : { priceLimit }),
    ...(priceLimitPct === undefined ? {} : { priceLimitPct }),
    ...(cap?.settlementDays === undefined ? {} : { settlementDays: cap.settlementDays }),
    ...(feeSchedule === undefined ? {} : { feeSchedule }),
  });
}

/** A 股申报数量规则（股）。 */
export interface AShareQuantityRule {
  readonly minQty: number;
  readonly stepSize: number;
}

/**
 * A 股逐标的的申报数量。
 *
 * 科创板 200 股起、1 股递增；其余 100 股整手。只在人民币股票/ETF 票据上生效。
 * @param model - 票据模型。
 * @param instrument - 当前标的代码（容忍 `sh600519` / `600519.SH`）。
 */
export function ashareQuantityRuleOf(model: TicketModel, instrument: string): AShareQuantityRule | undefined {
  if (model.priceUnit !== 'CNY' || model.quantityUnit !== 'share') return undefined;
  if (model.kind !== 'stock' && model.kind !== 'etf') return undefined;
  const code = instrument.replace(/\D/g, '').slice(-6);
  if (!/^\d{6}$/.test(code)) return undefined;
  return /^68[89]\d{3}$/.test(code)
    ? { minQty: 200, stepSize: 1 }
    : { minQty: 100, stepSize: 100 };
}
