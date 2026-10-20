/**
 * 保护单：价格穿越后提交 reduce-only 市价单的条件单。
 *
 * 它和 `trigger.ts` 刻意分开:触发器只发 Signal,保护单是宿主侧真实订单。
 *
 * @module dsh-invest/shared/trading/protective
 */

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
  readonly side: 'sell';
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
  readonly side: 'sell';
  readonly qty: number;
  readonly triggerPrice: number;
  readonly direction: ProtectiveDirection;
  readonly ocoGroup?: string;
  readonly clientOrderId?: string;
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
