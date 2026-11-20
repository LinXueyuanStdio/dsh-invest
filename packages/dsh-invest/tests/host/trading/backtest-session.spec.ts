/**
 * 回测落 Executor Session:一次回测生成一条 `execution.kind === 'backtest'` 的 Executor Session,结果写进 `result.json`。
 *
 * 这里同时钉三件事:
 * 1. schema 只认 `execution` tagged union;旧的 `kind`/`executionMode`/`accountId`
 *    平行字段不再兼容(没有 execution 就是坏数据);
 * 2. runtime 的 `createBacktestExecutorSession` 不启动 Executor Session、不经过执行器、不需要账户,只落盘;
 * 3. 路由的输入校验与状态码,以及 slug-taken 这类 409。
 *
 * @module tests/host/trading/backtest-session
 */

import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBacktestEngineRegistry, createBuiltinBacktestEngine } from '../../../src/host/backtest/engines.ts';
import { handleTradingRoute } from '../../../src/host/trading/routes.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import type { BacktestExecutorSessionResult } from '../../../src/shared/backtest/engines.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parseStrategy,
  parseExecutorSession,
} from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

const BARS = [
  { time: 1, open: 100, high: 110, low: 90, close: 105 },
  { time: 2, open: 105, high: 115, low: 100, close: 110 },
];

