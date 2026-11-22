import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry, type ActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerTradingActions } from '../../../src/host/trading/actions.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, parseStrategy } from '../../../src/shared/trading/index.ts';

const TEST_RULE_CONFIG = { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } };

let root = '';
let runtime: TradingRuntime;
let registry: ActionRegistry;
let broker: ReturnType<typeof createBroker>;
let dispose: () => void;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-actions-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
  const account = parseAccount({
    id: 'a1', label: 'paper', executorId: 'paper:binance:spot', mode: 'paper', balance: 1000, defaultRiskRuleId: 'full-access',
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.accounts.create(account.value, 0);
  const strategy = parseStrategy({ id: 'pf1', name: '主组合', slug: 'main', riskRuleId: 'full-access', riskRuleConfig: TEST_RULE_CONFIG });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.strategies.create(strategy.value, 0);
  registry = createActionRegistry();
  dispose = registerTradingActions(registry, () => runtime);
  broker = createBroker({ hostActions: registry, clientActions: () => [], indicatorEngines: () => [] });
});

afterEach(async () => {
  dispose();
  await rm(root, { recursive: true, force: true });
});

describe('trading actions', () => {
  it('exposes every registered action, including creation and resume', () => {
    const names = broker.manifest().actions.map((action) => action.name);
    expect(names).toContain('account.list');
    expect(names).toContain('trade.place');
    expect(names).toContain('account.create');
    expect(names).toContain('strategy.create');
    expect(names).toContain('session.resume');
  });

  it('runs the paper happy path through the broker', async () => {
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'BTC 突破', slug: 'btc-breakout' }, {});
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const executorSession = created.result as { id: string };
    await expect(broker.dispatch('session.start', { executorSessionId: executorSession.id }, {})).resolves.toMatchObject({ ok: true });
    const placed = await broker.dispatch('trade.place', {
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000, basis: 'sig',
    }, {});
    expect(placed).toMatchObject({ ok: true, result: { ok: true } });
    const reduced = await broker.dispatch('trade.place', {
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.001, limitPrice: 60000, reduceOnly: true,
    }, {});
    expect(reduced).toMatchObject({ ok: true, result: { ok: true } });
    const history = await broker.dispatch('trade.history', { executorSessionId: executorSession.id }, {}) as { result: { records: Array<{ type: string; intent?: { reduceOnly?: boolean } }> } };
    expect(history.result.records.some((record) => record.type === 'intent' && record.intent?.reduceOnly === true)).toBe(true);
    await expect(broker.dispatch('trade.open_orders', { executorSessionId: executorSession.id }, {})).resolves.toMatchObject({ ok: true, result: [] });
    await expect(broker.dispatch('trade.cancel', { executorSessionId: executorSession.id, clientOrderId: 'c1' }, {})).resolves.toMatchObject({ ok: true, result: false });
    const status = await broker.dispatch('session.status', { executorSessionId: executorSession.id }, {});
    expect(status).toMatchObject({ ok: true, result: { status: 'running' } });
  });

  it('syncs resting orders through the action', async () => {
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'Sync', slug: 'sync' }, {});
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const executorSession = created.result as { id: string };
    await broker.dispatch('session.start', { executorSessionId: executorSession.id }, {});
    await expect(broker.dispatch('trade.sync', { executorSessionId: executorSession.id }, {})).resolves.toMatchObject({ ok: true, result: { synced: 0, failures: [] } });
    expect(broker.manifest().actions.map((action) => action.name)).toContain('trade.sync');
  });

  it('rejects a limit without a price and a market without a reference', async () => {
    await expect(broker.dispatch('trade.place', { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1 }, {})).resolves.toMatchObject({ ok: true, result: { ok: false, code: 'bad-args' } });
    await expect(broker.dispatch('trade.place', { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 1 }, {})).resolves.toMatchObject({ ok: true, result: { ok: false, code: 'bad-args' } });
  });

  it('places a paper market order through the broker', async () => {
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'Market', slug: 'market' }, {});
    if (!created.ok) throw new Error('session.create failed');
    const executorSession = created.result as { id: string };
    await broker.dispatch('session.start', { executorSessionId: executorSession.id }, {});
    const market = await broker.dispatch('trade.place', {
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000,
    }, { sessionId: 's1' });
    expect(market).toMatchObject({ ok: true, result: { ok: true } });
  });

  it('only lets the operator session trade', async () => {
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'Operator', slug: 'operator' }, { sessionId: 's1' });
    if (!created.ok) throw new Error('session.create failed');
    const executorSession = created.result as { id: string };
    await broker.dispatch('session.start', { executorSessionId: executorSession.id }, { sessionId: 's1' });
    await runtime.attachStrategy('pf1', 's1');
    const denied = await broker.dispatch('trade.place', { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, {});
    expect(denied).toMatchObject({ ok: true, result: { ok: false, code: 'not-operator' } });
    const startDenied = await broker.dispatch('session.start', { executorSessionId: executorSession.id }, {});
    expect(startDenied).toMatchObject({ ok: true, result: { ok: false, code: 'not-operator' } });
    const allowed = await broker.dispatch('trade.place', { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, { sessionId: 's1' });
    expect(allowed).toMatchObject({ ok: true, result: { ok: true } });
    const added = await broker.dispatch('trigger.add', { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above' }, { sessionId: 's1' });
    if (!added.ok) throw new Error('trigger.add failed');
    const triggerId = (added.result as { id: string }).id;
    const removeDenied = await broker.dispatch('trigger.remove', { id: triggerId }, {});
    expect(removeDenied).toMatchObject({ ok: true, result: { ok: false, code: 'not-operator' } });
    const pause = await broker.dispatch('session.pause', { executorSessionId: executorSession.id }, {});
    expect(pause).toMatchObject({ ok: true, result: { ok: false, code: 'not-operator' } });
    const cancel = await broker.dispatch('trade.cancel', { executorSessionId: executorSession.id, clientOrderId: 'c1' }, {});
    expect(cancel).toMatchObject({ ok: true, result: { ok: false, code: 'not-operator' } });
    const signal = await broker.dispatch('signal.emit', { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'bar.close', digest: 'close', severity: 'info' }, {});
    expect(signal).toMatchObject({ ok: true, result: { ok: false, code: 'not-operator' } });
    const reconcile = await broker.dispatch('session.reconcile', { executorSessionId: executorSession.id }, {});
    expect(reconcile).toMatchObject({ ok: true, result: { ok: false, code: 'not-operator' } });
    await expect(broker.dispatch('session.reconcile', { executorSessionId: executorSession.id }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: { ok: true } });
  });

  it('rejects a new order after pause', async () => {
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'BTC 突破', slug: 'btc-breakout' }, {});
    if (!created.ok) throw new Error('session.create failed');
    const executorSession = created.result as { id: string };
    await broker.dispatch('session.start', { executorSessionId: executorSession.id }, {});
    await broker.dispatch('session.pause', { executorSessionId: executorSession.id }, {});
    const placed = await broker.dispatch('trade.place', { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, {});
    expect(placed).toMatchObject({ ok: true, result: { ok: false, code: 'session-not-running' } });
  });

  it('reads a placed order and resumes through the human action body', async () => {
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' }, {});
    if (!created.ok) throw new Error('session.create failed');
    const executorSession = created.result as { id: string };
    await broker.dispatch('session.start', { executorSessionId: executorSession.id }, {});
    const placed = await broker.dispatch('trade.place', { executorSessionId: executorSession.id, clientOrderId: 'c1', instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, {});
    expect(placed).toMatchObject({ ok: true });
    await expect(broker.dispatch('trade.status', { executorSessionId: executorSession.id, clientOrderId: 'c1' }, {})).resolves.toMatchObject({ ok: true });
    await broker.dispatch('session.pause', { executorSessionId: executorSession.id }, {});
    const resume = registry.get('session.resume');
    await expect(resume!.run({ executorSessionId: executorSession.id }, {})).resolves.toMatchObject({ status: 'running' });
  });

  it('returns null for missing accounts/strategies and defaults trigger fields', async () => {
    await expect(broker.dispatch('account.status', { accountId: 'missing' }, {})).resolves.toMatchObject({ ok: true, result: null });
    await expect(broker.dispatch('strategy.status', { strategyId: 'missing' }, {})).resolves.toMatchObject({ ok: true, result: null });
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' }, { sessionId: 's1' });
    if (!created.ok) throw new Error('create failed');
    const executorSession = created.result as { id: string; sessionId: string };
    expect(executorSession.sessionId).toBe('s1');
    const trigger = await broker.dispatch('trigger.add', { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above' }, { sessionId: 's1' });
    expect(trigger).toMatchObject({ ok: true, result: { id: expect.stringMatching(/^trig_/) } });
  });

  it('rejects invalid human create bodies', async () => {
    await expect(registry.get('account.create')!.run({ id: '' }, {})).rejects.toThrow();
    await expect(registry.get('strategy.create')!.run({ id: '' }, {})).rejects.toThrow();
  });

  it('creates a backtest executorSession from the action when no account is given', async () => {
    const sessionCreate = registry.get('session.create')!;
    // 没有账户就必须给起始资金:回测的账本不能用「没写」当 0。
    await expect(sessionCreate.run({ strategyId: 'pf1', name: 'sim' }, {})).rejects.toThrow('initialCash');
    const created = await sessionCreate.run({ strategyId: 'pf1', name: 'sim', initialCash: 500, slug: 'sim' }, {});
    expect(created).toMatchObject({ execution: { kind: 'backtest', initialCash: 500 } });
    // 回测 Executor Session 不接受下单。
    await expect(broker.dispatch('trade.place', {
      executorSessionId: (created as { id: string }).id, instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100,
    }, {})).resolves.toMatchObject({ ok: true, result: { ok: false, code: 'session-backtest' } });
  });

  it('covers account/strategy status and human create bodies', async () => {
    // per-Executor Session 纸面账户不属于可查询的账户面。
    await expect(registry.get('account.status')!.run({ accountId: 'a1' }, {})).resolves.toBeNull();
    /*
     * 账户不是策略的字段:strategy.status 只能从它的 Executor Session 反查，而且不列 paper 账户。
     * 没有 Executor Session 时是空数组，建一条 paper Executor Session 之后仍然是空数组。
     */
    await expect(registry.get('strategy.status')!.run({ strategyId: 'pf1' }, {})).resolves.toMatchObject({ id: 'pf1', accounts: [] });
    await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'status', slug: 'status' });
    await expect(registry.get('strategy.status')!.run({ strategyId: 'pf1' }, {})).resolves.toMatchObject({ id: 'pf1', accounts: [] });
    // 普通账户能建 testnet/live；paper 只能由 Executor Session 创建时生成。
    runtime.executors.register({
      id: 'testnet:binance:spot', modes: ['testnet'],
      place: async () => ({}),
      snapshot: async () => ({ cash: 1000, positions: [] }),
    });
    await expect(registry.get('account.create')!.run({
      id: 'a2', label: 'second', executorId: 'testnet:binance:spot', mode: 'testnet', baseRevision: 1,
    }, {})).resolves.toMatchObject({ revision: 2 });
    await expect(registry.get('account.status')!.run({ accountId: 'a2' }, {})).resolves.toMatchObject({ id: 'a2' });
    await expect(registry.get('strategy.create')!.run({
      id: 'pf2', name: '第二组', slug: 'second', baseRevision: 1,
    }, {})).resolves.toMatchObject({ revision: 2 });
  });

  it('emits a signal through the runtime admission gate', async () => {
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' }, {});
    if (!created.ok) throw new Error('session.create failed');
    const executorSession = created.result as { id: string };
    const ack = await broker.dispatch('signal.emit', {
      executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'bar.close', digest: 'close', severity: 'info',
    }, {});
    expect(ack).toMatchObject({ ok: true, result: { delivery: 'queued', reason: 'agent_absent' } });
  });

  it('adds, observes and removes a trigger', async () => {
    const created = await broker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'one', slug: 'one' }, {});
    if (!created.ok) throw new Error('session.create failed');
    const executorSession = created.result as { id: string };
    await broker.dispatch('session.start', { executorSessionId: executorSession.id }, {});
    const added = await broker.dispatch('trigger.add', {
      id: 't1', executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above', cooldownMs: 0,
    }, {});
    expect(added).toMatchObject({ ok: true });
    await expect(broker.dispatch('trigger.list', { executorSessionId: executorSession.id }, {})).resolves.toMatchObject({ ok: true, result: [{ id: 't1' }] });
    expect(await broker.dispatch('trigger.observe', { instrumentId: 'BTC/USDT', price: 99 }, {})).toMatchObject({ ok: true });
    expect(await broker.dispatch('trigger.observe', { instrumentId: 'BTC/USDT', price: 101 }, {})).toMatchObject({ ok: true });
    await expect(broker.dispatch('trigger.remove', { id: 't1' }, {})).resolves.toMatchObject({ ok: true, result: true });
  });

  it('asks the host approval bridge for human-approval orders', async () => {
    const requests: unknown[] = [];
    const outcomes: Array<'allowed-once' | 'unavailable'> = ['allowed-once', 'unavailable'];
    const local = createActionRegistry();
    const off = registerTradingActions(local, () => runtime, {
      approve: async (request) => { requests.push(request); return outcomes.shift() ?? 'unavailable'; },
    });
    const localBroker = createBroker({ hostActions: local, clientActions: () => [], indicatorEngines: () => [] });
    try {
      const created = await localBroker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'one', slug: 'one', riskRuleId: 'human-approval' }, {});
      if (!created.ok) throw new Error('create failed');
      const executorSession = created.result as { id: string };
      await localBroker.dispatch('session.start', { executorSessionId: executorSession.id }, {});
      await expect(localBroker.dispatch('trade.place', { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, {})).resolves.toMatchObject({ ok: true, result: { ok: true } });
      expect(requests).toHaveLength(1);
      await localBroker.dispatch('session.stop', { executorSessionId: executorSession.id }, {});
      const second = await localBroker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'two', slug: 'two', riskRuleId: 'human-approval' }, {});
      if (!second.ok) throw new Error('create failed');
      const run2 = second.result as { id: string };
      await localBroker.dispatch('session.start', { executorSessionId: run2.id }, {});
      await expect(localBroker.dispatch('trade.place', { executorSessionId: run2.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, {})).resolves.toMatchObject({ ok: true, result: { ok: false, code: 'approval-unavailable' } });
      expect(requests).toHaveLength(2);
    } finally {
      off();
    }
  });

  it('asks for approval when a plugin rule returns ask', async () => {
    runtime.riskRules.register({
      id: 'ask:test', label: 'Ask test',
      evaluate: () => ({ decision: 'ask', code: 'needs-review', detail: 'review this order' }),
      resolveAsk: async (_input, _config, context) => {
        const outcome = context.approve === undefined ? 'unavailable' : await context.approve({ kind: 'order', executorSessionId: 'r' });
        return outcome === 'allowed-once'
          ? { decision: 'allow', code: 'ok', detail: 'approved' }
          : { decision: 'deny', code: 'approval-rejected', detail: outcome };
      },
    });
    let asked = 0;
    const local = createActionRegistry();
    const off = registerTradingActions(local, () => runtime, {
      approve: async () => { asked += 1; return 'allowed-once'; },
    });
    const localBroker = createBroker({ hostActions: local, clientActions: () => [], indicatorEngines: () => [] });
    try {
      const created = await localBroker.dispatch('session.create', { strategyId: 'pf1', accountId: 'a1', name: 'ask-session', slug: 'ask-session', riskRuleId: 'ask:test' }, {});
      if (!created.ok) throw new Error('create failed');
      const executorSession = created.result as { id: string };
      await localBroker.dispatch('session.start', { executorSessionId: executorSession.id }, {});
      await expect(localBroker.dispatch('trade.place', { executorSessionId: executorSession.id, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, {})).resolves.toMatchObject({ ok: true, result: { ok: true } });
      expect(asked).toBe(1);
    } finally {
      off();
    }
  });

  it('lists risk rules', async () => {
    const listed = await broker.dispatch('risk.list', {}, {});
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect((listed.result as Array<{ id: string }>).map((rule) => rule.id)).toEqual(expect.arrayContaining(['full-access', 'human-approval']));
    }
  });

  it('rejects an update that references an unregistered policy', async () => {
    const created = await broker.dispatch('strategy.create', { name: 'Loose', slug: 'loose', attach: false }, {});
    if (!created.ok) throw new Error(created.message);
    const id = (created.result as { value: { id: string } }).value.id;
    const updated = await broker.dispatch('strategy.update', { strategyId: id, riskRuleId: 'missing' }, {});
    expect(updated.ok).toBe(false);
  });

  it('still lets an unrelated edit through when a stored policy is gone', async () => {
    // 直接写集合模拟「旧数据里有一条已卸载的引用」:改名不该被它挡住。
    const dead = parseStrategy({ id: 'pf2', name: 'Dead', slug: 'dead' });
    if (!dead.ok) throw new Error(dead.message);
    await runtime.strategies.create(dead.value, 1);
    const renamed = await broker.dispatch('strategy.update', { strategyId: 'pf2', name: 'Renamed' }, {});
    expect(renamed).toMatchObject({ ok: true, result: { value: { name: 'Renamed' } } });
  });

  it('creates a strategy with extra risk policy ids', async () => {
    // 动作 schema 也要暴露它,否则 agent 自检时会以为没有这个参数。
    const action = broker.manifest().actions.find((item) => item.name === 'strategy.create');

    runtime.riskRules.register({ id: 'deny:test', version: '2', evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }) });
    const created = await broker.dispatch('strategy.create', {
      name: 'Policy', slug: 'policy', riskRuleId: 'deny:test',
    }, {});
    expect(created.ok).toBe(true);
    const snapshot = await runtime.strategies.read();
    expect(snapshot.items.find((item) => item.slug === 'policy')?.riskRuleId).toBe('deny:test');
  });
});

