/**
 * 湖测试的共享替身：只造形状，不碰网络与磁盘。
 *
 * 测试用驱动一律走这里，避免每个 spec 各写一份 `BarSource` 字面量 ——
 * 契约一改就要改十几处。
 */

import type { BarSource, FundingSource } from '../../../src/host/lake/venues/types.ts';
import { bar } from '../../../src/host/lake/types.ts';

/** 一个 bar-only 驱动：取数返回一根固定 bar，名录为空。 */
export function fakeBars(id: string, marketTypes: readonly string[]): BarSource {
  return {
    id,
    marketTypes,
    kinds: ['trade'],
    limits: { weightPerMinute: 100, cost: () => 1 },
    listInstruments: async () => [],
    fetchBars: async () => ({ records: [bar(1, 1, 1, 1, 1)] }),
    classifyError: () => ({ kind: 'fatal' }),
  };
}

/** 一个 funding 驱动：只覆盖形状，取数返回空页。 */
export function fakeFunding(id: string, marketTypes: readonly string[]): FundingSource {
  return {
    id,
    marketTypes,
    fetchFunding: async () => ({ records: [] }),
    classifyError: () => ({ kind: 'fatal' }),
  };
}