const RESULT: BacktestExecutorSessionResult = {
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

/** 回测请求体:没有账户,只有策略、数据源与起始资金。 */
const RUN_BODY = {
  strategyId: 'p1',
  name: 'Backtest Executor Session',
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

/** 一个 paper 账户 + 一个策略;回测本身不需要账户,它只用来证明账户账本不受回测影响。 */
async function seed(): Promise<void> {
  const account = parseAccount({
    id: 'a1', label: 'Paper', executorId: 'paper:binance:spot', mode: 'paper', balance: 10_000,
    limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.createAccount(account.value, 0);
  const strategy = parseStrategy({ id: 'p1', name: 'Main', slug: 'main' });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.createStrategy(strategy.value, 0);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-backtest-session-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('backtest executorSessions', () => {
  it('parses an explicit backtest execution and rejects the old parallel fields', () => {
    const base = { id: 'r1', slug: 'main-session', name: 'Main', strategyId: 'p1', riskRuleId: 'full-access' };
    const backtest = parseExecutorSession({ ...base, execution: { kind: 'backtest', initialCash: 10_000, engineId: 'builtin:simple' } });
    expect(backtest.ok).toBe(true);
    if (backtest.ok) expect(backtest.value.execution).toEqual({ kind: 'backtest', initialCash: 10_000, engineId: 'builtin:simple' });

    /*
     * 旧的「accountId + executionMode + kind」三平行字段不再兼容:它们可以互相
     * 矛盾,而执行目标只有一个真源。宁可在读盘时拒绝,也不猜一个执行目标出来。
     */
    expect(parseExecutorSession({ ...base, accountId: 'a1', executionMode: 'paper', kind: 'backtest' }).ok).toBe(false);
    expect(parseExecutorSession({ ...base, accountId: 'a1', executionMode: 'paper' }).ok).toBe(false);
  });

  it('creates a stopped backtest executorSession and persists the result and checkpoint', async () => {
    await seed();
    const { executorSession, result } = await runtime.createBacktestExecutorSession({
      strategyId: 'p1', name: 'Backtest Executor Session', initialCash: 10_000, sourceId: 'BINANCE', bars: BARS, result: RESULT,
    });
    expect(result).toEqual(RESULT);
    expect(executorSession).toMatchObject({
      strategyId: 'p1',
      execution: { kind: 'backtest', initialCash: 10_000, engineId: 'builtin:simple' },
      status: 'stopped',
    });
    expect(executorSession.startedAt).toBeUndefined();
    expect(runtime.status(executorSession.id).execution.kind).toBe('backtest');

    const report = await runtime.readSnapshot(executorSession.id, 'result.json') as Record<string, any>;
    expect(report).toMatchObject({
      kind: 'backtest', engineId: 'builtin:simple',
      data: { providerId: 'BINANCE', from: 1, to: 2 },
      metrics: {
        startingEquity: 10_000, equity: 10_967.05, pnl: 967.05,
        returnPct: 9.6705, maxDrawdownPct: 1.23, trades: 2, orders: 2, fees: 2,
      },
    });
    const checkpoint = await runtime.readSnapshot(executorSession.id, 'checkpoint.json') as Record<string, any>;
    expect(checkpoint).toMatchObject({ execution: { kind: 'backtest' }, status: 'stopped' });
    // 4 条交易记录(intent/fill ×2)已经写进 journal,checkpoint/result 必须报真 seq。
    expect(report.lastTransactionSeq).toBe(4);
    expect(checkpoint.lastSeq).toMatchObject({ transactions: 4, audit: 1 });

    /*
     * journal 里必须有和 result.trades 一一对应的 intent/fill:Executor Session 页的 Trades/History
     * 页签、策略列表与详情的成交数都读 transactions,只写聚合 metrics 会让它们显示 0。
     */
    const transactions = await runtime.readJournal(executorSession.id, 'transactions');
    expect(transactions.records.map((record) => record.type)).toEqual(['intent', 'fill', 'intent', 'fill']);
    const intents = transactions.records.filter((record) => record.type === 'intent').map((record) => record['intent'] as Record<string, unknown>);
    const fills = transactions.records.filter((record) => record.type === 'fill').map((record) => record['fill'] as Record<string, unknown>);
    expect(intents.map((intent) => intent['clientOrderId'])).toEqual(['bt_1', 'bt_2']);
    expect(fills.map((fill) => fill['clientOrderId'])).toEqual(['bt_1', 'bt_2']);
    expect(fills[0]).toMatchObject({
      side: RESULT.trades[0]!.side, qty: RESULT.trades[0]!.qty, price: RESULT.trades[0]!.price,
      feeNotional: RESULT.trades[0]!.fee, at: RESULT.trades[0]!.time,
    });
    // 回测没有账户:账本归属是 Executor Session 自己的模拟账本,永远不属于任何真实账户。
    expect(fills[0]?.['accountId']).toBe(`sim:${executorSession.id}`);
    // 引擎结果没有 symbol:标的只能来自调用方;金额由数量×价格算,不编一个标的出来。
    expect(fills[0]).not.toHaveProperty('instrumentId');
    expect(fills[0]?.['notional']).toBeCloseTo(RESULT.trades[0]!.qty * RESULT.trades[0]!.price, 6);

    // 列表/详情读的聚合与 Executor Session 页读的 metrics 必须给出同一批成交数。
    const summaries = await runtime.summarizeExecutorSessions([executorSession.id]);
    expect(summaries[executorSession.id]).toMatchObject({ orders: 2, trades: 2, pnl: 967.05 });
    // 回测成交不是账户事实:账户聚合仍从 10,000 起算。
    await expect(runtime.accountSummary('a1')).resolves.toMatchObject({ equity: 10_000 });

    // 「不启动」是硬要求:没有 startedAt/session.started,也没有订单门。
    const audit = await runtime.readJournal(executorSession.id, 'audit');
    expect(audit.records.map((record) => record.type)).toEqual(['session.created']);
    await expect(runtime.startExecutorSession(executorSession.id)).rejects.toThrow('session-not-startable');
    await expect(runtime.placeOrder({
      executorSessionId: executorSession.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c1', executorSessionId: executorSession.id, accountId: `sim:${executorSession.id}`, instrumentId: 'BTC/USDT', side: 'buy', qty: 1, basis: '', type: 'limit', limitPrice: 100 },
    })).resolves.toMatchObject({ ok: false, code: 'session-not-running' });

    const files = (await runtime.listExecutorSessionFiles(executorSession.id)).map((file) => file.name);
    expect(files).toContain('result.json');
    expect(files).toContain('checkpoint.json');
  });

  it('persists a backtest through the route under strategies/<slug>/sessions/<executorSession>', async () => {
    await seed();
    await runtime.createExecutorSession({ strategyId: 'p1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Live Executor Session' });
    const registry = createBacktestEngineRegistry();
    registry.register(createBuiltinBacktestEngine({ sources: () => ['BINANCE'] }));

    // 调用方声明了 instrumentId 时才写进成交:组合归因靠它,不靠引擎自造。
    const created = await call('/trading/backtest/sessions', {
      method: 'POST', backtestEngines: registry, body: { ...RUN_BODY, instrumentId: 'BTC/USDT' },
    });
    expect(created.status).toBe(200);
    expect(created.body.executorSession).toMatchObject({
      execution: { kind: 'backtest', initialCash: 10_000 }, status: 'stopped', slug: 'backtest-executor-session',
    });
    expect(created.body.result).toMatchObject({ engineId: 'builtin:simple', initialCash: 10_000 });

    // 目录名用 strategy.slug,不是 strategyId(runtime 的路径约定)。
    const onDisk = JSON.parse(await readFile(join(root, 'strategies', 'main', 'sessions', 'backtest-executor-session', 'result.json'), 'utf8')) as Record<string, any>;
    expect(onDisk.executorSessionId).toBe(created.body.executorSession.id);
    expect(onDisk.metrics.pnl).toBeCloseTo(967.05, 2);
    expect(onDisk.metrics.trades).toBe(2);
    expect(onDisk.metrics.orders).toBe(2);
    expect(onDisk.lastTransactionSeq).toBe(4);

    // Executor Session 页读的就是这条 report。
    const report = await call(`/trading/sessions/${created.body.executorSession.id}/report`);
    expect(report.status).toBe(200);
    expect(report.body.report.metrics.equity).toBeCloseTo(onDisk.metrics.equity, 6);

    // 页签/列表读同一份 journal:订单 2、成交 2,和 report.metrics.trades 对齐。
    const journal = await call(`/trading/sessions/${created.body.executorSession.id}/journal?kind=transactions&limit=50`);
    expect(journal.status).toBe(200);
    expect(journal.body.records.map((record: Record<string, unknown>) => record['type'])).toEqual(['intent', 'fill', 'intent', 'fill']);
    const routedFills = (journal.body.records as Array<Record<string, unknown>>)
      .filter((record) => record['type'] === 'fill')
      .map((record) => record['fill'] as Record<string, unknown>);
    expect(routedFills[0]).toMatchObject({ instrumentId: 'BTC/USDT', accountId: `sim:${created.body.executorSession.id}` });
    const summaries = await call(`/trading/sessions/summaries?ids=${created.body.executorSession.id}`);
    expect(summaries.status).toBe(200);
    expect(summaries.body.summaries[created.body.executorSession.id]).toMatchObject({ orders: 2, trades: onDisk.metrics.trades });

    // 同名的第二回测撞 slug;这不影响第一条。
    await expect(call('/trading/backtest/sessions', { method: 'POST', backtestEngines: registry, body: RUN_BODY }))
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
    const created = await runtime.createBacktestExecutorSession({
      strategyId: 'p1', name: 'Many trades', initialCash: 10_000,
      bars: BARS, result: { ...RESULT, trades },
    });
    const report = await runtime.readSnapshot(created.executorSession.id, 'result.json') as Record<string, any>;
    expect(report.metrics).toMatchObject({ trades: 11, orders: 11 });
    // 11 笔成交 = 22 条 journal 记录;窗口只取最近 20 条,总数必须来自 seq/metrics。
    expect(report.lastTransactionSeq).toBe(22);
    const transactions = await runtime.readJournal(created.executorSession.id, 'transactions', 0, 20);
    expect(transactions.lastSeq).toBe(22);
    expect(transactions.records).toHaveLength(20);
    const checkpoint = await runtime.readSnapshot(created.executorSession.id, 'checkpoint.json') as Record<string, any>;
    expect(checkpoint.lastSeq).toMatchObject({ transactions: 22, audit: 1 });
    const summaries = await runtime.summarizeExecutorSessions([created.executorSession.id]);
    expect(summaries[created.executorSession.id]).toMatchObject({ orders: 11, trades: 11 });
  });

  it('cleans up a half-written executorSession directory and can retry the same slug', async () => {
    await seed();
    const dir = join(root, 'strategies', 'main', 'sessions', 'backtest-executor-session');
    // 把 README.md 预先占成目录:result 写完、写 README 时失败,模拟落盘中途出错。
    await mkdir(join(dir, 'README.md'), { recursive: true });
    await expect(runtime.createBacktestExecutorSession({
      strategyId: 'p1', name: 'Backtest Executor Session', initialCash: 10_000, bars: BARS, result: RESULT,
    })).rejects.toThrow();
    // 目录整体清掉,且 slug 已释放:同名重试不会读到上一轮的 transactions。
    expect(existsSync(dir)).toBe(false);
    const created = await runtime.createBacktestExecutorSession({
      strategyId: 'p1', name: 'Backtest Executor Session', initialCash: 10_000, bars: BARS, result: RESULT,
    });
    const transactions = await runtime.readJournal(created.executorSession.id, 'transactions');
    expect(transactions.records).toHaveLength(4);
  });

  it('reserves a slug synchronously so concurrent backtests cannot collide', async () => {
    await seed();
    const create = () => runtime.createBacktestExecutorSession({ strategyId: 'p1', name: 'Same name', initialCash: 10_000, bars: BARS, result: RESULT });
    const settled = await Promise.allSettled([create(), create()]);
    const fulfilled = settled.filter((entry) => entry.status === 'fulfilled');
    const rejected = settled.filter((entry) => entry.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]!.reason)).toContain('slug-taken');
    expect(runtime.listExecutorSessions()).toHaveLength(1);

    // 失败路径必须释放预留,否则这个 slug 会被一次校验失败永久占住。
    await expect(runtime.createBacktestExecutorSession({ strategyId: 'missing', name: 'After failure', initialCash: 10_000, bars: BARS, result: RESULT })).rejects.toThrow('strategy-not-found');
    const created = await runtime.createBacktestExecutorSession({ strategyId: 'p1', name: 'After failure', initialCash: 10_000, bars: BARS, result: RESULT });
    expect(created.executorSession.slug).toBe('after-failure');
    expect(runtime.listExecutorSessions()).toHaveLength(2);
  });

  it('rejects malformed body and engine coverage but never needs an account', async () => {
    await seed();
    const registry = createBacktestEngineRegistry();
    registry.register(createBuiltinBacktestEngine({ sources: () => ['BINANCE'] }));
    const withEngine = { method: 'POST' as const, backtestEngines: registry };

    await expect(call('/trading/backtest/sessions', { method: 'GET', backtestEngines: registry })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/backtest/sessions', { method: 'POST' })).resolves.toMatchObject({ status: 503 });
    await expect(call('/trading/backtest/sessions', { ...withEngine, rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/sessions', { ...withEngine, body: [] })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/sessions', { ...withEngine, body: { ...RUN_BODY, sources: [] } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/sessions', { ...withEngine, body: { ...RUN_BODY, bars: BARS.slice(0, 1) } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/sessions', { ...withEngine, body: { ...RUN_BODY, initialCash: 0 } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/sessions', { ...withEngine, body: { ...RUN_BODY, sources: ['NASDAQ'] } })).resolves.toMatchObject({ status: 404, body: { code: 'engine-not-found' } });
    await expect(call('/trading/backtest/sessions', { ...withEngine, body: { ...RUN_BODY, strategyId: 'missing' } })).resolves.toMatchObject({ status: 404 });

    /*
     * 账户不再是回测的输入:body 里带一个不存在的 accountId 也照跑(它被忽略),
     * Executor Session 的执行目标仍然只有回测账本。
     */
    const ignored = await call('/trading/backtest/sessions', { ...withEngine, body: { ...RUN_BODY, accountId: 'missing', name: 'Account ignored' } });
    expect(ignored.status).toBe(200);
    expect(ignored.body.executorSession.execution).toMatchObject({ kind: 'backtest' });
    expect(ignored.body.executorSession.execution).not.toHaveProperty('accountId');
  });

  it('recovers a backtest execution and rejects an old checkpoint without it', async () => {
    await seed();
    const created = await runtime.createBacktestExecutorSession({
      strategyId: 'p1', name: 'Backtest Executor Session', initialCash: 10_000, bars: BARS, result: RESULT,
    });
    const next = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await next.recover();
    expect(next.status(created.executorSession.id)).toMatchObject({ execution: { kind: 'backtest' }, status: 'stopped' });
    // 回测成交不能重放出 paper 持仓:账户仍是 10,000 现金、零仓位。
    await expect(next.accountSummary('a1')).resolves.toMatchObject({ equity: 10_000, positionsValue: 0 });

    // 旧形状 checkpoint 没有 execution:它不可读,启动要响亮地失败而不是猜成 live。
    await mkdir(join(root, 'strategies', 'main', 'sessions', 'legacy'), { recursive: true });
    await writeFile(join(root, 'strategies', 'main', 'sessions', 'legacy', 'checkpoint.json'), `${JSON.stringify({
      schemaVersion: 1, executorSessionId: 'run_legacy', slug: 'legacy', name: 'Legacy', strategyId: 'p1',
      accountId: 'a1', executionMode: 'paper', sessionId: '', status: 'stopped', riskRuleId: 'full-access',
       createdAt: 500, lastSeq: {},
    }, null, 2)}\n`);
    await expect(createTestRuntime({ root, now: () => 3000 }).recover()).rejects.toThrow('session-corrupt');
  });
});
