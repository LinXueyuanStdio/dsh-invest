/**
 * 保护单：价格穿越后提交 reduce-only 市价单的条件单。
 *
 * 它和 `trigger.ts` 刻意分开:触发器只发 Signal,保护单是宿主侧真实订单。
 *
 * @module dsh-invest/shared/trading/protective
 */

import type { ExecutionMode, OrderType } from './types.ts';

/** 触发方向。 */
export type ProtectiveDirection = 'above' | 'below';

/** 保护单状态。 */
export type ProtectiveStatus = 'armed' | 'triggered' | 'cancelled' | 'failed';

/** 一条已挂的保护单。 */
export interface ProtectiveOrder {
  readonly id: string;
  readonly runId: string;
  readonly accountId: string;
  readonly instrumentId: string;
  /** 触发时发哪边的单：多头的止损是 sell，空头的止损是 buy。 */
  readonly side: 'buy' | 'sell';
  readonly qty: number;
  readonly triggerPrice: number;
  readonly direction: ProtectiveDirection;
  readonly ocoGroup?: string;
  readonly clientOrderId: string;
  readonly createdAt: number;
  readonly status: ProtectiveStatus;
  readonly triggeredAt?: number;
  readonly failureCode?: string;
}

/** 挂保护单的入参。 */
export interface ProtectiveOrderInput {
  readonly runId: string;
  readonly instrumentId: string;
  /** 触发时发哪边的单：多头的止损是 sell，空头的止损是 buy。 */
  readonly side: 'buy' | 'sell';
  readonly qty: number;
  readonly triggerPrice: number;
  readonly direction: ProtectiveDirection;
  readonly ocoGroup?: string;
  readonly clientOrderId?: string;
}

/**
 * 保护单该发哪种订单类型；`undefined` 表示这个执行器不适合挂保护单。
 *
 * live 只能限价（D-25），paper/testnet 用市价立即成交。这条规则同时被 host 的
 * 挂单校验与界面用来回答「这个账户能不能开 TP/SL」，所以它只有一份。
 * @param mode - 账户的执行模式。
 * @param orderTypes - 执行器声明的订单类型；缺省只有 limit。
 * @returns 触发时使用的订单类型。
 */
export function protectiveOrderType(
  mode: ExecutionMode,
  orderTypes?: readonly OrderType[],
): 'limit' | 'market' | undefined {
  const kinds = orderTypes ?? ['limit'];
  if (mode === 'live') return kinds.includes('limit') ? 'limit' : undefined;
  return kinds.includes('market') ? 'market' : undefined;
}

/**
 * live 保护单的触发价：用**可成交限价**而不是市价。
 *
 * D-25 规定 live 只接受限价单；保护单如果发市价，要么被订单门拒绝，要么就得
 * 为一个开关破例。这里按账户的滑点上限往下让价（卖单），成交价因此有界，
 * 而不能成交的部分会留在挂单表里由人处理。
 * @param price - 触发时的观察价。
 * @param slippageBps - 账户允许的滑点（基点）。
 * @returns 卖单限价；至少保留观察价的 10%。
 */
export function protectiveSellLimit(price: number, slippageBps: number): number {
  const bps = Number.isFinite(slippageBps) && slippageBps > 0 ? Math.min(slippageBps, 9000) : 0;
  return price * (1 - bps / 10_000);
}

/**
 * 保护单按方向让价：卖单往下让、买单往上让。
 *
 * 双向持仓里空头的止损是**买单**，方向反了会把止损单当成开仓单发出去。
 * @param price - 触发时的观察价。
 * @param side - 保护单方向。
 * @param slippageBps - 允许的滑点（基点）。
 * @returns 可成交限价。
 */
export function protectiveLimitPrice(price: number, side: 'buy' | 'sell', slippageBps: number): number {
  if (side === 'sell') return protectiveSellLimit(price, slippageBps);
  const bps = Number.isFinite(slippageBps) && slippageBps > 0 ? Math.min(slippageBps, 9000) : 0;
  return price * (1 + bps / 10_000);
}

/**
 * 判断一次观察是否穿过了保护价。
 * @param order - 只读触发价与方向。
 * @param previous - 上一次观察价;第一次观察传 undefined。
 * @param price - 本次观察价。
 * @returns 是否触发;非法价格和第一次观察都返回 false。
 */
export function protectiveCrossed(
  order: Pick<ProtectiveOrder, 'triggerPrice' | 'direction'>,
  previous: number | undefined,
  price: number,
): boolean {
  if (previous === undefined || !Number.isFinite(previous) || !Number.isFinite(price)) return false;
  if (!Number.isFinite(order.triggerPrice)) return false;
  return order.direction === 'above'
    ? previous < order.triggerPrice && price >= order.triggerPrice
    : previous > order.triggerPrice && price <= order.triggerPrice;
}
