/**
 * 交易动作的渐进披露：列表默认摘要、按 id/query 收窄、按分区读策略归因与策略依据。
 *
 * 用真的运行时(临时目录)而不是手搓对象:摘要行从真实存储/投影里取,
 * 形状与线上同一条路径。
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActionRegistry, type ActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerTradingActions } from '../../../src/host/trading/actions.ts';
import type { TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseStrategy,
  type Strategy,
} from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;
let registry: ActionRegistry;

/** 两条策略:一条带 2 个白名单标的,一条只带 1 个。 */
async function seed(): Promise<void> {
  let revision = (await runtime.strategies.read()).revision;
  for (const [id, name, slug, tickers] of [
    ['strat_a', 'Alpha', 'alpha', ['BTC/USDT', 'ETH/USDT']],
    ['strat_b', 'Beta', 'beta', ['SOL/USDT']],
  ] as const) {
    const parsed = parseStrategy({
      id, name, slug,
      riskRuleConfig: {
        limits: {
          ...DEFAULT_RISK_LIMITS,
          symbolAllowlist: tickers.map((ticker) => ({ venue: 'binance', ticker, market: 'spot' })),
        },
      },
    });
    if (!parsed.ok) throw new Error(parsed.message);
    const created = await runtime.strategies.create(parsed.value satisfies Strategy, revision);
    revision = created.revision;
  }
}

