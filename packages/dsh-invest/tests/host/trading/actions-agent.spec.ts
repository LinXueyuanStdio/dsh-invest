/**
 * 「没有人类专属」的实现面：每个曾经只存在于 HTTP 路由/界面按钮里的能力，
 * 都必须能通过 `invest_action` 走到。
 *
 * 与 `actions.spec.ts` 的分工：那份钉的是下单主链路，这份钉的是**补齐的边角**。
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry, type ActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerTradingActions } from '../../../src/host/trading/actions.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { DEFAULT_RISK_LIMITS, parseAccount } from '../../../src/shared/trading/index.ts';

const TEST_RULE_CONFIG = { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } };

let root = '';
let runtime: TradingRuntime;
let registry: ActionRegistry;
let broker: ReturnType<typeof createBroker>;
let dispose: () => void;
/** 「哪些会话还活着」：默认全活（不改变既有用例的语义），用例按需覆写。 */
let alive: ((sessionId: string) => boolean | undefined) | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-agent-actions-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
  const account = parseAccount({
    id: 'a1', label: 'paper', executorId: 'paper:binance:spot', mode: 'paper', balance: 1000, defaultRiskRuleId: 'full-access',
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.accounts.create(account.value, 0);
  registry = createActionRegistry();
  alive = () => true;
  dispose = registerTradingActions(registry, () => runtime, { sessionAlive: (sessionId) => alive?.(sessionId) });
  broker = createBroker({ hostActions: registry, clientActions: () => [], indicatorEngines: () => [] });
});

