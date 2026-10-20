import { describe, expect, test } from 'vitest';
import {
  findRun,
  findStrategy,
  lastActivityOf,
  latestRunOf,
  listStrategies,
  resolveView,
} from '../../src/client/trading-workspace.ts';
import type { TradingState } from '../../src/client/trading-api.ts';
import type { TradingRun } from '../../src/shared/trading/index.ts';

const state = {
  accounts: {
    revision: 1,
    items: [
      { id: 'paper', label: 'Paper', dataProviderId: 'binance', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous', riskPolicyIds: [], createdAt: 1, updatedAt: 1 },
      { id: 'testnet', label: 'Testnet', dataProviderId: 'binance', executorId: 'binance', mode: 'testnet', limits: {}, defaultRiskMode: 'human-approval', riskPolicyIds: [], createdAt: 1, updatedAt: 1 },
    ],
  },
  portfolios: {
    revision: 1,
    items: [
      { id: 'main', slug: 'main', name: 'Main', accountIds: ['paper', 'testnet'], createdAt: 1, updatedAt: 2 },
      { id: 'empty', slug: 'empty', name: 'Empty', accountIds: [], createdAt: 1, updatedAt: 1 },
    ],
  },
  runs: [
    { id: 'r1', slug: 'r1', name: 'Run 1', portfolioId: 'main', accountId: 'paper', executionMode: 'paper', sessionId: '', status: 'running', riskMode: 'autonomous', riskPolicies: [], createdAt: 3 },
    { id: 'lost', slug: 'lost', name: 'Lost', portfolioId: 'gone', accountId: 'paper', executionMode: 'paper', sessionId: '', status: 'created', riskMode: 'autonomous', riskPolicies: [], createdAt: 2 },
  ],
} as unknown as TradingState;

const account = { executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous', riskPolicyIds: [], createdAt: 1, updatedAt: 1 };
const run = { slug: 'r', name: 'R', accountId: 'a1', executionMode: 'paper', sessionId: '', riskMode: 'autonomous', riskPolicies: [] };
const rich = {
  accounts: { revision: 1, items: [
    { ...account, id: 'a1', label: 'A1', dataProviderId: 'binance' },
    { ...account, id: 'a2', label: 'A2', dataProviderId: '' },
    { ...account, id: 'a3', label: 'A3' },
  ] },
  portfolios: { revision: 1, items: [
    { id: 'p1', slug: 'p1', name: 'P1', accountIds: ['a1', 'a2', 'a3'], createdAt: 1, updatedAt: 5 },
    { id: 'p2', slug: 'p2', name: 'P2', accountIds: [], createdAt: 1, updatedAt: 0 },
    { id: 'p3', slug: 'p3', name: 'P3', accountIds: ['a1'], sourceIds: ['okx'], createdAt: 1, updatedAt: 9 },
    { id: 'p4', slug: 'p4', name: 'P4', accountIds: ['a1'], sourceIds: [], createdAt: 1, updatedAt: 1 },
  ] },
  runs: [
    { ...run, id: 'old', portfolioId: 'p1', status: 'running', createdAt: 10, startedAt: 20, dataProviderId: 'bybit' },
    { ...run, id: 'plain', portfolioId: 'p1', status: 'stopped', createdAt: 25 },
    { ...run, id: 'new', portfolioId: 'p1', status: 'paused', createdAt: 30, stoppedAt: 40 },
  ],
} as unknown as TradingState;

describe('trading workspace model', () => {
  test('projects portfolios into strategies with accounts and runs', () => {
    const strategies = listStrategies(state);
    expect(strategies.map((item) => item.id)).toEqual(['main', 'empty']);
    expect(strategies[0]?.accounts.map((item) => item.id)).toEqual(['paper', 'testnet']);
    expect(strategies[0]?.runs.map((item) => item.id)).toEqual(['r1']);
    expect(strategies[0]?.dataProviderIds).toEqual(['binance']);
    expect(strategies[1]?.runs).toEqual([]);
    expect(strategies[1]?.accounts).toEqual([]);
  });

  test('derives status from the newest run and last activity from every run', () => {
    const [p1, p2] = listStrategies(rich);
    // 最新的是 createdAt 30 那条(stoppedAt 40);createdAt 25 那条更早,它的状态不算数。
    expect(p1?.status).toBe('paused');
    expect(p1?.lastActivityAt).toBe(40);
    // 没有 Run 的策略是「待启动」,活动时间退回 Portfolio 自己的 updatedAt。
    expect(p2?.status).toBe('created');
    expect(p2?.lastActivityAt).toBe(0);
  });

  test('merges declared sources over account and run providers', () => {
    const [p1, , p3, p4] = listStrategies(rich);
    // 账户按声明顺序,空串与缺省都不算数据源;Run 自带的 provider 追加在后。
    expect(p1?.dataProviderIds).toEqual(['binance', 'bybit']);
    // 显式声明的 sourceIds 优先;空数组等于没声明,退回推导。
    expect(p3?.dataProviderIds).toEqual(['okx']);
    expect(p4?.dataProviderIds).toEqual(['binance']);
  });

  test('findStrategy returns undefined for unknown ids and findRun skips orphan runs', () => {
    expect(findStrategy(state, 'missing')).toBeUndefined();
    expect(findRun(state, 'lost')).toBeUndefined();
    expect(findRun(state, 'r1')?.strategy.id).toBe('main');
  });

  test('resolveView falls back to list for missing strategy or run', () => {
    expect(resolveView(state, { kind: 'strategy', strategyId: 'main' })).toEqual({ kind: 'strategy', strategyId: 'main' });
    expect(resolveView(state, { kind: 'strategy', strategyId: 'missing' })).toEqual({ kind: 'list' });
    expect(resolveView(state, { kind: 'run', strategyId: 'main', runId: 'r1' })).toEqual({ kind: 'run', strategyId: 'main', runId: 'r1' });
    expect(resolveView(state, { kind: 'run', strategyId: 'main', runId: 'lost' })).toEqual({ kind: 'list' });
    expect(resolveView(state, { kind: 'run', strategyId: 'empty', runId: 'r1' })).toEqual({ kind: 'list' });
  });
});

describe('run selection helpers', () => {
  const base = { ...run, portfolioId: 'p1', status: 'running', createdAt: 1 } as unknown as TradingRun;

  test('latestRunOf keeps the later entry on a createdAt tie and tolerates no runs', () => {
    const late = { ...base, id: 'late' } as TradingRun;
    expect(latestRunOf([])).toBeUndefined();
    // 同一毫秒的平局由**数组里靠后**那条赢,与谁先创建无关。
    expect(latestRunOf([base, late])?.id).toBe('late');
    expect(latestRunOf([late, base])?.id).toBe(base.id);
    expect(latestRunOf([{ ...base, id: 'old', createdAt: 1 }, { ...base, id: 'new', createdAt: 2 }])?.id).toBe('new');
  });

  test('lastActivityOf prefers the stop time, then the start time, then creation', () => {
    expect(lastActivityOf({ ...base, stoppedAt: 3, startedAt: 2 })).toBe(3);
    expect(lastActivityOf({ ...base, startedAt: 2 })).toBe(2);
    expect(lastActivityOf(base)).toBe(1);
  });
});
