/**
 * 详情目标的归一化。
 *
 * 这里**不**解析 `instrumentId`：新代码必须直接带 `ticker`。旧持久化数据由
 * persistence 的读入校验拒绝（缺 ticker 就当没有最后标的），不再有一条“拆串
 * 兜底”的兼容路径。
 *
 * @module dsh-invest/client/instrument/target
 */

import type { DetailTarget, InstrumentDetailTarget } from './types.ts';

/** 两个详情目标是否是同一只标的（venue + market + ticker）。 */
export function sameDetailTarget(left: InstrumentDetailTarget, right: InstrumentDetailTarget): boolean {
  return left.venue === right.venue
    && left.market === right.market
    && left.ticker === right.ticker;
}

export function detailTargetOf(target: InstrumentDetailTarget): DetailTarget {
  const venue = target.venue?.trim() ?? '';
  return {
    ...target,
    instrumentId: target.instrumentId ?? target.ticker,
    ticker: target.ticker.trim(),
    ...(venue === '' ? {} : { venue }),
  };
}
