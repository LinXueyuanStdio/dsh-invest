/**
 * 交易工作区的纯视图模型。
 *
 * 这一阶段**不新增 Strategy 实体**:一个 Portfolio 已经是「一组账户 + 多条 Run +
 * 一个会话挂载点」,而页面需要的正是这三样。把投影放在这里而不是组件里,是为了让
 * 「哪些 Run 属于哪个策略」「哪些账户真的在组合里」「这个策略现在是什么状态」只有
 * 一份可测试的答案。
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
  /**
   * 策略级状态 = **最新那条 Run** 的状态;没有 Run 时 `created`(设计稿的 Draft)。
   *
   * 不取 `runs[0]`(数组顺序不是时间顺序),也不取「有一个在跑就算运行中」:
   * 先停止旧 Run 再新建一个,策略就是待启动。
   */
  readonly status: TradingRun['status'];
  /** 最后一次活动的时间:所有 Run 的活动时间与 Portfolio 自身 `updatedAt` 的最大值。 */
  readonly lastActivityAt: number;
}

/** 一条 Run 的最近活动时间:停止时间优先,其次启动,最后创建。 */
export function lastActivityOf(run: TradingRun): number {
  return run.stoppedAt ?? run.startedAt ?? run.createdAt;
}

/**
 * 最新的 Run:按 `createdAt` 取最大;同一毫秒时**后出现的**算更新。
 *
 * 列表的父行胶囊、详情的 About 胶囊与详情文件区的 `runs/` 最近变更都走这一处,
 * 所以三处不会各自挑一条 Run 而互相矛盾。
 *
 * @param runs - 候选 Run。
 * @returns 最新的一条;没有 Run 时 `undefined`。
 */
export function latestRunOf(runs: readonly TradingRun[]): TradingRun | undefined {
  return runs.reduce<TradingRun | undefined>(
    (latest, run) => latest === undefined || run.createdAt >= latest.createdAt ? run : latest,
    undefined,
  );
}

/**
 * 策略的数据源:显式声明的 `sourceIds` 优先,否则从账户与 Run 推导。
 *
 * 空串与缺省都不算数据源 —— 它们的意思都是「这个账户没接数据源」。Run 的 provider
 * 也要算进来:一个账户可以跑多个数据源的 Run,只看账户会漏。
 */
function dataProviderIdsOf(
  portfolio: Portfolio,
  accounts: readonly TradingAccount[],
  runs: readonly TradingRun[],
): readonly string[] {
  const declared = portfolio.sourceIds ?? [];
  if (declared.length > 0) return declared;
  const ids: string[] = [];
  const add = (provider: string | undefined): void => {
    if (provider !== undefined && provider !== '' && !ids.includes(provider)) ids.push(provider);
  };
  for (const account of accounts) add(account.dataProviderId);
  for (const run of runs) add(run.dataProviderId);
  return ids;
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
    const ownRuns = runs.filter((run) => run.portfolioId === portfolio.id);
    return {
      id: portfolio.id,
      slug: portfolio.slug,
      name: portfolio.name,
      portfolio,
      accounts: ownAccounts,
      runs: ownRuns,
      dataProviderIds: dataProviderIdsOf(portfolio, ownAccounts, ownRuns),
      status: latestRunOf(ownRuns)?.status ?? 'created',
      lastActivityAt: ownRuns.reduce((latest, run) => Math.max(latest, lastActivityOf(run)), portfolio.updatedAt),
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
