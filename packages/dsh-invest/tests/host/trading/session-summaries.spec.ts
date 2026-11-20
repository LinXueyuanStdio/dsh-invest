import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import {
  isPerRunReadFailure,
  readRunSummary,
  summarizeRun,
  type RunSummarySource,
} from '../../../src/host/trading/run-summaries.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parseStrategy,
  type OrderIntent,
  type TradingRun,
} from '../../../src/shared/trading/index.ts';

let root = '';
let clock = 1000;
let runtime: TradingRuntime;

beforeEach(async () => {
  clock = 1000;
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-run-summaries-'));
  runtime = createTestRuntime({ root, now: () => clock, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function seed(): Promise<void> {
  const parsedAccount = parseAccount({
    id: 'a1', label: 'paper', executorId: 'paper:binance:spot', mode: 'paper', balance: 1000,
    limits: {
      ...DEFAULT_RISK_LIMITS,
      maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000,
      symbolAllowlist: ['BTC/USDT'],
    },
  });
  if (!parsedAccount.ok) throw new Error(parsedAccount.message);
  await runtime.accounts.create(parsedAccount.value, 0);
  // 第二个账户只用来建第二格 Run：同一账户同时只能有一个未停止的 Run。
  const secondAccount = parseAccount({
    id: 'a2', label: 'paper-2', executorId: 'paper:binance:spot', mode: 'paper', balance: 1000,
    limits: {
      ...DEFAULT_RISK_LIMITS,
      maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000,
      symbolAllowlist: ['BTC/USDT'],
    },
  });
  if (!secondAccount.ok) throw new Error(secondAccount.message);
  await runtime.accounts.create(secondAccount.value, 1);
  const parsedStrategy = parseStrategy({
    id: 'pf1', name: '主组合', slug: 'main',
    riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } },
  });
  if (!parsedStrategy.ok) throw new Error(parsedStrategy.message);
  await runtime.strategies.create(parsedStrategy.value, 0);
}

async function startedRun(): Promise<TradingRun> {
  await seed();
  const run = await runtime.createRun({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: '主策略', slug: 'main-run' });
  await runtime.startRun(run.id);
  return run;
}

function intentOf(runId: string): OrderIntent {
  return {
    clientOrderId: 'c1', runId, accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: '',
  };
}

function runOf(overrides: Partial<TradingRun> = {}): TradingRun {
  return {
    id: 'r1', slug: 'r1', name: 'R', strategyId: 'pf1',
    execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, sessionId: '', status: 'running', riskRuleId: 'full-access',
     createdAt: 1000, ...overrides,
  };
}

describe('run summaries', () => {
  it('summarizes result metrics and journal counts', async () => {
    const run = await startedRun();
    await runtime.placeOrder({ runId: run.id, approval: 'allowed-once', intent: intentOf(run.id) });
    clock = 2500;
    const summaries = await runtime.summarizeRuns([run.id]);
    expect(summaries[run.id]).toEqual({
      runId: run.id, pnl: 0, pnlPct: 0, orders: 1, trades: 1, fees: 0, durationMs: 1500,
    });
  });

  it('reads pnl, pnlPct and fees from result.json', async () => {
    const run = await startedRun();
    await runtime.placeOrder({ runId: run.id, approval: 'allowed-once', intent: intentOf(run.id) });
    await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 66000, at: clock });
    const reportPath = join(root, 'strategies', 'main', 'runs', 'main-run', 'result.json');
    const report = JSON.parse(await readFile(reportPath, 'utf8')) as { metrics: Record<string, unknown> };
    // 写一个非零 fees 证明读的是 result.json 的 metrics，不是重算。
    await writeFile(reportPath, `${JSON.stringify({ ...report, metrics: { ...report.metrics, fees: 0.25 } })}\n`);

    const summaries = await runtime.summarizeRuns([run.id]);
    // 账本归执行器时，`observePrice` 不再改它的估值，所以 PnL 保持 0。
    expect(summaries[run.id]).toMatchObject({ pnl: 0, pnlPct: 0, fees: 0.25, orders: 1, trades: 1 });
  });

  it('freezes duration at stoppedAt and leaves unknown runs out', async () => {
    const run = await startedRun();
    clock = 4000;
    await runtime.stopRun(run.id);
    clock = 9000;
    const summaries = await runtime.summarizeRuns(['missing', run.id]);
    expect(Object.keys(summaries)).toEqual([run.id]);
    expect(summaries[run.id]?.durationMs).toBe(3000);
  });

  it('drops only the run whose result.json is corrupt', async () => {
    const good = await startedRun();
    const bad = await runtime.createRun({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a2', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: '坏结果', slug: 'bad-result' });
    await writeFile(join(root, 'strategies', 'main', 'runs', 'bad-result', 'result.json'), '{');

    const summaries = await runtime.summarizeRuns([good.id, bad.id]);
    expect(Object.keys(summaries)).toEqual([good.id]);
    expect(summaries[bad.id]).toBeUndefined();
  });
});

describe('summarizeRun', () => {
  it('represents missing metrics as zero and reports zero duration before start', () => {
    expect(summarizeRun({ run: runOf(), result: undefined, transactions: [], now: 3000 }))
      .toEqual({ runId: 'r1', pnl: 0, pnlPct: 0, orders: 0, trades: 0, fees: 0, durationMs: 0 });
    expect(summarizeRun({
      run: runOf({ startedAt: Number.NaN }), result: undefined, transactions: [], now: 3000,
    }).durationMs).toBe(0);
    expect(summarizeRun({ run: runOf(), result: 'nope', transactions: [], now: 3000 }).pnl).toBe(0);
    expect(summarizeRun({ run: runOf(), result: { metrics: [] }, transactions: [], now: 3000 }).fees).toBe(0);
    expect(summarizeRun({
      run: runOf(),
      result: { metrics: { pnl: 'x', returnPct: Number.NaN, fees: Number.POSITIVE_INFINITY } },
      transactions: [],
      now: 3000,
    })).toMatchObject({ pnl: 0, pnlPct: 0, fees: 0 });
  });

  it('measures duration from startedAt and freezes it at stoppedAt', () => {
    expect(summarizeRun({ run: runOf({ startedAt: 1000 }), result: undefined, transactions: [], now: 4000 }).durationMs)
      .toBe(3000);
    expect(summarizeRun({
      run: runOf({ startedAt: 1000, stoppedAt: 2500 }), result: undefined, transactions: [], now: 9000,
    }).durationMs).toBe(1500);
  });

  it('counts only intent and fill records and clamps a reversed window', () => {
    const summary = summarizeRun({
      run: runOf({ startedAt: 2000, stoppedAt: 1500 }),
      result: { metrics: { pnl: -5, returnPct: -0.5, fees: 1 } },
      transactions: [
        { type: 'intent' }, { type: 'fill' }, { type: 'intent' },
        { type: 'order-unknown' }, { type: 'order-resolved' }, { type: 1 }, {},
      ],
      now: 9000,
    });
    expect(summary).toEqual({ runId: 'r1', pnl: -5, pnlPct: -0.5, orders: 2, trades: 1, fees: 1, durationMs: 0 });
  });
});

describe('readRunSummary', () => {
  function source(overrides: Partial<RunSummarySource> = {}): RunSummarySource {
    return {
      run: runOf({ startedAt: 1000 }),
      now: 4000,
      readResult: async () => ({ metrics: { pnl: 1, returnPct: 0.1, fees: 0 } }),
      readTransactions: async () => [{ type: 'fill' }],
      ...overrides,
    };
  }

  it('reads a healthy run through the IO port', async () => {
    await expect(readRunSummary(source())).resolves.toMatchObject({ pnl: 1, trades: 1, durationMs: 3000 });
  });

  it('omits a run whose data is unreadable', async () => {
    await expect(readRunSummary(source({
      readResult: async () => { throw new SyntaxError('bad json'); },
    }))).resolves.toBeUndefined();
    await expect(readRunSummary(source({
      readTransactions: async () => { throw new Error('journal corrupt at line 2'); },
    }))).resolves.toBeUndefined();
    await expect(readRunSummary(source({
      readResult: async () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); },
    }))).resolves.toBeUndefined();
  });

  it('rethrows programmer errors instead of hiding them', async () => {
    await expect(readRunSummary(source({
      readResult: async () => { throw new TypeError('boom'); },
    }))).rejects.toThrow('boom');
  });

  it('classifies only data/IO failures as per-run', () => {
    expect(isPerRunReadFailure(new SyntaxError('bad'))).toBe(true);
    expect(isPerRunReadFailure(new Error('journal corrupt at line 3'))).toBe(true);
    expect(isPerRunReadFailure(Object.assign(new Error('EISDIR'), { code: 'EISDIR' }))).toBe(true);
    expect(isPerRunReadFailure(new TypeError('bug'))).toBe(false);
    expect(isPerRunReadFailure('boom')).toBe(false);
    expect(isPerRunReadFailure(null)).toBe(false);
  });
});
