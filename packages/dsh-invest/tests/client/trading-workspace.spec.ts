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
      { id: 'paper', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access',  createdAt: 1, updatedAt: 1 },
      // 这个账户从没被任何 Run 用过:它不属于任何策略的账户视图。
      { id: 'testnet', label: 'Testnet', executorId: 'binance', mode: 'testnet', limits: {}, defaultRiskRuleId: 'human-approval',  createdAt: 1, updatedAt: 1 },
    ],
  },
  strategies: {
    revision: 1,
    items: [
      { id: 'main', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 2 },
      { id: 'empty', slug: 'empty', name: 'Empty', createdAt: 1, updatedAt: 1 },
    ],
  },
  runs: [
    { id: 'r1', slug: 'r1', name: 'Run 1', strategyId: 'main', execution: { kind: 'paper', accounts: [{ accountId: 'paper', executorId: 'paper:binance:spot', initialCash: 1000 }] }, provenance: { providerId: 'binance' }, sessionId: '', status: 'running', riskRuleId: 'full-access',  createdAt: 3 },
    { id: 'lost', slug: 'lost', name: 'Lost', strategyId: 'gone', execution: { kind: 'paper', accounts: [{ accountId: 'paper', executorId: 'paper:binance:spot', initialCash: 1000 }] }, sessionId: '', status: 'created', riskRuleId: 'full-access',  createdAt: 2 },
  ],
} as unknown as TradingState;

const account = { executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access',  createdAt: 1, updatedAt: 1 };
const run = { slug: 'r', name: 'R', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, sessionId: '', riskRuleId: 'full-access' };
const rich = {
  accounts: { revision: 1, items: [
    { ...account, id: 'a1', label: 'A1' },
    { ...account, id: 'a2', label: 'A2' },
    { ...account, id: 'a3', label: 'A3' },
  ] },
  strategies: { revision: 1, items: [
    { id: 'p1', slug: 'p1', name: 'P1', createdAt: 1, updatedAt: 5 },
    { id: 'p2', slug: 'p2', name: 'P2', createdAt: 1, updatedAt: 0 },
    { id: 'p3', slug: 'p3', name: 'P3', sourceIds: ['okx'], createdAt: 1, updatedAt: 9 },
    { id: 'p4', slug: 'p4', name: 'P4', sourceIds: [], createdAt: 1, updatedAt: 1 },
  ] },
  runs: [
    { ...run, id: 'old', strategyId: 'p1', status: 'running', createdAt: 10, startedAt: 20, provenance: { providerId: 'bybit' } },
    { ...run, id: 'plain', strategyId: 'p1', status: 'stopped', createdAt: 25 },
    { ...run, id: 'new', strategyId: 'p1', status: 'paused', createdAt: 30, stoppedAt: 40 },
  ],
} as unknown as TradingState;

describe('trading workspace model', () => {
  test('projects strategies into strategies with accounts and runs', () => {
    const strategies = listStrategies(state);
    expect(strategies.map((item) => item.id)).toEqual(['main', 'empty']);
    // 账户不是策略的属性:只有 Run 用过的账户才出现在这个视图里。
    expect(strategies[0]?.accounts.map((item) => item.id)).toEqual(['paper']);
    expect(strategies[0]?.accounts.map((item) => item.id)).not.toContain('testnet');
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
    // 没有 Run 的策略是「待启动」,活动时间退回 Strategy 自己的 updatedAt。
    expect(p2?.status).toBe('created');
    expect(p2?.lastActivityAt).toBe(0);
  });

  test('declared sources win over the provenance of the strategy runs', () => {
    const [p1, , p3, p4] = listStrategies(rich);
    // 账户不携带数据源(18 §2.5):推导只看 Run 的 provenance。
    expect(p1?.dataProviderIds).toEqual(['bybit']);
    // 显式声明的 sourceIds 优先;空数组等于没声明,退回推导。
    expect(p3?.dataProviderIds).toEqual(['okx']);
    // p4 没有声明、也没有带 provenance 的 Run:没有数据源就是空,不从账户借一个。
    expect(p4?.dataProviderIds).toEqual([]);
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
  const base = { ...run, strategyId: 'p1', status: 'running', createdAt: 1 } as unknown as TradingRun;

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
