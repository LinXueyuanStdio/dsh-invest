/**
 * 标的排序：核心只给 Vela 注册**一个** hook，多个插件的分数在这里合成。
 *
 * 为什么不让插件直接调 `registerSymbolRanking`：Vela 那张表是 last-wins
 * 单值，两个插件会互相覆盖；而且它的 hook 可以增删标的，等于允许一个插件
 * 藏掉另一个源的标的。这里只开放"打分"。
 *
 * @module dsh-invest/client/chart/contributions/adapters/ranking
 */

import type { ChartRankContribution, ContributionSymbol } from '../../../../shared/chart-contributions/types.ts';
import { guard } from './guard.ts';

/** Vela 的排序注册面。 */
export interface RankingSeam {
  registerSymbolRanking(hook: (pool: unknown[]) => unknown[]): () => void;
}

/**
 * 合成所有插件的排序并注册。
 * @param list - 当前全部排序贡献。
 * @param deps - seam / 诊断。
 * @returns 撤销（Vela 只保留最后一个 hook，重复注册即替换）。
 */
export function applyRanking(
  list: readonly ChartRankContribution[],
  deps: { seam: RankingSeam; warn: (message: string) => void },
): () => void {
  const contributions = [...list];
  const scoreOf = (symbol: ContributionSymbol): number => {
    let best = Number.POSITIVE_INFINITY;
    for (const contribution of contributions) {
      const value = guard(
        `排序 ${contribution.id}`,
        () => contribution.rank(symbol),
        undefined,
        deps.warn,
      );
      if (typeof value === 'number' && Number.isFinite(value) && value < best) best = value;
    }
    return best;
  };
  return deps.seam.registerSymbolRanking((pool) => {
    return pool
      .map((symbol, index) => ({ symbol, index, score: scoreOf(symbol as ContributionSymbol) }))
      .sort((left, right) => left.score - right.score || left.index - right.index)
      .map((entry) => entry.symbol);
  });
}