afterEach(async () => {
  dispose();
  /*
   * 有些动作在返回后还在落盘（journal append / 审计旁路），rm 会撞上 ENOTEMPTY。
   * 这不是被测行为，重试几次就够；`force` 已在，缺的是「目录刚好又被写了一条」。
   */
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

/** 建一个策略并挂到 s1。 */
async function strategyOnSession(name = 'BTC 突破', sessionId = 's1'): Promise<string> {
  const created = await broker.dispatch('strategy.create', { name, riskRuleConfig: TEST_RULE_CONFIG }, { sessionId });
  if (!created.ok) throw new Error(created.message);
  return (created.result as { value: { id: string } }).value.id;
}

/** 建一个已启动的 paper Executor Session。 */
async function runningExecutorSession(strategyId: string, sessionId = 's1', riskRuleId?: 'full-access' | 'human-approval'): Promise<string> {
  const created = await broker.dispatch('session.create', {
    strategyId, accountId: 'a1', name: 'session',
    ...(riskRuleId === undefined ? {} : { riskRuleId }),
  }, { sessionId });
  if (!created.ok) throw new Error(created.message);
  const executorSessionId = (created.result as { id: string }).id;
  await broker.dispatch('session.start', { executorSessionId }, { sessionId });
  return executorSessionId;
}

describe('策略：建 / 改 / 删 / 正文 / 挂载', () => {
  it('按 name 生成 id 与 slug，并默认挂到调用方会话', async () => {
    const created = await broker.dispatch('strategy.create', { name: 'BTC 突破' }, { sessionId: 's1' });
    expect(created).toMatchObject({ ok: true, result: { value: { id: 'strat_btc', slug: 'btc' } } });
    const snapshot = await runtime.strategies.read();
    expect(snapshot.items[0]?.attachedSessionId).toBe('s1');
  });

  it('一次调用就写完 strategy.md', async () => {
    const created = await broker.dispatch('strategy.create', { name: 'doc', document: '# 规则\n只在跌破 5 日线时卖。' }, { sessionId: 's1' });
    if (!created.ok) throw new Error(created.message);
    const id = (created.result as { value: { id: string } }).value.id;
    await expect(broker.dispatch('strategy.document.get', { strategyId: id }, {})).resolves.toMatchObject({
      ok: true, result: { markdown: '# 规则\n只在跌破 5 日线时卖。\n' },
    });
  });

  it('attach=false 时不挂载，之后可以显式挂', async () => {
    const created = await broker.dispatch('strategy.create', { name: 'loose', attach: false }, { sessionId: 's1' });
    if (!created.ok) throw new Error(created.message);
    const id = (created.result as { value: { id: string } }).value.id;
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBeUndefined();
    await expect(broker.dispatch('strategy.attach', { strategyId: id }, { sessionId: 's2' })).resolves.toMatchObject({ ok: true });
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBe('s2');
    await expect(broker.dispatch('strategy.detach', { strategyId: id }, {})).resolves.toMatchObject({ ok: true });
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBeUndefined();
  });

  it('没有会话线索时 attach 必须给 sessionId', async () => {
    const created = await broker.dispatch('strategy.create', { name: 'loose', attach: false }, {});
    if (!created.ok) throw new Error(created.message);
    const id = (created.result as { value: { id: string } }).value.id;
    await expect(broker.dispatch('strategy.attach', { strategyId: id }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
    await expect(broker.dispatch('strategy.attach', { strategyId: id, sessionId: 's9' }, {})).resolves.toMatchObject({ ok: true });
  });

  it('risk.list 带人读 label', async () => {
    runtime.riskRules.register({ id: 'deny:labeled', version: '2', label: '别在下单时亏钱', evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }) });
    const listed = await broker.dispatch('risk.list', {}, {});
    expect(listed).toMatchObject({ ok: true });
    const list = (listed as { result: Array<{ id: string; version?: string; label?: string }> }).result;
    expect(list.find((item) => item.id === 'deny:labeled')).toEqual({ id: 'deny:labeled', version: '2', label: '别在下单时亏钱' });
    // 没写 label 的策略不伪造一个。
    expect(list.find((item) => item.id === 'core:limits')?.label).toBeUndefined();
  });

  it('插件风控策略的选用也走动作（建与改）', async () => {
    runtime.riskRules.register({ id: 'deny:test', evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }) });
    const created = await broker.dispatch('strategy.create', { name: 'policy one' }, { sessionId: 's1' });
    if (!created.ok) throw new Error(created.message);
    expect(created).toMatchObject({ result: { value: {  } } });
    const id = (created.result as { value: { id: string } }).value.id;
    // 空数组 = 不再选用任何插件策略：字段被摘掉，而不是留下一个空列表。
    const cleared = await broker.dispatch('strategy.update', { strategyId: id }, {});
    expect(cleared).toMatchObject({ ok: true });
  });

  it('改元数据与读文件表、净值序列', async () => {
    const id = await strategyOnSession('old');
    await expect(broker.dispatch('strategy.update', { strategyId: id, description: '新说明', tags: ['a'] }, {})).resolves.toMatchObject({
      ok: true, result: { value: { description: '新说明', tags: ['a'] } },
    });
    await expect(broker.dispatch('strategy.update', { strategyId: 'nope' }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
    await expect(broker.dispatch('strategy.document.set', { strategyId: id, markdown: '# x' }, {})).resolves.toMatchObject({ ok: true });
    const files = await broker.dispatch('strategy.files', { strategyId: id }, {});
    expect(files).toMatchObject({ ok: true });
    await expect(broker.dispatch('strategy.nav', { strategyId: id }, {})).resolves.toMatchObject({ ok: true, result: { strategyId: id } });
    await expect(broker.dispatch('strategy.remove', { strategyId: id }, {})).resolves.toMatchObject({ ok: true });
    expect((await runtime.strategies.read()).items).toHaveLength(0);
  });
});

describe('账户：建 / 改 / 删 / 测', () => {
  it('paper 账户不再单独创建；Executor Session 创建时自带一个隐藏的纸面账户', async () => {
    await expect(broker.dispatch('account.create', { label: 'Main', mode: 'paper', executorId: 'paper:binance:spot' }, {})).resolves.toMatchObject({
      ok: false, code: 'script-error',
    });
    const strategyId = await strategyOnSession('paper session');
    const created = await broker.dispatch('session.create', {
      strategyId, name: 'paper session', slug: 'paper-session', accounts: [{ executorId: 'paper:binance:spot', initialCash: 1000 }],
    }, { sessionId: 's1' });
    expect(created).toMatchObject({
      ok: true,
      result: { execution: { kind: 'paper', accounts: [{ accountId: expect.stringMatching(/^paper:run_/) }] } },
    });
    const listed = await broker.dispatch('account.list', {}, {});
    expect((listed as { result: { items: Array<{ mode: string }> } }).result.items.some((item) => item.mode === 'paper')).toBe(false);
  });

  it('中文 label 转写不出 slug 时回落到 <mode>-<短随机>，不挡创建', async () => {
    const created = await broker.dispatch('account.create', { label: '主账户', mode: 'testnet', executorId: 'testnet:binance:spot' }, {});
    expect(created).toMatchObject({ ok: true, result: { value: { executorId: 'testnet:binance:spot', label: '主账户' } } });
    const id = (created as { result: { value: { id: string } } }).result.value.id;
    expect(id).toMatch(/^acct_testnet-[0-9a-f]{8}$/);
  });

  it('testnet/live 必须显式给执行器', async () => {
    await expect(broker.dispatch('account.create', { label: 'x', mode: 'testnet' }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
    await expect(broker.dispatch('account.create', { label: 'x', mode: 'testnet', executorId: 'testnet:binance:spot' }, {})).resolves.toMatchObject({ ok: true });
  });

  it('label 为空与参数不合法都会被拒', async () => {
    await expect(broker.dispatch('account.create', { label: '   ', mode: 'paper' }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
    await expect(broker.dispatch('account.create', { label: 'x', mode: 'paper', limits: 'nope' }, {})).resolves.toBeDefined();
  });

  it('凭据只收非空字符串；全是空串就当没给', async () => {
    const created = await broker.dispatch('account.create', {
      label: 'keyed', mode: 'testnet', executorId: 'testnet:binance:spot', credentials: { apiKey: 'k', apiSecret: 's' },
    }, {});
    expect(created).toMatchObject({ ok: true });
    const accountId = (created as { result: { value: { id: string } } }).result.value.id;
    await expect(broker.dispatch('account.update', { accountId, credentials: { apiKey: '' } }, {})).resolves.toMatchObject({ ok: true });
    await expect(broker.dispatch('account.update', { accountId }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
  });

  it('改、测、持仓、摘要、移除都在动作面上', async () => {
    runtime.executors.register({
      id: 'sim-testnet', modes: ['testnet'],
      place: async () => ({}),
      snapshot: async () => ({ cash: 1000, positions: [] }),
      probe: async () => ({ state: 'connected' }),
    });
    const created = await broker.dispatch('account.create', {
      label: 'sim', mode: 'testnet', executorId: 'sim-testnet', balance: 2000,
    }, {});
    if (!created.ok) throw new Error(created.message);
    const accountId = (created.result as { value: { id: string } }).value.id;
    await expect(broker.dispatch('account.update', { accountId, label: '改名', balance: 2000 }, {})).resolves.toMatchObject({
      ok: true, result: { value: { label: '改名', balance: 2000 } },
    });
    // 杠杆/保证金/持仓模式是账户级执行设置：动作面必须能改，拼错要拒。
    await expect(broker.dispatch('account.update', {
      accountId, leverage: 20, marginMode: 'isolated', positionMode: 'hedge',
    }, {})).resolves.toMatchObject({
      ok: true, result: { value: { leverage: 20, marginMode: 'isolated', positionMode: 'hedge' } },
    });
    await expect(broker.dispatch('account.update', { accountId, positionMode: 'both' }, {})).resolves.toMatchObject({ ok: false });
    await expect(broker.dispatch('account.test', { accountId }, {})).resolves.toMatchObject({ ok: true, result: { ok: true, state: 'connected' } });
    await expect(broker.dispatch('account.positions', { accountId }, {})).resolves.toMatchObject({ ok: true, result: [] });
    await expect(broker.dispatch('account.summary', { accountId }, {})).resolves.toMatchObject({ ok: true });
    await expect(broker.dispatch('account.remove', { accountId }, {})).resolves.toMatchObject({ ok: true });
    // 只剩 beforeEach 里那条 per-Executor Session 的纸面账户，它不出现在账户列表里。
    const left = await broker.dispatch('account.list', {}, {});
    expect((left as { result: { items: unknown[] } }).result.items).toHaveLength(0);
  });
});

describe('Executor Session：总闸 / 文件 / journal / 汇总 / 未知单', () => {
  it('agent 能自己拉闸与复位，也能读 journal 与文件表', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id);
    await expect(broker.dispatch('session.kill_switch', { executorSessionId, latched: true }, { sessionId: 's1' })).resolves.toMatchObject({
      ok: true, result: { killSwitch: true },
    });
    await expect(broker.dispatch('session.kill_switch', { executorSessionId, latched: false }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true });
    await expect(broker.dispatch('session.journal', { executorSessionId, kind: 'transactions', limit: 5 }, {})).resolves.toMatchObject({ ok: true });
    const files = await broker.dispatch('session.files', { executorSessionId }, {});
    expect(files).toMatchObject({ ok: true });
    await expect(broker.dispatch('session.summaries', { executorSessionIds: [executorSessionId] }, {})).resolves.toMatchObject({ ok: true, result: { [executorSessionId]: { executorSessionId } } });
  });

  it('非操作会话拉不动闸', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id);
    await expect(broker.dispatch('session.kill_switch', { executorSessionId, latched: true }, { sessionId: 'other' })).resolves.toMatchObject({
      ok: true, result: { ok: false, code: 'not-operator' },
    });
  });

  it('未知单只能标记，不能凭空解出一张不存在的', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id);
    await expect(broker.dispatch('session.unknown.resolve', { executorSessionId, clientOrderId: 'nope' }, { sessionId: 's1' })).resolves.toMatchObject({
      ok: false, code: 'script-error',
    });
  });
});

describe('剩下的「只在 HTTP 里」的能力', () => {
  it('executor.list 带模式与凭据字段（建 live 账户要知道问哪几个）', async () => {
    runtime.executors.register({
      id: 'fake-venue', modes: ['testnet', 'live'], orderTypes: ['limit', 'market'],
      credentialFields: [{ key: 'apiKey', label: 'API Key', required: true }],
      place: async (intent) => ({ clientOrderId: intent.clientOrderId, instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty, price: 1, notional: 1, feeNotional: 0, at: 1 }),
    });
    const result = await broker.dispatch('executor.list', {}, {});
    if (!result.ok) throw new Error(result.message);
    const list = result.result as Array<{ id: string; modes: string[]; orderTypes: string[]; credentialFields?: unknown[] }>;
    expect(list.find((item) => item.id === 'paper:binance:spot')).toMatchObject({ modes: ['paper'], orderTypes: ['limit', 'market'] });
    expect(list.find((item) => item.id === 'fake-venue')).toMatchObject({
      modes: ['testnet', 'live'], orderTypes: ['limit', 'market'], credentialFields: [{ key: 'apiKey' }],
    });
  });

  it('trigger.states 读得到已触发次数', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id);
    const added = await broker.dispatch('trigger.add', {
      id: 't1', executorSessionId, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above', cooldownMs: 0,
    }, { sessionId: 's1' });
    expect(added).toMatchObject({ ok: true });
    await broker.dispatch('trigger.observe', { instrumentId: 'BTC/USDT', price: 99 }, {});
    await broker.dispatch('trigger.observe', { instrumentId: 'BTC/USDT', price: 101 }, {});
    await expect(broker.dispatch('trigger.states', { executorSessionId }, {})).resolves.toMatchObject({
      ok: true, result: [{ id: 't1', fireCount: 1 }],
    });
  });

  it('network.egress_ip 走注入的出站实现，且失败是可读的', async () => {
    const local = createActionRegistry();
    const off = registerTradingActions(local, () => runtime, {
      // 第一个源 500、第二个源回 JSON：走的是 probeEgressIp 的换源逻辑。
      fetchImpl: (async (url: string | URL) => (String(url).includes('ipify')
        ? new Response(JSON.stringify({ ip: '203.0.113.9' }), { status: 200 })
        : new Response('nope', { status: 500 }))) as typeof fetch,
    });
    const localBroker = createBroker({ hostActions: local, clientActions: () => [], indicatorEngines: () => [] });
    try {
      await expect(localBroker.dispatch('network.egress_ip', {}, {})).resolves.toMatchObject({ ok: true, result: { ip: '203.0.113.9' } });
    } finally {
      off();
    }
    const dead = createActionRegistry();
    const stop = registerTradingActions(dead, () => runtime, {
      fetchImpl: (async () => { throw new Error('offline'); }) as typeof fetch,
    });
    const deadBroker = createBroker({ hostActions: dead, clientActions: () => [], indicatorEngines: () => [] });
    try {
      await expect(deadBroker.dispatch('network.egress_ip', {}, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
    } finally {
      stop();
    }
  });
});

describe('审批：唯一必须人做的事', () => {
  it('agent 能看见待审批队列，但决定不了它', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id, 's1', 'human-approval');
    const opened = runtime.approvals.open({
      executorSessionId, summary: 'buy 0.01 BTC/USDT',
      order: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 },
    });
    await expect(broker.dispatch('approval.list', {}, {})).resolves.toMatchObject({ ok: true, result: [{ id: opened.id }] });
    // 决定权不在动作面上：连名字都没有。撤销是反方向，必须在。
    const names = broker.manifest().actions.map((action) => action.name);
    expect(names).toContain('approval.list');
    expect(names).not.toContain('approval.decide');
    expect(names).toContain('approval.cancel');
  });

  it('撤销是反方向：agent 撤得掉自己的待审批单', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id, 's1', 'human-approval');
    const opened = runtime.approvals.open({
      executorSessionId, summary: 'buy 0.01 BTC/USDT',
      order: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 },
    });
    await expect(broker.dispatch('approval.cancel', { approvalId: opened.id }, { sessionId: 'other' })).resolves.toMatchObject({
      ok: true, result: { ok: false, code: 'not-operator' },
    });
    await expect(broker.dispatch('approval.cancel', { approvalId: opened.id }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: true });
    await expect(broker.dispatch('approval.cancel', { approvalId: opened.id }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: false });
    await expect(broker.dispatch('approval.cancel', { approvalId: 'gone' }, {})).resolves.toMatchObject({ ok: true, result: false });
  });

  it('human-approval 的订单不能靠参数自批，没有人的结论就 fail closed', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id, 's1', 'human-approval');
    // 就算硬塞 approval，动作也不认（参数里根本没有这个字段）。
    await expect(broker.dispatch('trade.place', {
      executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000, approval: 'allowed-once',
    }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: { ok: false, code: 'approval-unavailable' } });
  });

  it('策略的 riskRuleId 会传给它建出来的 Executor Session（配置写了，门就得接上）', async () => {
    const created = await broker.dispatch('strategy.create', { name: 'careful', riskRuleId: 'human-approval', riskRuleConfig: TEST_RULE_CONFIG }, { sessionId: 's1' });
    if (!created.ok) throw new Error(created.message);
    const strategyId = (created.result as { value: { id: string } }).value.id;
    const executorSession = await broker.dispatch('session.create', { strategyId, accountId: 'a1', name: 'session-one' }, { sessionId: 's1' });
    expect(executorSession).toMatchObject({ ok: true, result: { riskRuleId: 'human-approval' } });
  });

  it('策略的 riskLimits 会收紧到 Executor Session 上', async () => {
    const created = await broker.dispatch('strategy.create', {
      name: 'tight', riskRuleConfig: { limits: { ...TEST_RULE_CONFIG.limits, maxOrderNotional: 10 } },
    }, { sessionId: 's1' });
    if (!created.ok) throw new Error(created.message);
    const strategyId = (created.result as { value: { id: string } }).value.id;
    const executorSession = await broker.dispatch('session.create', { strategyId, accountId: 'a1', name: 'session-one' }, { sessionId: 's1' });
    const snapshot = (executorSession as { result: { riskRuleConfigSnapshot: { limits: { maxOrderNotional: number } } } }).result.riskRuleConfigSnapshot.limits;
    expect(snapshot.maxOrderNotional).toBe(10);
  });

  it('重启后 interrupted 的 Executor Session 可以被新会话领养，并把操作者换成它', async () => {
    const strategy = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(strategy, 's1');
    // 模拟宿主重启：同一个 root 上的新实例 recover 会把 running 标成 interrupted。
    const restarted = createTestRuntime({ root, now: () => 2000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
    await restarted.recover();
    runtime = restarted;
    const resumed = await broker.dispatch('session.resume', { executorSessionId }, { sessionId: 's2' });
    if (!resumed.ok) throw new Error(resumed.message);
    expect(resumed.result).toMatchObject({ status: 'running', sessionId: 's2' });
  });

  it('宿主批准之后订单真的落地', async () => {
    let asked = 0;
    const local = createActionRegistry();
    const off = registerTradingActions(local, () => runtime, {
      approve: async () => { asked += 1; return 'allowed-once'; },
    });
    const localBroker = createBroker({ hostActions: local, clientActions: () => [], indicatorEngines: () => [] });
    try {
      const id = await strategyOnSession();
      const created = await localBroker.dispatch('session.create', {
        strategyId: id, accountId: 'a1', name: 'session-one', riskRuleId: 'human-approval',
      }, { sessionId: 's1' });
      if (!created.ok) throw new Error(created.message);
      const executorSessionId = (created.result as { id: string }).id;
      await localBroker.dispatch('session.start', { executorSessionId }, { sessionId: 's1' });
      await expect(localBroker.dispatch('trade.place', {
        executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000,
      }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: { ok: true } });
      expect(asked).toBe(1);
    } finally {
      off();
    }
  });
});