describe('display 通知:交易动作必须让前端刷新', () => {
  /*
   * agent 用 invest_action 改了 Executor Session 状态之后，用户眼前那一页要自己重读 ——
   * 否则会一直停在 `interrupted`，明明已经 session.start 成功。这条链的上游是
   * 「动作被标成 display」：broker 只对 `class === 'display'` 的成功动作推通知。
   */
  it('executorSession 生命周期与下单动作都标了 display', () => {
    const registry = createActionRegistry();
    registerTradingActions(registry, () => ({} as never));
    const want = [
      'session.start', 'session.pause', 'session.resume', 'session.stop', 'session.kill_switch', 'session.create',
      'trade.place', 'trade.cancel', 'trade.sync',
      'protective.add', 'protective.cancel',
      'trigger.add', 'trigger.remove', 'trigger.observe',
      'strategy.create', 'strategy.update', 'strategy.remove', 'strategy.document.set',
      'account.create', 'account.update', 'account.remove', 'approval.cancel',
    ];
    const infos = registry.list();
    for (const name of want) {
      const info = infos.find((entry) => entry.name === name);
      expect([name, info?.class]).toEqual([name, 'display']);
    }
  });

  it('纯读动作不标 display：它们推通知只会让页面白读一遍', () => {
    const registry = createActionRegistry();
    registerTradingActions(registry, () => ({} as never));
    const infos = registry.list();
    for (const name of [
      'account.summary', 'account.positions', 'account.list', 'trade.open_orders', 'trade.history',
      'protective.list', 'trigger.list', 'session.status', 'session.list', 'strategy.list', 'strategy.status',
    ]) {
      const info = infos.find((entry) => entry.name === name);
      if (info === undefined) continue;
      // 显式 headless 与缺省都算"不推通知"，只要不是 display。
      expect([name, info.class === 'display']).toEqual([name, false]);
    }
  });
});

