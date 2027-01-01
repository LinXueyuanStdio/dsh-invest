/**
 * 交易动作的渐进披露：列表默认摘要、按 id/query 收窄、文档动作只回路径。
 *
 * 用真的运行时(临时目录)而不是手搓对象:摘要行从真实存储/投影里取,
 * 形状与线上同一条路径。
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

describe('strategy.list', () => {
  it('默认只给摘要:不展开风控配置与白名单', async () => {
    const result = await registry.get('strategy.list')!.run({}) as {
      items: Array<Record<string, unknown>>; total: number; revision: number;
    };
    expect(result.total).toBe(2);
    expect(result.items[0]).toMatchObject({ id: 'strat_a', slug: 'alpha', symbolCount: 2 });
    expect(result.items[0]).not.toHaveProperty('riskRuleConfig');
    expect(result.items[0]).not.toHaveProperty('riskRuleId');
  });

  it('query 收窄,detail:"full" 才回完整策略', async () => {
    const byQuery = await registry.get('strategy.list')!.run({ query: 'ALPHA' }) as {
      items: Array<Record<string, unknown>>;
    };
    expect(byQuery.items.map((one) => one['id'])).toEqual(['strat_a']);

    const full = await registry.get('strategy.list')!.run({ detail: 'full' }) as {
      items: Array<Record<string, unknown>>;
    };
    expect(full.items[0]).toHaveProperty('riskRuleConfig');
  });
});

describe('executor.list', () => {
  it('默认只给摘要;id 命中才回完整字段(含费用/手数)', async () => {
    const list = await registry.get('executor.list')!.run({}) as {
      executors: Array<Record<string, unknown>>; total: number;
    };
    expect(list.total).toBeGreaterThan(0);
    expect(list.executors[0]).toMatchObject({ id: expect.any(String), modes: expect.any(Array) });
    expect(list.executors[0]).not.toHaveProperty('orderEntryTypes');
    expect(list.executors[0]).not.toHaveProperty('fees');

    const one = await registry.get('executor.list')!.run({ id: 'paper:binance:spot' }) as {
      executors: Array<Record<string, unknown>>;
    };
    expect(one.executors[0]).toMatchObject({
      id: 'paper:binance:spot', orderTypes: expect.any(Array), orderEntryTypes: expect.any(Array),
    });

    const filtered = await registry.get('executor.list')!.run({ query: 'tencent' }) as {
      executors: Array<Record<string, unknown>>; total: number;
    };
    expect(filtered.total).toBe(1);
    expect(filtered.executors[0]?.['id']).toContain('tencent');
  });
});

describe('data.portfolio', () => {
  const portfolioId = 'strat:strat_a';

  it('默认摘要，只在 full 详情或单个组合中展开持仓', async () => {
    const compact = await registry.get('data.portfolio.list')!.run({}) as {
      portfolios: Array<Record<string, unknown>>;
    };
    const slice = compact.portfolios.find(one => one.portfolioId === portfolioId);
    expect(slice).toMatchObject({ label: 'Alpha', positionCount: 1, unrealizedPnl: expect.any(Number) });
    expect(slice).not.toHaveProperty('positions');
    const full = await registry.get('data.portfolio.list')!.run({ detail: 'full' }) as {
      portfolios: Array<Record<string, unknown>>;
    };
    const fullSlice = full.portfolios.find(one => one.portfolioId === portfolioId);
    expect(fullSlice).toHaveProperty('positions.length', 1);
    expect(await registry.get('data.portfolio.status')!.run({ portfolioId })).toEqual(fullSlice);
  });

  it('敞口和盈亏按同一切片返回，未找到的切片返回明确失败码', async () => {
    const exposure = await registry.get('data.portfolio.exposure')!.run({ portfolioId });
    expect(exposure).toMatchObject({
      portfolioId, exposure: { net: 100, gross: 100 }, positions: [{ symbol: { ticker: 'BTC/USDT' }, weight: 1 }],
    });
    expect(await registry.get('data.portfolio.performance')!.run({ portfolioId })).toMatchObject({
      portfolioId, scope: { kind: 'strategy' }, realizedPnl: 0, unrealizedPnl: 0, totalPnl: 0,
    });
    await expect(registry.get('data.portfolio.status')!.run({ portfolioId: 'strat:missing' })).rejects.toMatchObject({ code: 'unknown-path' });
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
      strategyId: 'strat_a', script: 'plot(close)', timeframe: '5', plot: 'signal',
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
      config: { timeframe: '5m', plot: 'signal' },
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