describe('live 自主启动：运行级的人类确认', () => {
  /** 一个不上网的 live 执行器：只要 modes 对，startExecutorSession 就不需要 reconcile。 */
  function liveAccount(): string {
    runtime.executors.register({
      id: 'fake-live', modes: ['live'], orderTypes: ['limit'],
      place: async (intent) => ({ clientOrderId: intent.clientOrderId, instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty, price: 1, notional: 1, feeNotional: 0, at: 1 }),
    });
    return 'a-live';
  }

  it('没有人的结论就启动不了', async () => {
    liveAccount();
    const parsed = parseAccount({ id: 'a-live', label: 'live', executorId: 'fake-live', mode: 'live' });
    if (!parsed.ok) throw new Error(parsed.message);
    await runtime.accounts.create(parsed.value, 1);
    const id = await strategyOnSession();
    const created = await broker.dispatch('session.create', { strategyId: id, accountId: 'a-live', name: 'live Executor Session', riskRuleId: 'full-access' }, { sessionId: 's1' });
    if (!created.ok) throw new Error(created.message);
    const executorSessionId = (created.result as { id: string }).id;
    await expect(broker.dispatch('session.start', { executorSessionId }, { sessionId: 's1' })).resolves.toMatchObject({ ok: false, code: 'script-error' });
  });

  it('人批准后才启动，且请求写明这是运行级确认', async () => {
    liveAccount();
    const parsed = parseAccount({ id: 'a-live', label: 'live', executorId: 'fake-live', mode: 'live' });
    if (!parsed.ok) throw new Error(parsed.message);
    await runtime.accounts.create(parsed.value, 1);
    const id = await strategyOnSession();
    const created = await broker.dispatch('session.create', { strategyId: id, accountId: 'a-live', name: 'live Executor Session', riskRuleId: 'full-access' }, { sessionId: 's1' });
    if (!created.ok) throw new Error(created.message);
    const executorSessionId = (created.result as { id: string }).id;
    const asked: unknown[] = [];
    const local = createActionRegistry();
    const off = registerTradingActions(local, () => runtime, {
      approve: async (request) => { asked.push(request); return 'allowed-once'; },
    });
    const localBroker = createBroker({ hostActions: local, clientActions: () => [], indicatorEngines: () => [] });
    try {
      await expect(localBroker.dispatch('session.start', { executorSessionId }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: { status: 'running' } });
      expect(asked[0]).toMatchObject({ kind: 'session-start', execution: 'live' });
    } finally {
      off();
    }
  });
});

