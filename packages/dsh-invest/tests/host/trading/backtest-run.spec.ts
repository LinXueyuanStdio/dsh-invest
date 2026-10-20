/**
 * 回测落 Run:一次回测生成一条 `kind: 'backtest'` 的 Run,结果写进 `result.json`。
 *
 * 这里同时钉三件事:
 * 1. schema 对缺省的 `kind` 仍解析成 `live`(旧数据继续有效);
 * 2. runtime 的 `createBacktestRun` 不启动 Run、不经过执行器,只落盘;
 * 3. 路由的输入校验与状态码,以及 slug-taken 这类 409。
 *
 * @module tests/host/trading/backtest-run
 */

import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBacktestEngineRegistry, createBuiltinBacktestEngine } from '../../../src/host/backtest/engines.ts';
import { handleTradingRoute } from '../../../src/host/trading/routes.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import type { BacktestRunResult } from '../../../src/shared/backtest/engines.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parsePortfolio,
  parseRun,
} from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

const BARS = [
  { time: 1, open: 100, high: 110, low: 90, close: 105 },
  { time: 2, open: 105, high: 115, low: 100, close: 110 },
];

const RESULT: BacktestRunResult = {
  engineId: 'builtin:simple',
  initialCash: 10_000,
  finalEquity: 10_967.05,
  pnl: 967.05,
  pnlPct: 9.6705,
  maxDrawdownPct: 1.23,
  trades: [
    { side: 'buy', time: 1, price: 100.05, qty: 99.85, fee: 1 },
    { side: 'sell', time: 2, price: 109.94, qty: 99.85, fee: 1 },
  ],
  cost: { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 },
};

const RUN_BODY = {
  portfolioId: 'p1',
  accountId: 'a1',
  name: 'Backtest run',
  sources: ['BINANCE'],
  bars: BARS,
  initialCash: 10_000,
};

interface CallResult {
  status: number;
  body: any;
}

/** 与 routes.spec 同形的最小 req/res 替身。 */
async function call(route: string, options: {
  method?: string;
  body?: unknown;
  rawBody?: string;
  runtime?: TradingRuntime;
  backtestEngines?: import('../../../src/host/backtest/engines.ts').BacktestEngineRegistry;
} = {}): Promise<CallResult> {
  const req = {
    method: options.method ?? 'GET',
    url: route,
    _events: new Map<string, (...args: unknown[]) => void>(),
    on(this: { _events: Map<string, (...args: unknown[]) => void> }, event: string, listener: (...args: unknown[]) => void) {
      this._events.set(event, listener);
    },
    destroy() {},
  };
  let status = 0;
  let text = '';
  const res = {
    statusCode: 0,
    setHeader() {},
    end(body?: string) { status = res.statusCode; text = body ?? ''; },
  };
  const promise = handleTradingRoute(req as never, res as never, route, options.runtime ?? runtime, {
    ...(options.backtestEngines === undefined ? {} : { backtestEngines: options.backtestEngines }),
  });
  if (options.rawBody !== undefined || options.body !== undefined) {
    req._events.get('data')?.(new TextEncoder().encode(options.rawBody ?? JSON.stringify(options.body)));
    req._events.get('end')?.();
  }
  await promise;
  return { status: res.statusCode, body: text === '' ? undefined : JSON.parse(text) };
}

