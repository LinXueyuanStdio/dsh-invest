import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry, type ActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerTradingActions } from '../../../src/host/trading/actions.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, parsePortfolio } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;
let registry: ActionRegistry;
let broker: ReturnType<typeof createBroker>;
let dispose: () => void;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-actions-'));
  runtime = createTradingRuntime({ root, now: () => 1000 });
  const account = parseAccount({
    id: 'a1', label: 'paper', executorId: 'paper', mode: 'paper', balance: 1000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.accounts.create(account.value, 0);
  const portfolio = parsePortfolio({ id: 'pf1', name: '主组合', slug: 'main', accountIds: ['a1'], activeAccountId: 'a1' });
  if (!portfolio.ok) throw new Error(portfolio.message);
  await runtime.portfolios.create(portfolio.value, 0);
  registry = createActionRegistry();
  dispose = registerTradingActions(registry, () => runtime);
  broker = createBroker({ hostActions: registry, clientActions: () => [], engines: () => [] });
});

afterEach(async () => {
  dispose();
  await rm(root, { recursive: true, force: true });
});

describe('trading actions', () => {
  it('exposes agent actions and hides human actions', () => {
    const names = broker.manifest().actions.map((action) => action.name);
    expect(names).toContain('account.list');
    expect(names).toContain('trade.place');
    expect(names).not.toContain('account.create');
    expect(registry.get('account.create')?.audience).toBe('human');
  });

  it('returns human-only when a tool calls a human action', async () => {
    await expect(broker.dispatch('account.create', {}, {})).resolves.toMatchObject({ ok: false, code: 'human-only' });
  });

  it('runs the paper happy path through the broker', async () => {
    const created = await broker.dispatch('run.create', { portfolioId: 'pf1', accountId: 'a1', name: 'BTC 突破', slug: 'btc-breakout' }, {});
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const run = created.result as { id: string };
    await expect(broker.dispatch('run.start', { runId: run.id }, {})).resolves.toMatchObject({ ok: true });
    const placed = await broker.dispatch('trade.place', {
      runId: run.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000, basis: 'sig',
    }, {});
    expect(placed).toMatchObject({ ok: true, result: { ok: true } });
    const status = await broker.dispatch('run.status', { runId: run.id }, {});
    expect(status).toMatchObject({ ok: true, result: { status: 'running' } });
  });

  it('rejects a new order after pause', async () => {
    const created = await broker.dispatch('run.create', { portfolioId: 'pf1', accountId: 'a1', name: 'BTC 突破', slug: 'btc-breakout' }, {});
    if (!created.ok) throw new Error('run.create failed');
    const run = created.result as { id: string };
    await broker.dispatch('run.start', { runId: run.id }, {});
    await broker.dispatch('run.pause', { runId: run.id }, {});
    const placed = await broker.dispatch('trade.place', { runId: run.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, {});
    expect(placed).toMatchObject({ ok: true, result: { ok: false, code: 'run-not-running' } });
  });

  it('reads a placed order and resumes through the human action body', async () => {
    const created = await broker.dispatch('run.create', { portfolioId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' }, {});
    if (!created.ok) throw new Error('run.create failed');
    const run = created.result as { id: string };
    await broker.dispatch('run.start', { runId: run.id }, {});
    const placed = await broker.dispatch('trade.place', { runId: run.id, clientOrderId: 'c1', instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, {});
    expect(placed).toMatchObject({ ok: true });
    await expect(broker.dispatch('trade.status', { runId: run.id, clientOrderId: 'c1' }, {})).resolves.toMatchObject({ ok: true });
    await broker.dispatch('run.pause', { runId: run.id }, {});
    const resume = registry.get('run.resume');
    await expect(resume!.run({ runId: run.id }, {})).resolves.toMatchObject({ status: 'running' });
  });

  it('covers account/portfolio status and human create bodies', async () => {
    await expect(registry.get('account.status')!.run({ accountId: 'a1' }, {})).resolves.toMatchObject({ id: 'a1' });
    await expect(registry.get('portfolio.status')!.run({ portfolioId: 'pf1' }, {})).resolves.toMatchObject({ id: 'pf1' });
    await expect(registry.get('account.create')!.run({
      id: 'a2', label: 'second', executorId: 'paper', mode: 'paper', baseRevision: 1, balance: 500,
    }, {})).resolves.toMatchObject({ revision: 2 });
    await expect(registry.get('portfolio.create')!.run({
      id: 'pf2', name: '第二组', slug: 'second', baseRevision: 1,
    }, {})).resolves.toMatchObject({ revision: 2 });
  });

  it('emits a signal through the runtime admission gate', async () => {
    const created = await broker.dispatch('run.create', { portfolioId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' }, {});
    if (!created.ok) throw new Error('run.create failed');
    const run = created.result as { id: string };
    const ack = await broker.dispatch('signal.emit', {
      runId: run.id, instrumentId: 'BTC/USDT', kind: 'bar.close', digest: 'close', severity: 'info',
    }, {});
    expect(ack).toMatchObject({ ok: true, result: { delivery: 'queued', reason: 'agent_absent' } });
  });

  it('adds, observes and removes a trigger', async () => {
    const created = await broker.dispatch('run.create', { portfolioId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' }, {});
    if (!created.ok) throw new Error('run.create failed');
    const run = created.result as { id: string };
    await broker.dispatch('run.start', { runId: run.id }, {});
    const added = await broker.dispatch('trigger.add', {
      id: 't1', runId: run.id, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above', cooldownMs: 0,
    }, {});
    expect(added).toMatchObject({ ok: true });
    await expect(broker.dispatch('trigger.list', { runId: run.id }, {})).resolves.toMatchObject({ ok: true, result: [{ id: 't1' }] });
    expect(await broker.dispatch('trigger.observe', { instrumentId: 'BTC/USDT', price: 99 }, {})).toMatchObject({ ok: true });
    expect(await broker.dispatch('trigger.observe', { instrumentId: 'BTC/USDT', price: 101 }, {})).toMatchObject({ ok: true });
    await expect(broker.dispatch('trigger.remove', { id: 't1' }, {})).resolves.toMatchObject({ ok: true, result: true });
  });

  it('lists risk presets', async () => {
    await expect(broker.dispatch('risk.presets', {}, {})).resolves.toMatchObject({ ok: true, result: ['autonomous', 'human-approval'] });
  });
});