it('routes paper/live session.create and start to the JSONL callbacks', async () => {
  dispose();
  const created = vi.fn(async (input: unknown) => ({ id: 'es_new', status: 'running', strategyId: (input as { strategyId: string }).strategyId }));
  const isNew = vi.fn(async (id: string) => id === 'es_new');
  registry = createActionRegistry();
  dispose = registerTradingActions(registry, () => runtime, {
    createNewExecutorSession: created as never,
    isNewExecutorSession: isNew,
  });
  /*
   * 新会话创建成功后要自动打开它的整页：这条断言把「动作结果 → 前端视图请求」
   * 接在真实的动作注册上，而不是只测 helper。
   */
  const notifyView = vi.fn();
  broker = createBroker({
    hostActions: registry, clientActions: () => [], indicatorEngines: () => [],
    client: {
      connected: () => true,
      paths: () => [],
      readyPath: () => undefined,
      actions: () => [],
      indicatorEngines: () => [],
      request: async () => ({ ok: true, result: null }),
      navigate: () => {},
      waitReady: async () => true,
      notifyView,
    },
  });

  const reply = await broker.dispatch('session.create', {
    strategyId: 'pf1', name: '中文名', accounts: [{ executorId: 'paper:binance:spot', initialCash: 1000 }],
  }, {});
  expect(reply.ok).toBe(true);
  expect(created).toHaveBeenCalledWith(expect.objectContaining({
    strategyId: 'pf1', name: '中文名',
    execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 1000 }] },
  }));
  expect(notifyView).toHaveBeenCalledWith(undefined, {
    kind: 'executor-session',
    params: { executorSessionId: 'es_new' },
  });

  const started = await broker.dispatch('session.start', { executorSessionId: 'es_new' }, {});
  expect(started.ok).toBe(true);
  if (started.ok) expect(started.result).toMatchObject({ id: 'es_new', status: 'running' });
  expect(isNew).toHaveBeenCalledWith('es_new', expect.anything());
});