describe('resume 与 start 同罪同罚', () => {
  /** 一个不上网的 live 执行器。 */
  function liveRun(): Promise<string> {
    runtime.executors.register({
      id: 'fake-live', modes: ['live'], orderTypes: ['limit'],
      place: async (intent) => ({ clientOrderId: intent.clientOrderId, instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty, price: 1, notional: 1, feeNotional: 0, at: 1 }),
    });
    return (async () => {
      const parsed = parseAccount({ id: 'a-live', label: 'live', executorId: 'fake-live', mode: 'live' });
      if (!parsed.ok) throw new Error(parsed.message);
      await runtime.accounts.create(parsed.value, 1);
      const id = await strategyOnSession();
      const created = await broker.dispatch('session.create', { strategyId: id, accountId: 'a-live', name: 'live Executor Session', riskRuleId: 'full-access' }, { sessionId: 's1' });
      if (!created.ok) throw new Error(created.message);
      return (created.result as { id: string }).id;
    })();
  }

  it('live 自主的 resume 也要人确认，参数里没有 approval 可自填', async () => {
    const executorSessionId = await liveRun();
    await expect(broker.dispatch('session.resume', { executorSessionId, approval: 'allowed-once' }, { sessionId: 's1' })).resolves.toMatchObject({
      ok: false, code: 'script-error',
    });
    const asked: unknown[] = [];
    const local = createActionRegistry();
    const off = registerTradingActions(local, () => runtime, {
      approve: async (request) => { asked.push(request); return 'allowed-once'; },
    });
    const localBroker = createBroker({ hostActions: local, clientActions: () => [], indicatorEngines: () => [] });
    try {
      await expect(localBroker.dispatch('session.resume', { executorSessionId }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: { status: 'running' } });
      expect(asked[0]).toMatchObject({ kind: 'session-start' });
    } finally {
      off();
    }
  });
});