/** 投影里一个带 3 个持仓的账户。 */
function projectionOf() {
  return [{
    executorSessionId: 'es_1',
    strategyId: 'strat_a',
    createdAt: 900,
    accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', mode: 'paper', venue: 'binance', equity: '110', initialCash: 100 }],
    positions: [0, 1, 2].map((index) => ({
      accountId: 'a1',
      instrument: { venue: 'binance', ticker: `T${index}/USDT`, market: 'spot' },
      qty: '1', avg: '100', mark: '110', notional: '110',
    })),
    fills: [{
      accountId: 'a1',
      instrument: { venue: 'binance', ticker: 'BTC/USDT', market: 'spot' },
      side: 'buy' as const, qty: '1', price: '100', fee: '0', time: 950,
    }],
  }];
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-trading-actions-'));
  runtime = createTestRuntime({
    root,
    now: () => 1000,
    paperMarkets: () => [
      { venue: 'binance', marketType: 'spot' },
      { venue: 'tencent', marketType: 'stock' },
    ],
    executorSessions: async () => projectionOf(),
    marks: async () => Array.from({ length: 50 }, (_, index) => ({ at: 1000 + index * 1000, price: 100 + index })),
  });
  await seed();
  registry = createActionRegistry();
  registerTradingActions(registry, () => runtime);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it('通过执行器目录查询内置与插件风控规则、对账差异处理策略', async () => {
  runtime.riskRules.register({
    id: 'review', version: '1', label: 'Review', description: 'Check orders',
    evaluate: () => ({ decision: 'ask', code: 'review', detail: 'Check orders' }),
  });
  expect(await registry.get('executor.list_risk_rules')!.run({})).toEqual(expect.arrayContaining([
    expect.objectContaining({ riskRuleId: 'human-approval', builtin: true }),
    expect.objectContaining({ riskRuleId: 'full-access', builtin: true }),
    { riskRuleId: 'review', version: '1', label: 'Review', description: 'Check orders' },
  ]));
  expect(await registry.get('executor.list_reconcile_policies')!.run({})).toEqual(expect.arrayContaining(
    ['record', 'auto-review', 'halt'].map(reconcilePolicyId => expect.objectContaining({ reconcilePolicyId, builtin: true })),
  ));
});

it('在临时工作区管理策略及其关联文件', async () => {
  const target = { strategyId: 'strat_b' };
  const run = (name: string, args = {}) => registry.get(name)!.run(args, { sessionId: 'agent-1' });
  await run('strategy.update', { ...target, name: 'New title' });
  await run('strategy.attach', target);
  await run('strategy.document.set', { ...target, markdown: '# Test' });
  await run('strategy.signal.remove', target);
  await run('strategy.detach', target);
  expect(await run('strategy.remove', target)).toHaveProperty('revision');
});

it('用本地探测替身创建、更新、检查和删除测试账户', async () => {
  const actions = createActionRegistry();
  registerTradingActions(actions, () => runtime, { fetchImpl: async () => Response.json({ ip: '192.0.2.1' }) });
  const run = (name: string, args = {}) => actions.get(name)!.run(args);
  runtime.executors.register({
    ...runtime.executors.list()[0]!, id: 'testnet:demo:spot', mode: 'testnet', modes: ['testnet'],
    probe: async () => ({ state: 'connected' }),
  });
  await run('network.egress_ip');
  const target = { accountId: 'acct_sample' };
  await run('account.create', { ...target, label: 'test', mode: 'testnet', executorId: 'testnet:demo:spot' });
  await run('account.update', { ...target, label: 'updated' });
  expect(await run('account.test', target)).toMatchObject({ ok: true });
  await run('account.remove', target);
});

describe('strategy.list', () => {
  it('默认只给摘要:不展开风控配置与白名单', async () => {
    const result = await registry.get('strategy.list')!.run({}) as {
      items: Array<Record<string, unknown>>; total: number; revision: number;
    };
    expect(result.total).toBe(2);
    expect(result.items[0]).toMatchObject({ strategyId: 'strat_a', slug: 'alpha', instrumentCount: 2 });
    expect(result.items[0]).not.toHaveProperty('riskRuleConfig');
    expect(result.items[0]).not.toHaveProperty('riskRuleId');
  });

  it('query 收窄，cursor 分页，按标识读取完整策略', async () => {
    const byQuery = await registry.get('strategy.list')!.run({ query: 'ALPHA' }) as {
      items: Array<Record<string, unknown>>;
    };
    expect(byQuery.items.map((one) => one['strategyId'])).toEqual(['strat_a']);

    const page = await registry.get('strategy.list')!.run({ limit: 1 }) as { nextCursor: string };
    expect(await registry.get('strategy.list')!.run({ cursor: page.nextCursor })).toMatchObject({
      items: [{ strategyId: 'strat_b' }],
    });
    const full = await registry.get('strategy.status')!.run({ strategyId: 'strat_a' });
    expect(full).toHaveProperty('sections.definition.riskRuleConfig');
  });
});

describe('executor.list', () => {
  it('默认只给摘要;executorId 命中才回完整字段(含费用/手数)', async () => {
    const list = await registry.get('executor.list')!.run({}) as {
      items: Array<Record<string, unknown>>; total: number;
    };
    expect(list.total).toBeGreaterThan(0);
    expect(list.items[0]).toMatchObject({ executorId: expect.any(String), modes: expect.any(Array) });
    expect(list.items[0]).not.toHaveProperty('orderEntryTypes');
    expect(list.items[0]).not.toHaveProperty('fees');

    const one = await registry.get('executor.list')!.run({ executorId: 'paper:binance:spot' }) as {
      items: Array<Record<string, unknown>>;
    };
    expect(one.items[0]).toMatchObject({
      executorId: 'paper:binance:spot', orderTypes: expect.any(Array), orderEntryTypes: expect.any(Array),
    });

    const filtered = await registry.get('executor.list')!.run({ query: 'tencent' }) as {
      items: Array<Record<string, unknown>>; total: number;
    };
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]?.['executorId']).toContain('tencent');
  });
});