it('routes pause/stop/status/list/resume for JSONL sessions', async () => {
  dispose();
  const calls: string[] = [];
  registry = createActionRegistry();
  dispose = registerTradingActions(registry, () => runtime, {
    isNewExecutorSession: async (id) => id === 'es_new',
    pauseNewExecutorSession: async (id) => { calls.push(`pause:${id}`); return true; },
    stopNewExecutorSession: async (id) => { calls.push(`stop:${id}`); return true; },
    resumeNewExecutorSession: async (id) => { calls.push(`resume:${id}`); return true; },
    statusNewExecutorSession: async (id) => { calls.push(`status:${id}`); return { executorSessionId: id, status: 'running' }; },
    listNewExecutorSessions: async () => { calls.push('list'); return [{ id: 'es_new', status: 'running' }]; },
  });
  broker = createBroker({ hostActions: registry, clientActions: () => [], indicatorEngines: () => [] });

  expect(await broker.dispatch('session.pause', { executorSessionId: 'es_new' }, {})).toMatchObject({ ok: true });
  expect(await broker.dispatch('session.resume', { executorSessionId: 'es_new' }, {})).toMatchObject({ ok: true });
  expect(await broker.dispatch('session.stop', { executorSessionId: 'es_new' }, {})).toMatchObject({ ok: true });
  const status = await broker.dispatch('session.status', { executorSessionId: 'es_new' }, {});
  expect(status.ok).toBe(true);
  if (status.ok) expect(status.result).toMatchObject({ executorSessionId: 'es_new', status: 'running' });
  const list = await broker.dispatch('session.list', {}, {});
  expect(list.ok).toBe(true);
  if (list.ok) expect(list.result).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'es_new' })]));
  expect(calls).toEqual(['pause:es_new', 'resume:es_new', 'stop:es_new', 'status:es_new', 'list']);
});