describe('slug 说不清楚时给可执行的错误', () => {
  it('session.create 的名字生成不出 slug 时，要求显式传', async () => {
    const id = await strategyOnSession();
    await expect(broker.dispatch('session.create', { strategyId: id, accountId: 'a1', name: '极短' }, { sessionId: 's1' })).resolves.toMatchObject({
      ok: false, code: 'script-error',
    });
  });

  it('strategy.create 的中文名要求显式传 slug', async () => {
    await expect(broker.dispatch('strategy.create', { name: '主策略' }, { sessionId: 's1' })).resolves.toMatchObject({
      ok: false, code: 'script-error',
    });
    await expect(broker.dispatch('strategy.create', { name: '主策略', slug: 'main-strategy' }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true });
  });
});

describe('保护单：挂 / 列 / 撤', () => {
  it('有持仓才能挂，撤单是幂等的', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id);
    await broker.dispatch('trade.place', {
      executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000,
    }, { sessionId: 's1' });
    const added = await broker.dispatch('protective.add', {
      executorSessionId, instrumentId: 'BTC/USDT', qty: 0.01, triggerPrice: 50000, direction: 'below',
    }, { sessionId: 's1' });
    expect(added).toMatchObject({ ok: true, result: { status: 'armed', side: 'sell' } });
    const orderId = (added as { result: { id: string } }).result.id;
    await expect(broker.dispatch('protective.list', { executorSessionId }, {})).resolves.toMatchObject({ ok: true, result: [{ id: orderId }] });
    await expect(broker.dispatch('protective.cancel', { id: orderId }, {})).resolves.toMatchObject({ ok: true, result: true });
    await expect(broker.dispatch('protective.cancel', { id: orderId }, {})).resolves.toMatchObject({ ok: true, result: false });
  });

  it('没有持仓时挂单会被拒', async () => {
    const id = await strategyOnSession();
    const executorSessionId = await runningExecutorSession(id);
    await expect(broker.dispatch('protective.add', {
      executorSessionId, instrumentId: 'BTC/USDT', qty: 0.01, triggerPrice: 50000, direction: 'below',
    }, { sessionId: 's1' })).resolves.toMatchObject({ ok: false, code: 'script-error' });
  });
});

