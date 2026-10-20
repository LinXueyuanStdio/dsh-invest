import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { summarizeRun } from '../../../src/host/trading/run-summaries.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parsePortfolio,
  type OrderIntent,
  type TradingRun,
} from '../../../src/shared/trading/index.ts';

let root = '';
let clock = 1000;
let runtime: TradingRuntime;

beforeEach(async () => {
  clock = 1000;
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-run-summaries-'));
  runtime = createTradingRuntime({ root, now: () => clock });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function seed(): Promise<void> {
  const parsedAccount = parseAccount({
    id: 'a1', label: 'paper', executorId: 'paper', mode: 'paper', balance: 1000,
    limits: {
      ...DEFAULT_RISK_LIMITS,
      maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000,
      symbolAllowlist: ['BTC/USDT'],
    },
  });
  if (!parsedAccount.ok) throw new Error(parsedAccount.message);
  await runtime.accounts.create(parsedAccount.value, 0);
  const parsedPortfolio = parsePortfolio({ id: 'pf1', name: '主组合', slug: 'main', accountIds: ['a1'], activeAccountId: 'a1' });
  if (!parsedPortfolio.ok) throw new Error(parsedPortfolio.message);
  await runtime.portfolios.create(parsedPortfolio.value, 0);
}

async function startedRun(): Promise<TradingRun> {
  await seed();
  const run = await runtime.createRun({ portfolioId: 'pf1', accountId: 'a1', name: '主策略', slug: 'main-run' });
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
    id: 'r1', slug: 'r1', name: 'R', portfolioId: 'pf1', accountId: 'a1',
    executionMode: 'paper', sessionId: '', status: 'running', riskMode: 'autonomous',
    riskPolicies: [], createdAt: 1000, ...overrides,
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
    const reportPath = join(root, 'runs', 'main', 'main-run', 'result.json');
    const report = JSON.parse(await readFile(reportPath, 'utf8')) as { metrics: Record<string, unknown> };
    // paper 不收手续费；写一个非零值证明读的是 result.json 的 metrics，不是重算。
    await writeFile(reportPath, `${JSON.stringify({ ...report, metrics: { ...report.metrics, fees: 0.25 } })}\n`);

    const summaries = await runtime.summarizeRuns([run.id]);
    expect(summaries[run.id]).toMatchObject({ pnl: 60, pnlPct: 6, fees: 0.25, orders: 1, trades: 1 });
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
});

describe('summarizeRun', () => {
  it('represents missing metrics as zero and falls back to createdAt', () => {
    expect(summarizeRun({ run: runOf(), result: undefined, transactions: [], now: 3000 }))
      .toEqual({ runId: 'r1', pnl: 0, pnlPct: 0, orders: 0, trades: 0, fees: 0, durationMs: 2000 });
    expect(summarizeRun({ run: runOf(), result: 'nope', transactions: [], now: 3000 }).pnl).toBe(0);
    expect(summarizeRun({ run: runOf(), result: { metrics: [] }, transactions: [], now: 3000 }).fees).toBe(0);
    expect(summarizeRun({
      run: runOf(),
      result: { metrics: { pnl: 'x', returnPct: Number.NaN, fees: Number.POSITIVE_INFINITY } },
      transactions: [],
      now: 3000,
    })).toMatchObject({ pnl: 0, pnlPct: 0, fees: 0 });
    expect(summarizeRun({
      run: runOf({ createdAt: Number.NaN }), result: undefined, transactions: [], now: 3000,
    }).durationMs).toBe(0);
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
