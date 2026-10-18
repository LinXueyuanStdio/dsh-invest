import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parsePortfolio,
  type TradingAccount,
} from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

function account(id = 'a1', mode: TradingAccount['mode'] = 'paper', balance = 1000): TradingAccount {
  const parsed = parseAccount({
    id, label: id, executorId: mode === 'paper' ? 'paper' : 'hyperliquid', mode, balance,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

async function seed(acct = account()): Promise<void> {
  await runtime.accounts.create(acct, 0);
  const portfolio = parsePortfolio({ id: 'pf1', name: '主组合', slug: 'main', accountIds: [acct.id], activeAccountId: acct.id });
  if (!portfolio.ok) throw new Error(portfolio.message);
  await runtime.portfolios.create(portfolio.value, 0);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-runtime-'));
  runtime = createTradingRuntime({ root, now: () => 1000 });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('trading runtime', () => {
  it('creates a run with the eight persistent files and resume-only checkpoint', async () => {
    await seed();
    const run = await runtime.createRun({ portfolioId: 'pf1', accountId: 'a1', name: 'BTC 突破', slug: 'btc-breakout' });
    expect(run.status).toBe('created');
    const dir = join(root, 'runs', 'main', 'btc-breakout');
    expect((await readdir(dir)).sort()).toEqual([
      'README.md', 'audit.jsonl', 'checkpoint.json', 'events.jsonl', 'positions.jsonl', 'result.json', 'run.log', 'transactions.jsonl',
    ]);
    const checkpoint = await runtime.readSnapshot(run.id, 'checkpoint.json');
    expect(checkpoint).toMatchObject({ status: 'created', riskMode: 'autonomous' });
    expect(checkpoint).not.toHaveProperty('positions');
    expect(checkpoint).not.toHaveProperty('orders');
  });

  it('starts a paper run, places an order, pauses and stops', async () => {
    await seed();
    const run = await runtime.createRun({ portfolioId: 'pf1', accountId: 'a1', name: 'BTC 突破', slug: 'btc-breakout' });
    await expect(runtime.startRun(run.id)).resolves.toMatchObject({ status: 'running' });
    const result = await runtime.placeOrder({
      runId: run.id,
      approval: 'allowed-once',
      intent: { clientOrderId: 'c1', runId: run.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: 'sig' },
    });
    expect(result).toMatchObject({ ok: true });
    expect(runtime.positions('a1')).toHaveLength(1);
    const journal = await runtime.readJournal(run.id, 'transactions');
    expect(journal.records.map((record) => record.type)).toEqual(['intent', 'fill']);
    await expect(runtime.pauseRun(run.id)).resolves.toMatchObject({ status: 'paused' });
    await expect(runtime.placeOrder({
      runId: run.id, approval: 'allowed-once',
      intent: { clientOrderId: 'c2', runId: run.id, accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: 'sig' },
    })).resolves.toMatchObject({ ok: false, code: 'run-not-running' });
    await expect(runtime.stopRun(run.id)).resolves.toMatchObject({ status: 'stopped' });
  });

  it('recovers runs after a host restart and marks running as interrupted', async () => {
    await seed();
    const run = await runtime.createRun({ portfolioId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' });
    await runtime.startRun(run.id);
    const next = createTradingRuntime({ root, now: () => 2000 });
    await next.recover();
    expect(next.listRuns()).toHaveLength(1);
    expect(next.status(run.id).status).toBe('interrupted');
    await expect(next.startRun(run.id)).resolves.toMatchObject({ status: 'running' });
    await next.pauseRun(run.id);
    const third = createTradingRuntime({ root, now: () => 3000 });
    await third.recover();
    expect(third.status(run.id).status).toBe('paused');
    await third.recover();
    expect(third.listRuns()).toHaveLength(1);
  });

  it('rethrows non-ENOENT filesystem errors during recovery', async () => {
    await writeFile(join(root, 'runs'), 'not a directory', 'utf8');
    await expect(createTradingRuntime({ root }).recover()).rejects.toThrow();
    const second = join(root, 'second');
    await mkdir(join(second, 'runs', 'main', 'bad'), { recursive: true });
    await mkdir(join(second, 'runs', 'main', 'bad', 'checkpoint.json'), { recursive: true });
    await expect(createTradingRuntime({ root: second }).recover()).rejects.toThrow();
  });

  it('recovers an empty workspace and skips runs without a checkpoint', async () => {
    await expect(createTradingRuntime({ root }).recover()).resolves.toBeUndefined();
    await mkdir(join(root, 'runs', 'main', 'empty'), { recursive: true });
    const next = createTradingRuntime({ root });
    await expect(next.recover()).resolves.toBeUndefined();
    expect(next.listRuns()).toEqual([]);
  });

  it('rejects a corrupt checkpoint and a non-object checkpoint', async () => {
    await mkdir(join(root, 'runs', 'main', 'bad'), { recursive: true });
    await writeFile(join(root, 'runs', 'main', 'bad', 'checkpoint.json'), '{ bad', 'utf8');
    await expect(createTradingRuntime({ root }).recover()).rejects.toThrow('run-corrupt');
    await writeFile(join(root, 'runs', 'main', 'bad', 'checkpoint.json'), 'null', 'utf8');
    await expect(createTradingRuntime({ root }).recover()).rejects.toThrow('run-corrupt');
  });

  it('rejects restarting a running run, lists runs and reads the log', async () => {
    await seed();
    const run = await runtime.createRun({ portfolioId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' });
    await runtime.startRun(run.id);
    await expect(runtime.startRun(run.id)).rejects.toThrow('run-not-startable');
    expect(runtime.listRuns()).toHaveLength(1);
    await expect(runtime.readLog(run.id)).resolves.toContain('run.started');
  });

  it('rejects a second unfinished run on the same account', async () => {
    await seed();
    await runtime.createRun({ portfolioId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' });
    await expect(runtime.createRun({ portfolioId: 'pf1', accountId: 'a1', name: 'two', slug: 'two' })).rejects.toThrow('run-active');
  });

  it('requires a run-level approval for live autonomous', async () => {
    await seed(account('live1', 'live'));
    const run = await runtime.createRun({ portfolioId: 'pf1', accountId: 'live1', name: 'live', slug: 'live-one', riskMode: 'autonomous' });
    await expect(runtime.startRun(run.id)).rejects.toThrow('approval-rejected');
    await expect(runtime.startRun(run.id, 'allowed-once')).resolves.toMatchObject({ status: 'running' });
  });

  it('does not require run-level approval for live human-approval', async () => {
    await seed(account('live1', 'live'));
    const run = await runtime.createRun({ portfolioId: 'pf1', accountId: 'live1', name: 'live', slug: 'live-two', riskMode: 'human-approval' });
    await expect(runtime.startRun(run.id)).resolves.toMatchObject({ status: 'running' });
  });
});
