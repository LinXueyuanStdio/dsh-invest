/**
 * FMP 的执行切面：一个只吃 **1d** 数据的本地模拟盘（`paper:fmp:stock`）。
 *
 * FMP 没有下单 API，所以不声明凭据、不挂 exchange adapter，只有 `paper`。
 * 执行器 id 的第三段是湖的市场键（`stock`），与核心按湖推导的模拟盘 id 一致。
 *
 * @module dsh-invest-provider-fmp/host/execution
 */

import type { ExecutionFacet } from 'dsh-invest';
import { createFmpPaperExecutor } from './fmp-paper.ts';

/**
 * 造 FMP 的模拟盘执行切面。
 * @param venue - venue id（`fmp`）。
 * @param market - 湖的市场键（`stock`）。
 * @returns 只含 `paper` 的执行切面。
 */
export function fmpExecutionFacet(venue: string, market: string): ExecutionFacet {
  return {
    perMarket: true,
    caps: {
      modes: ['paper'],
      markets: [market],
      methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions'],
    },
    credential: [],
    modesFor: () => ['paper'],
    executorId: (mode, one) => `${mode}:${venue}:${one}`,
    createIn: (mode, one, scope) => createFmpPaperExecutor({
      id: `${mode}:${venue}:${one}`,
      venue,
      marketType: one,
      scope,
    }),
  };
}