/** 一个已接入 portfolio 的 paper 账户。 */
async function seed(): Promise<void> {
  const account = parseAccount({
    id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', balance: 10_000,
    limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.createAccount(account.value, 0);
  const portfolio = parsePortfolio({ id: 'p1', name: 'Main', slug: 'main', accountIds: ['a1'] });
  if (!portfolio.ok) throw new Error(portfolio.message);
  await runtime.createPortfolio(portfolio.value, 0);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-backtest-run-'));
  runtime = createTradingRuntime({ root, now: () => 1000 });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('backtest runs', () => {
  it('parses a missing kind as live and keeps an explicit backtest kind', () => {
    const base = {
      id: 'r1', slug: 'main-run', name: 'Main', portfolioId: 'p1', accountId: 'a1',
      executionMode: 'paper', riskMode: 'autonomous',
    };
    const legacy = parseRun(base);
    expect(legacy.ok && legacy.value.kind).toBe('live');
    const backtest = parseRun({ ...base, kind: 'backtest' });
    expect(backtest.ok && backtest.value.kind).toBe('backtest');
    const unknown = parseRun({ ...base, kind: 'paperish' });
    expect(unknown.ok && unknown.value.kind).toBe('live');
  });

  it('creates a stopped backtest run and persists the result and checkpoint', async () => {
    await seed();
    const { run, result } = await runtime.createBacktestRun({
      portfolioId: 'p1', accountId: 'a1', name: 'Backtest run', dataProviderId: 'BINANCE', bars: BARS, result: RESULT,
    });
    expect(result).toEqual(RESULT);
    expect(run).toMatchObject({ kind: 'backtest', status: 'stopped', accountId: 'a1', portfolioId: 'p1' });
    expect(run.startedAt).toBeUndefined();
    expect(runtime.status(run.id).kind).toBe('backtest');

    const report = await runtime.readSnapshot(run.id, 'result.json') as Record<string, any>;
    expect(report).toMatchObject({
      kind: 'backtest', engineId: 'builtin:simple',
      data: { providerId: 'BINANCE', from: 1, to: 2 },
      metrics: {
        startingEquity: 10_000, equity: 10_967.05, pnl: 967.05,
        returnPct: 9.6705, maxDrawdownPct: 1.23, trades: 2, orders: 2, fees: 2,
      },
    });
    const checkpoint = await runtime.readSnapshot(run.id, 'checkpoint.json') as Record<string, any>;
    expect(checkpoint).toMatchObject({ kind: 'backtest', status: 'stopped' });
    // 4 条交易记录(intent/fill ×2)已经写进 journal,checkpoint/result 必须报真 seq。
    expect(report.lastTransactionSeq).toBe(4);
    expect(checkpoint.lastSeq).toMatchObject({ transactions: 4, audit: 1 });

    /*
     * journal 里必须有和 result.trades 一一对应的 intent/fill:Run 页的 Trades/History
     * 页签、策略列表与详情的成交数都读 transactions,只写聚合 metrics 会让它们显示 0。
     */
    const transactions = await runtime.readJournal(run.id, 'transactions');
    expect(transactions.records.map((record) => record.type)).toEqual(['intent', 'fill', 'intent', 'fill']);
    const intents = transactions.records.filter((record) => record.type === 'intent').map((record) => record['intent'] as Record<string, unknown>);
    const fills = transactions.records.filter((record) => record.type === 'fill').map((record) => record['fill'] as Record<string, unknown>);
    expect(intents.map((intent) => intent['clientOrderId'])).toEqual(['bt_1', 'bt_2']);
    expect(fills.map((fill) => fill['clientOrderId'])).toEqual(['bt_1', 'bt_2']);
    expect(fills[0]).toMatchObject({
      side: RESULT.trades[0]!.side, qty: RESULT.trades[0]!.qty, price: RESULT.trades[0]!.price,
      feeNotional: RESULT.trades[0]!.fee, at: RESULT.trades[0]!.time,
    });
    // 引擎结果没有 symbol/notional:宁可缺字段,也不编一个标的或金额出来。
    expect(fills[0]).not.toHaveProperty('instrumentId');
    expect(fills[0]).not.toHaveProperty('notional');

    // 列表/详情读的聚合与 Run 页读的 metrics 必须给出同一批成交数。
    const summaries = await runtime.summarizeRuns([run.id]);
    expect(summaries[run.id]).toMatchObject({ orders: 2, trades: 2, pnl: 967.05 });
    // 回测成交不是账户事实:账户聚合仍从 10,000 起算。
    await expect(runtime.accountSummary('a1')).resolves.toMatchObject({ equity: 10_000 });

    // 「不启动」是硬要求:没有 startedAt/run.started,也没有订单门。
    const audit = await runtime.readJournal(run.id, 'audit');
    expect(audit.records.map((record) => record.type)).toEqual(['run.created']);
    await expect(runtime.startRun(run.id)).rejects.toThrow('run-not-startable');
    await expect(runtime.placeOrder({
      runId: run.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', runId: run.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, basis: '', type: 'limit', limitPrice: 100 },
    })).resolves.toMatchObject({ ok: false, code: 'run-not-running' });

    const files = (await runtime.listRunFiles(run.id)).map((file) => file.name);
    expect(files).toContain('result.json');
    expect(files).toContain('checkpoint.json');
  });

  it('persists a backtest through the route under strategies/<slug>/runs/<run>', async () => {
    await seed();
    await runtime.createRun({ portfolioId: 'p1', accountId: 'a1', name: 'Live run' });
    const registry = createBacktestEngineRegistry();
    registry.register(createBuiltinBacktestEngine());

    const created = await call('/trading/backtest/runs', { method: 'POST', backtestEngines: registry, body: RUN_BODY });
    expect(created.status).toBe(200);
    expect(created.body.run).toMatchObject({ kind: 'backtest', status: 'stopped', slug: 'backtest-run' });
    expect(created.body.result).toMatchObject({ engineId: 'builtin:simple', initialCash: 10_000 });

    // 目录名用 portfolio.slug,不是 portfolioId(runtime 的路径约定)。
    const onDisk = JSON.parse(await readFile(join(root, 'strategies', 'main', 'runs', 'backtest-run', 'result.json'), 'utf8')) as Record<string, any>;
    expect(onDisk.runId).toBe(created.body.run.id);
    expect(onDisk.metrics.pnl).toBeCloseTo(967.05, 2);
    expect(onDisk.metrics.trades).toBe(2);
    expect(onDisk.metrics.orders).toBe(2);
    expect(onDisk.lastTransactionSeq).toBe(4);

    // Run 页读的就是这条 report。
    const report = await call(`/trading/runs/${created.body.run.id}/report`);
    expect(report.status).toBe(200);
    expect(report.body.report.metrics.equity).toBeCloseTo(onDisk.metrics.equity, 6);

    // 页签/列表读同一份 journal:订单 2、成交 2,和 report.metrics.trades 对齐。
    const journal = await call(`/trading/runs/${created.body.run.id}/journal?kind=transactions&limit=50`);
    expect(journal.status).toBe(200);
    expect(journal.body.records.map((record: Record<string, unknown>) => record['type'])).toEqual(['intent', 'fill', 'intent', 'fill']);
    const summaries = await call(`/trading/runs/summaries?ids=${created.body.run.id}`);
    expect(summaries.status).toBe(200);
    expect(summaries.body.summaries[created.body.run.id]).toMatchObject({ orders: 2, trades: onDisk.metrics.trades });

    // 同名的第二回测撞 slug;这不影响第一条。
    await expect(call('/trading/backtest/runs', { method: 'POST', backtestEngines: registry, body: RUN_BODY }))
      .resolves.toMatchObject({ status: 409, body: { code: 'slug-taken' } });
  });

  it('keeps counts consistent above the 20-record journal window', async () => {
    await seed();
    const trades = Array.from({ length: 11 }, (_, index) => ({
      side: (index % 2 === 0 ? 'buy' : 'sell') as 'buy' | 'sell',
      time: index + 1,
      price: 100 + index,
      qty: 1,
      fee: 0.1,
    }));
    const created = await runtime.createBacktestRun({
      portfolioId: 'p1', accountId: 'a1', name: 'Many trades',
      bars: BARS, result: { ...RESULT, trades },
    });
    const report = await runtime.readSnapshot(created.run.id, 'result.json') as Record<string, any>;
    expect(report.metrics).toMatchObject({ trades: 11, orders: 11 });
    // 11 笔成交 = 22 条 journal 记录;窗口只取最近 20 条,总数必须来自 seq/metrics。
    expect(report.lastTransactionSeq).toBe(22);
    const transactions = await runtime.readJournal(created.run.id, 'transactions', 0, 20);
    expect(transactions.lastSeq).toBe(22);
    expect(transactions.records).toHaveLength(20);
    const checkpoint = await runtime.readSnapshot(created.run.id, 'checkpoint.json') as Record<string, any>;
    expect(checkpoint.lastSeq).toMatchObject({ transactions: 22, audit: 1 });
    const summaries = await runtime.summarizeRuns([created.run.id]);
    expect(summaries[created.run.id]).toMatchObject({ orders: 11, trades: 11 });
  });

  it('cleans up a half-written run directory and can retry the same slug', async () => {
    await seed();
    const dir = join(root, 'strategies', 'main', 'runs', 'backtest-run');
    // 把 README.md 预先占成目录:result 写完、写 README 时失败,模拟落盘中途出错。
    await mkdir(join(dir, 'README.md'), { recursive: true });
    await expect(runtime.createBacktestRun({
      portfolioId: 'p1', accountId: 'a1', name: 'Backtest run', bars: BARS, result: RESULT,
    })).rejects.toThrow();
    // 目录整体清掉,且 slug 已释放:同名重试不会读到上一轮的 transactions。
    expect(existsSync(dir)).toBe(false);
    const created = await runtime.createBacktestRun({
      portfolioId: 'p1', accountId: 'a1', name: 'Backtest run', bars: BARS, result: RESULT,
    });
    const transactions = await runtime.readJournal(created.run.id, 'transactions');
    expect(transactions.records).toHaveLength(4);
  });

  it('reserves a slug synchronously so concurrent backtests cannot collide', async () => {
    await seed();
    const create = () => runtime.createBacktestRun({ portfolioId: 'p1', accountId: 'a1', name: 'Same name', bars: BARS, result: RESULT });
    const settled = await Promise.allSettled([create(), create()]);
    const fulfilled = settled.filter((entry) => entry.status === 'fulfilled');
    const rejected = settled.filter((entry) => entry.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]!.reason)).toContain('slug-taken');
    expect(runtime.listRuns()).toHaveLength(1);

    // 失败路径必须释放预留,否则这个 slug 会被一次校验失败永久占住。
    await expect(runtime.createBacktestRun({ portfolioId: 'p1', accountId: 'missing', name: 'After failure', bars: BARS, result: RESULT })).rejects.toThrow('account-not-found');
    const created = await runtime.createBacktestRun({ portfolioId: 'p1', accountId: 'a1', name: 'After failure', bars: BARS, result: RESULT });
    expect(created.run.slug).toBe('after-failure');
    expect(runtime.listRuns()).toHaveLength(2);
  });

  it('rejects malformed body, coverage and ownership mistakes', async () => {
    await seed();
    const registry = createBacktestEngineRegistry();
    registry.register(createBuiltinBacktestEngine());
    const withEngine = { method: 'POST' as const, backtestEngines: registry };

    await expect(call('/trading/backtest/runs', { method: 'GET', backtestEngines: registry })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/backtest/runs', { method: 'POST' })).resolves.toMatchObject({ status: 503 });
    await expect(call('/trading/backtest/runs', { ...withEngine, rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/runs', { ...withEngine, body: [] })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/runs', { ...withEngine, body: { ...RUN_BODY, sources: [] } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/runs', { ...withEngine, body: { ...RUN_BODY, bars: BARS.slice(0, 1) } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/runs', { ...withEngine, body: { ...RUN_BODY, initialCash: 0 } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/runs', { ...withEngine, body: { ...RUN_BODY, sources: ['NASDAQ'] } })).resolves.toMatchObject({ status: 404, body: { code: 'engine-not-found' } });
    await expect(call('/trading/backtest/runs', { ...withEngine, body: { ...RUN_BODY, portfolioId: 'missing' } })).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/backtest/runs', { ...withEngine, body: { ...RUN_BODY, accountId: 'missing' } })).resolves.toMatchObject({ status: 404 });

    // 账户不属于这个 portfolio:400(bad request),而不是 500。
    const outsider = parseAccount({
      id: 'a2', label: 'Outsider', executorId: 'paper', mode: 'paper', balance: 10_000,
      limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] },
    });
    if (!outsider.ok) throw new Error(outsider.message);
    await runtime.createAccount(outsider.value, 1);
    await expect(call('/trading/backtest/runs', { ...withEngine, body: { ...RUN_BODY, accountId: 'a2' } }))
      .resolves.toMatchObject({ status: 400, body: { code: 'account-not-in-portfolio' } });
  });

  it('recovers a backtest run by kind and keeps an old checkpoint live', async () => {
    await seed();
    const created = await runtime.createBacktestRun({
      portfolioId: 'p1', accountId: 'a1', name: 'Backtest run', bars: BARS, result: RESULT,
    });
    // 手写一份没有 kind 的旧 checkpoint:旧数据必须解析成 live。
    await mkdir(join(root, 'strategies', 'main', 'runs', 'legacy'), { recursive: true });
    await writeFile(join(root, 'strategies', 'main', 'runs', 'legacy', 'checkpoint.json'), `${JSON.stringify({
      schemaVersion: 1, runId: 'run_legacy', slug: 'legacy', name: 'Legacy', portfolioId: 'p1',
      accountId: 'a1', executionMode: 'paper', sessionId: '', status: 'stopped', riskMode: 'autonomous',
      riskPolicies: [], createdAt: 500, lastSeq: {},
    }, null, 2)}\n`);

    const next = createTradingRuntime({ root, now: () => 2000 });
    await next.recover();
    expect(next.status(created.run.id)).toMatchObject({ kind: 'backtest', status: 'stopped' });
    expect(next.status('run_legacy')).toMatchObject({ kind: 'live', status: 'stopped' });
    // 回测成交不能重放出 paper 持仓:账户仍是 10,000 现金、零仓位。
    await expect(next.accountSummary('a1')).resolves.toMatchObject({ equity: 10_000, positionsValue: 0 });
  });
});
