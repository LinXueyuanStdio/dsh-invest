/**
 * 交易工作区的纯视图模型。
 *
 * 一个策略 = 「多条 Run + 一个会话挂载点」;它用过的账户从 Run 反查,不是策略的属性
 * (18 §2.3)。把投影放在这里而不是组件里,是为了让「哪些 Run 属于哪个策略」「哪些
 * 账户被它用过」「这个策略现在是什么状态」只有一份可测试的答案。
 *
 * @module dsh-invest/client/trading-workspace
 */

import { accountIdsOfRuns, type Strategy, type TradingAccount, type TradingRun } from '../shared/trading/index.ts';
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
  readonly strategy: Strategy;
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
  /** 最后一次活动的时间:所有 Run 的活动时间与 Strategy 自身 `updatedAt` 的最大值。 */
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
 * 策略的数据源：显式声明的 `sourceIds` 优先，否则从 Run 的 provenance 推导。
 *
 * 账户不携带数据源（18 §2.5），所以这里没有「从账户推导」这条路。
 */
function dataProviderIdsOf(strategy: Strategy, runs: readonly TradingRun[]): readonly string[] {
  const declared = strategy.sourceIds ?? [];
  if (declared.length > 0) return declared;
  const ids: string[] = [];
  for (const run of runs) {
    const provider = run.provenance?.providerId;
    if (provider !== undefined && provider !== '' && !ids.includes(provider)) ids.push(provider);
  }
  return ids;
}

/** 按 Strategy 顺序投影策略。 */
export function listStrategies(state: TradingState): readonly StrategyView[] {
  const strategies = state.strategies.items;
  const known = new Set(strategies.map((strategy) => strategy.id));
  const accounts = new Map(state.accounts.items.map((account) => [account.id, account]));
  const runs = state.runs.filter((run) => known.has(run.strategyId));
  return strategies.map((strategy) => {
    const ownAccounts = accountIdsOfRuns(runs, strategy.id)
      .map((id) => accounts.get(id))
      .filter((account): account is TradingAccount => account !== undefined);
    const ownRuns = runs.filter((run) => run.strategyId === strategy.id);
    return {
      id: strategy.id,
      slug: strategy.slug,
      name: strategy.name,
      strategy,
      accounts: ownAccounts,
      runs: ownRuns,
      dataProviderIds: dataProviderIdsOf(strategy, ownRuns),
      status: latestRunOf(ownRuns)?.status ?? 'created',
      lastActivityAt: ownRuns.reduce((latest, run) => Math.max(latest, lastActivityOf(run)), strategy.updatedAt),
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
