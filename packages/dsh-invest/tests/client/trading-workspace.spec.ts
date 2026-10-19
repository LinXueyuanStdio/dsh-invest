import { describe, expect, test } from 'vitest';
import { findRun, findStrategy, listStrategies, resolveView } from '../../src/client/trading-workspace.ts';
import type { TradingState } from '../../src/client/trading-api.ts';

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
