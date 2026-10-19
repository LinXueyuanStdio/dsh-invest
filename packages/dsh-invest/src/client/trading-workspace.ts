/**
 * 交易工作区的纯视图模型。
 *
 * 这一阶段**不新增 Strategy 实体**:一个 Portfolio 已经是「一组账户 + 多条 Run +
 * 一个会话挂载点」,而页面需要的正是这三样。把投影放在这里而不是组件里,是为了让
 * 「哪些 Run 属于哪个策略」「哪些账户真的在组合里」只有一份可测试的答案。
 *
 * @module dsh-invest/client/trading-workspace
 */

import type { Portfolio, TradingAccount, TradingRun } from '../shared/trading/index.ts';
import type { TradingState } from './trading-api.ts';

/** 交易工作区的三种页面。 */
export type TradingWorkspaceView =
  | { readonly kind: 'list' }
  | { readonly kind: 'strategy'; readonly strategyId: string }
  | { readonly kind: 'run'; readonly strategyId: string; readonly runId: string };

/** 列表/详情共用的策略投影。 */
export interface StrategyView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly portfolio: Portfolio;
  readonly accounts: readonly TradingAccount[];
  readonly runs: readonly TradingRun[];
  readonly dataProviderIds: readonly string[];
}

/** 按 Portfolio 顺序投影策略。 */
export function listStrategies(state: TradingState): readonly StrategyView[] {
  const portfolios = state.portfolios.items;
  const known = new Set(portfolios.map((portfolio) => portfolio.id));
  const accounts = new Map(state.accounts.items.map((account) => [account.id, account]));
  const runs = state.runs.filter((run) => known.has(run.portfolioId));
  return portfolios.map((portfolio) => {
    const ownAccounts = portfolio.accountIds
      .map((id) => accounts.get(id))
      .filter((account): account is TradingAccount => account !== undefined);
    const dataProviderIds: string[] = [];
    for (const account of ownAccounts) {
      const provider = account.dataProviderId;
      if (provider !== undefined && provider !== '' && !dataProviderIds.includes(provider)) {
        dataProviderIds.push(provider);
      }
    }
    return {
      id: portfolio.id,
      slug: portfolio.slug,
      name: portfolio.name,
      portfolio,
      accounts: ownAccounts,
      runs: runs.filter((run) => run.portfolioId === portfolio.id),
      dataProviderIds,
    };
  });
}

/** 按 id 取策略投影。 */
export function findStrategy(state: TradingState, strategyId: string): StrategyView | undefined {
  return listStrategies(state).find((strategy) => strategy.id === strategyId);
}

/** 按 id 取 Run 与它归属的策略;孤儿 Run 不算数。 */
export function findRun(
  state: TradingState,
  runId: string,
): { readonly strategy: StrategyView; readonly run: TradingRun } | undefined {
  for (const strategy of listStrategies(state)) {
    const run = strategy.runs.find((item) => item.id === runId);
    if (run !== undefined) return { strategy, run };
  }
  return undefined;
}

/** 数据刷新后把失效的页面退回列表。 */
export function resolveView(state: TradingState, view: TradingWorkspaceView): TradingWorkspaceView {
  if (view.kind === 'list') return view;
  if (view.kind === 'strategy') {
    return findStrategy(state, view.strategyId) === undefined ? { kind: 'list' } : view;
  }
  const found = findRun(state, view.runId);
  return found === undefined || found.strategy.id !== view.strategyId ? { kind: 'list' } : view;
}