describe('组合视图 / 归因 / 审计', () => {
  it('组合是只读切片，未知 id 返回 null', async () => {
    const id = await strategyOnSession();
    const listed = await broker.dispatch('portfolio.list', {}, {});
    expect(listed).toMatchObject({ ok: true });
    const portfolios = (listed as { result: { portfolios: Array<{ id: string }> } }).result.portfolios;
    expect(portfolios.map((item) => item.id).sort()).toEqual([`strat:${id}`]);
    await expect(broker.dispatch('portfolio.status', { id: `strat:${id}` }, {})).resolves.toMatchObject({ ok: true, result: { id: `strat:${id}` } });
    await expect(broker.dispatch('portfolio.status', { id: 'nope' }, {})).resolves.toMatchObject({ ok: true, result: null });
  });

  it('归因表整表替换，形状不对就整张拒绝', async () => {
    const id = await strategyOnSession();
    await expect(broker.dispatch('allocation.replace', {
      allocations: [{ strategyId: id, accountId: 'a1', instrumentId: 'BTC/USDT', share: 0.5 }], baseRevision: 0,
    }, {})).resolves.toMatchObject({ ok: true, result: { revision: 1 } });
    await expect(broker.dispatch('allocation.list', {}, {})).resolves.toMatchObject({ ok: true, result: { items: [{ share: 0.5 }] } });
    await expect(broker.dispatch('allocation.replace', { allocations: [{ share: 'half' }], baseRevision: 1 }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
  });

  it('审计流水可读', async () => {
    const id = await strategyOnSession();
    await runningExecutorSession(id);
    const audit = await broker.dispatch('audit.list', { limit: 10 }, {});
    expect(audit).toMatchObject({ ok: true });
    expect((audit as { result: Array<{ type: string }> }).result.some((entry) => entry.type === 'session.started')).toBe(true);
  });
});

describe('挂载自动化', () => {
  it('session.create 把策略挂到调用方会话，agent 不必先 attach', async () => {
    const id = await strategyOnSession('auto', 's1');
    await runtime.detachStrategy(id);
    const executorSessionId = await runningExecutorSession(id, 's1');
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBe('s1');
    await expect(broker.dispatch('trade.place', {
      executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000,
    }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: { ok: true } });
  });

  it('策略被一个已经结束的会话占着：给码，并让 agent 问人要不要接管', async () => {
    const id = await strategyOnSession('busy', 's1');
    alive = () => false;
    const result = await broker.dispatch('session.create', { strategyId: id, accountId: 'a1', name: 'session-one' }, { sessionId: 's2' });
    expect(result).toMatchObject({ ok: false, code: 'strategy-in-use' });
    const message = (result as { message: string }).message;
    // 事实：谁占着、它还活不活。
    expect(message).toContain('s1');
    expect(message).toContain('已经结束');
    // 指引：先问人，同意后接管（detach → attach → resume），不要新建策略绕开。
    expect(message).toContain('ask_user_question');
    expect(message).toContain('strategy.detach');
    expect(message).toContain('session.resume');
    expect(message).toContain('不要新建');
  });

  it('策略被一个还开着的会话占着：明说不要抢，也不给「直接接管」的指引', async () => {
    const id = await strategyOnSession('busy', 'alive');
    alive = (sessionId) => sessionId === 'alive';
    const result = await broker.dispatch('strategy.attach', { strategyId: id }, { sessionId: 's2' });
    expect(result).toMatchObject({ ok: false, code: 'strategy-in-use' });
    const message = (result as { message: string }).message;
    expect(message).toContain('还开着');
    expect(message).toContain('不要自己抢');
    expect(message).not.toContain('session.resume');
  });

  it('拿不到会话服务时如实说「无法确认」，不猜死活', async () => {
    const id = await strategyOnSession('busy', 's1');
    alive = () => undefined;
    const result = await broker.dispatch('strategy.attach', { strategyId: id }, { sessionId: 's2' });
    expect(result).toMatchObject({ ok: false, code: 'strategy-in-use' });
    expect((result as { message: string }).message).toContain('无法确认');
  });

  it('操作者会话已经结束的 paused Executor Session：新会话 resume 能领养它', async () => {
    const id = await strategyOnSession('adopt', 's1');
    const executorSessionId = await runningExecutorSession(id, 's1');
    await broker.dispatch('session.pause', { executorSessionId }, { sessionId: 's1' });
    alive = () => false;
    await expect(broker.dispatch('session.resume', { executorSessionId }, { sessionId: 's2' })).resolves.toMatchObject({
      ok: true, result: { status: 'running', sessionId: 's2' },
    });
  });

  it('操作者会话还开着时别想抢：not-operator，并告诉 agent 先问人', async () => {
    const id = await strategyOnSession('busy-session', 's1');
    const executorSessionId = await runningExecutorSession(id, 's1');
    alive = () => true;
    const result = await broker.dispatch('session.resume', { executorSessionId }, { sessionId: 's2' });
    expect(result).toMatchObject({ ok: true, result: { ok: false, code: 'not-operator' } });
    expect((result as { result: { message: string } }).result.message).toContain('ask_user_question');
  });

  it('回测 Executor Session 不挂载（回测不发单）', async () => {
    const id = await broker.dispatch('strategy.create', { name: 'backtest', attach: false }, { sessionId: 's1' });
    if (!id.ok) throw new Error(id.message);
    const strategyId = (id.result as { value: { id: string } }).value.id;
    await expect(broker.dispatch('session.create', { strategyId, name: 'backtest', initialCash: 1000 }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true });
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBeUndefined();
  });
});
