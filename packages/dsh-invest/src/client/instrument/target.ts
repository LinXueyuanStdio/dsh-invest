/**
 * 详情目标的唯一补全点。
 *
 * 新代码必须直接给结构字段；只有两类旧入口仍可能只给 `instrumentId`：
 * 旧持久化的详情目标，以及 agent/用户手输的串。它们在这里被解析一次，之后
 * `DetailContext.target` 一定带 `ticker` —— provider 不再各自拆串。
 *
 * @module dsh-invest/client/instrument/target
 */

import { parseInstrumentRef } from '../../shared/invest/identity.ts';
import type { DetailTarget, InstrumentDetailTarget } from './types.ts';

/**
 * 补齐一个详情目标。
 *
 * 结构化字段优先：`ticker` 已给就不再解析 `instrumentId`。缺 `ticker` 时才走
 * 规范解析器 —— 这是旧数据的读时迁移，不是新的调用路径。
 * @param target - 入口给的目标（可能只有 `instrumentId`）。
 * @returns 带 `ticker` 的目标；`venue` / `market` 缺失时由解析结果补。
 */
export function detailTargetOf(target: InstrumentDetailTarget): DetailTarget {
  const instrumentId = target.instrumentId.trim();
  const givenTicker = target.ticker?.trim() ?? '';
  const venue = target.venue?.trim() ?? '';
  if (givenTicker !== '') {
    return {
      ...target,
      instrumentId,
      ticker: givenTicker,
      ...(venue === ''
        ? {}
        : { venue }),
    };
  }
  const parsed = parseInstrumentRef(instrumentId);
  return {
    ...target,
    instrumentId,
    ticker: parsed?.ticker ?? instrumentId,
    ...(venue !== '' ? { venue } : parsed?.venue === undefined ? {} : { venue: parsed.venue }),
    ...(target.market === undefined && parsed?.market !== undefined ? { market: parsed.market } : {}),
  };
}
