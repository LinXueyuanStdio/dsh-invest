/**
 * 交易工作区的纯视图模型。
 *
 * 一个策略 = 「多条 Executor Session + 一个会话挂载点」;它用过的账户从 Executor Session 反查,不是策略的属性
 * (18 §2.3)。把投影放在这里而不是组件里,是为了让「哪些 Executor Session 属于哪个策略」「哪些
 * 账户被它用过」「这个策略现在是什么状态」只有一份可测试的答案。
 *
 * @module dsh-invest/client/trading-workspace
 */

import { accountIdsOfExecutorSessions, type Strategy, type TradingAccount, type ExecutorSession } from '../shared/trading/index.ts';
import type { TradingState } from './trading-api.ts';

/** 交易工作区的三种页面。 */
export type TradingWorkspaceView =
  | { readonly kind: 'list' }
  | { readonly kind: 'strategy'; readonly strategyId: string }
  | { readonly kind: 'session'; readonly strategyId: string; readonly executorSessionId: string };

/** 列表/详情共用的策略投影。 */
export interface StrategyView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly strategy: Strategy;
  readonly accounts: readonly TradingAccount[];
  readonly executorSessions: readonly ExecutorSession[];
  readonly dataProviderIds: readonly string[];
  /**
   * 策略级状态 = **最新那条 Executor Session** 的状态;没有 Executor Session 时 `created`(设计稿的 Draft)。
   *
   * 不取 `executorSessions[0]`(数组顺序不是时间顺序),也不取「有一个在跑就算运行中」:
   * 先停止旧 Executor Session 再新建一个,策略就是待启动。
   */
  readonly status: ExecutorSession['status'];
  /** 最后一次活动的时间:所有 Executor Session 的活动时间与 Strategy 自身 `updatedAt` 的最大值。 */
  readonly lastActivityAt: number;
}

/** 一条 Executor Session 的最近活动时间:停止时间优先,其次启动,最后创建。 */
export function lastActivityOf(executorSession: ExecutorSession): number {
  return executorSession.stoppedAt ?? executorSession.startedAt ?? executorSession.createdAt;
}

/**
 * 最新的 Executor Session:按 `createdAt` 取最大;同一毫秒时**后出现的**算更新。
 *
 * 列表的父行胶囊、详情的 About 胶囊与详情文件区的 `sessions/` 最近变更都走这一处,
 * 所以三处不会各自挑一条 Executor Session 而互相矛盾。
 *
 * @param executorSessions - 候选 Executor Session。
 * @returns 最新的一条;没有 Executor Session 时 `undefined`。
 */
export function latestExecutorSessionOf(executorSessions: readonly ExecutorSession[]): ExecutorSession | undefined {
  return executorSessions.reduce<ExecutorSession | undefined>(
    (latest, executorSession) => latest === undefined || executorSession.createdAt >= latest.createdAt ? executorSession : latest,
    undefined,
  );
}

/**
 * 策略的数据源：显式声明的 `sourceIds` 优先，否则从 Executor Session 的 provenance 推导。
 *
 * 账户不携带数据源（18 §2.5），所以这里没有「从账户推导」这条路。
 */
function dataProviderIdsOf(strategy: Strategy, executorSessions: readonly ExecutorSession[]): readonly string[] {
  const declared = strategy.sourceIds ?? [];
  if (declared.length > 0) return declared;
  const ids: string[] = [];
  for (const executorSession of executorSessions) {
    const provider = executorSession.provenance?.providerId;
    if (provider !== undefined && provider !== '' && !ids.includes(provider)) ids.push(provider);
  }
  return ids;
}

/** 按 Strategy 顺序投影策略。 */
export function listStrategies(state: TradingState): readonly StrategyView[] {
  const strategies = state.strategies.items;
  const known = new Set(strategies.map((strategy) => strategy.id));
  const accounts = new Map(state.accounts.items.map((account) => [account.id, account]));
  const executorSessions = state.executorSessions.filter((executorSession) => known.has(executorSession.strategyId));
  return strategies.map((strategy) => {
    const ownAccounts = accountIdsOfExecutorSessions(executorSessions, strategy.id)
      .map((id) => accounts.get(id))
      .filter((account): account is TradingAccount => account !== undefined);
    const ownExecutorSessions = executorSessions.filter((executorSession) => executorSession.strategyId === strategy.id);
    return {
      id: strategy.id,
      slug: strategy.slug,
      name: strategy.name,
      strategy,
      accounts: ownAccounts,
      executorSessions: ownExecutorSessions,
      dataProviderIds: dataProviderIdsOf(strategy, ownExecutorSessions),
      status: latestExecutorSessionOf(ownExecutorSessions)?.status ?? 'created',
      lastActivityAt: ownExecutorSessions.reduce((latest, executorSession) => Math.max(latest, lastActivityOf(executorSession)), strategy.updatedAt),
    };
  });
}

/** 按 id 取策略投影。 */
export function findStrategy(state: TradingState, strategyId: string): StrategyView | undefined {
  return listStrategies(state).find((strategy) => strategy.id === strategyId);
}

/** 按 id 取 Executor Session 与它归属的策略;孤儿 Executor Session 不算数。 */
export function findExecutorSession(
  state: TradingState,
  executorSessionId: string,
): { readonly strategy: StrategyView; readonly executorSession: ExecutorSession } | undefined {
  for (const strategy of listStrategies(state)) {
    const executorSession = strategy.executorSessions.find((item) => item.id === executorSessionId);
    if (executorSession !== undefined) return { strategy, executorSession };
  }
  return undefined;
}

/** 数据刷新后把失效的页面退回列表。 */
export function resolveView(
  state: TradingState,
  view: TradingWorkspaceView,
  jsonlSessionIds?: ReadonlySet<string>,
): TradingWorkspaceView {
  if (view.kind === 'list') return view;
  if (view.kind === 'strategy') {
    return findStrategy(state, view.strategyId) === undefined ? { kind: 'list' } : view;
  }
  const found = findExecutorSession(state, view.executorSessionId);
  if (found !== undefined && found.strategy.id === view.strategyId) return view;
  /*
   * 新建的会话只写 session.v1.jsonl，不在 legacy state 里；调用方给得出 JSONL
   * 的 id 集合时，不能把它判成「不存在」—— 那会把刚打开的页在下一拍退回列表。
   */
  return jsonlSessionIds?.has(view.executorSessionId) === true ? view : { kind: 'list' };
}
