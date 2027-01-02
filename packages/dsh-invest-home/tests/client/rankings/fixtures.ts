import { homeRankingBuiltins } from '../../../src/client/rankings/builtin.ts';
import { readRankingCategories, type RankingContribution } from '../../../src/client/rankings/read.ts';

/** 和页面一样，先读组件注册信息，再交给面板。 */
export function builtinRanking(id: string): RankingContribution {
  const categories = readRankingCategories(homeRankingBuiltins());
  const found = categories.flatMap(category => category.rankings).find(one => one.entry.id === id);
  if (!found) throw new Error(`缺少内置榜 ${id}`);
  return found;
}
