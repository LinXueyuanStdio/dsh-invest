/**
 * 详情目标的归一化。
 *
 * 页面键只在这里派生一次：输入是 venue / market / ticker 三个字段，不读任何
 * 标的串。旧持久化数据缺 ticker 时由 persistence 拒绝，没有拆串兜底。
 *
 * @module dsh-invest/client/instrument/target
 */

import { instrumentSymbolOf } from '../../shared/invest/identity.ts';
import type { DetailTarget, InstrumentDetailTarget } from './types.ts';

/** 两个详情目标是否是同一只标的（venue + market + ticker）。 */
export function sameDetailTarget(left: InstrumentDetailTarget, right: InstrumentDetailTarget): boolean {
  return left.venue === right.venue
    && left.market === right.market
    && left.ticker === right.ticker;
}

/**
 * 补齐页面键与规范化后的字段。
 * @param target - 结构化目标。
 * @returns 归一化后的目标；`instrumentId` 由三个身份字段派生。
 */
export function detailTargetOf(target: InstrumentDetailTarget): DetailTarget {
  const venue = target.venue?.trim() ?? '';
  const ticker = target.ticker.trim();
  return {
    ...target,
    instrumentId: venue === '' ? ticker : instrumentSymbolOf({ venue, ticker, ...(target.market === undefined ? {} : { market: target.market }) }),
    ticker,
    ...(venue === '' ? {} : { venue }),
  };
}