describe('strategy.status', () => {
  it('更新行情市场后，改名保留绑定，移除源同时清理绑定', async () => {
    const target = { strategyId: 'strat_a' };
    const sourceMarkets = [{ sourceId: 'binance', market: 'linear-usdt' }];
    const update = registry.get('strategy.update')!;
    await update.run({ ...target, sourceIds: ['binance', 'other'], sourceMarkets });
    await update.run({ ...target, name: 'Alpha revised' });
    expect(await registry.get('strategy.status')!.run(target)).toMatchObject({
      sections: { definition: { sourceIds: ['binance', 'other'], sourceMarkets } },
    });
    await update.run({ ...target, sourceIds: ['other'] });
    const item = (await runtime.strategies.read()).items.find((row) => row.id === target.strategyId);
    expect(item?.sourceIds).toEqual(['other']);
    expect(item?.sourceMarkets).toBeUndefined();
  });

  it('直接使用创建返回的标识，仅读策略定义时不加载账户', async () => {
    const snapshot = vi.spyOn(runtime, 'portfolioViews');
    const result = await registry.get('strategy.create')!.run({ name: 'Charlie', slug: 'charlie', strategyId: 'strat_c' }, { sessionId: 'agent' }) as { strategyId: string; revision: number };
    expect(result.strategyId).toBe('strat_c');
    expect(await registry.get('strategy.status')!.run({ strategyId: result.strategyId })).toMatchObject({
      strategyId: 'strat_c', revision: result.revision, sections: { definition: { name: 'Charlie', agentSessionId: 'agent' } },
    });
    expect(snapshot).not.toHaveBeenCalled();
  });

  it('一次投影读取策略成交归因，返回结构化标的、敞口与盈亏', async () => {
    const snapshot = vi.spyOn(runtime, 'portfolioViews');
    const read = registry.get('strategy.status')!;
    expect(await read.run({ strategyId: 'strat_a', sections: ['positions', 'exposure', 'performance'] })).toMatchObject({
      strategyId: 'strat_a', sections: {
        positions: [{ instrument: { venue: 'binance', ticker: 'BTC/USDT', market: 'spot' }, qty: 1, weight: 1 }],
        exposure: { gross: 100, net: 100, estimated: true }, performance: { totalPnl: 0, estimated: true },
      },
    });
    expect(snapshot).toHaveBeenCalledTimes(1);
    await expect(read.run({ strategyId: 'missing' })).rejects.toMatchObject({ code: 'unknown-path' });
    await expect(read.run({ strategyId: 'strat_a', sections: ['strange'] })).rejects.toMatchObject({ code: 'bad-args' });
  });
});

describe('strategy.nav', () => {
  it('默认降采样到 30 点;detail:"full" 放大到 1000', async () => {
    const compact = await registry.get('strategy.nav')!.run({ strategyId: 'strat_a' }) as {
      points: unknown[]; maxPoints: number;
    };
    expect(compact.maxPoints).toBe(30);
    expect(compact.points.length).toBeLessThanOrEqual(30);
    expect(compact.points.length).toBeGreaterThan(0);

    const full = await registry.get('strategy.nav')!.run({ strategyId: 'strat_a', detail: 'full' }) as {
      points: unknown[]; maxPoints: number;
    };
    expect(full.maxPoints).toBe(1000);
    expect(full.points.length).toBeGreaterThan(30);
  });
});

describe('策略文件动作', () => {
  it('document.get 返回正文、路径与大小', async () => {
    const result = await registry.get('strategy.document.get')!.run({ strategyId: 'strat_a' }) as {
      path: string; absolutePath: string; bytes: number; lines: number; markdown?: unknown;
    };
    expect(result.path).toBe('strategies/alpha/strategy.md');
    expect(result.absolutePath).toBe(resolve(root, 'strategies/alpha/strategy.md'));
    expect(result.bytes).toBeGreaterThan(0);
    expect(result.lines).toBeGreaterThan(0);
    expect(Buffer.byteLength(result.markdown as string)).toBe(result.bytes);
  });

  it('signal.get 未配置时只给 configured:false;写入后给路径与配置', async () => {
    const before = await registry.get('strategy.signal.get')!.run({ strategyId: 'strat_a' });
    expect(before).toEqual({ strategyId: 'strat_a', configured: false });

    const written = await registry.get('strategy.signal.set')!.run({
      strategyId: 'strat_a', script: 'plot(close)', timeframe: '5', plotId: 'signal',
    }) as { path: string; absolutePath: string; chars: number };
    expect(written).toMatchObject({
      path: 'strategies/alpha/signal.pine',
      absolutePath: resolve(root, 'strategies/alpha/signal.pine'),
    });
    expect(written.chars).toBeGreaterThan(0);

    const after = await registry.get('strategy.signal.get')!.run({ strategyId: 'strat_a' }) as {
      configured: boolean; path: string; absolutePath: string; config: unknown; script?: unknown;
    };
    expect(after).toMatchObject({
      configured: true,
      path: 'strategies/alpha/signal.pine',
      absolutePath: resolve(root, 'strategies/alpha/signal.pine'),
      config: { timeframe: '5m', plotId: 'signal' },
    });
    expect(after.script).toBeUndefined();
  });

  it('files 带目录绝对路径', async () => {
    const files = await registry.get('strategy.files')!.run({ strategyId: 'strat_a' }) as {
      path: string; absolutePath?: string;
    };
    expect(files.path).toBe('strategies/alpha');
    expect(files.absolutePath).toBe(resolve(root, 'strategies/alpha'));
  });
});
