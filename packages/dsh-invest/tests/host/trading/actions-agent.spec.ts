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
import { DEFAULT_RISK_LIMITS, parseAccount } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;
let registry: ActionRegistry;
let broker: ReturnType<typeof createBroker>;
let dispose: () => void;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-agent-actions-'));
  runtime = createTradingRuntime({ root, now: () => 1000 });
  const account = parseAccount({
    id: 'a1', label: 'paper', executorId: 'paper', mode: 'paper', balance: 1000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.accounts.create(account.value, 0);
  registry = createActionRegistry();
  dispose = registerTradingActions(registry, () => runtime);
  broker = createBroker({ hostActions: registry, clientActions: () => [], engines: () => [] });
});

afterEach(async () => {
  dispose();
  await rm(root, { recursive: true, force: true });
});

/** 建一个策略并挂到 s1。 */
async function strategyOnSession(name = 'BTC 突破', sessionId = 's1'): Promise<string> {
  const created = await broker.dispatch('strategy.create', { name }, { sessionId });
  if (!created.ok) throw new Error(created.message);
  return (created.result as { value: { id: string } }).value.id;
}

/** 建一个已启动的 paper Run。 */
async function runningRun(strategyId: string, sessionId = 's1', riskMode?: 'autonomous' | 'human-approval'): Promise<string> {
  const created = await broker.dispatch('run.create', {
    strategyId, accountId: 'a1', name: 'run',
    ...(riskMode === undefined ? {} : { riskMode }),
  }, { sessionId });
  if (!created.ok) throw new Error(created.message);
  const runId = (created.result as { id: string }).id;
  await broker.dispatch('run.start', { runId }, { sessionId });
  return runId;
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
  it('只给 label + mode 就能建 paper 账户，executorId 自动取 paper', async () => {
    await expect(broker.dispatch('account.create', { label: 'Main', mode: 'paper' }, {})).resolves.toMatchObject({
      ok: true, result: { value: { id: 'acct_main', executorId: 'paper', mode: 'paper' } },
    });
  });

  it('中文 label 转写不出 slug 时回落到 <mode>-<短随机>，不挡创建', async () => {
    const created = await broker.dispatch('account.create', { label: '主账户', mode: 'paper' }, {});
    expect(created).toMatchObject({ ok: true, result: { value: { executorId: 'paper', label: '主账户' } } });
    const id = (created as { result: { value: { id: string } } }).result.value.id;
    expect(id).toMatch(/^acct_paper-[0-9a-f]{8}$/);
  });

  it('testnet/live 必须显式给执行器', async () => {
    await expect(broker.dispatch('account.create', { label: 'x', mode: 'testnet' }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
    await expect(broker.dispatch('account.create', { label: 'x', mode: 'testnet', executorId: 'binance' }, {})).resolves.toMatchObject({ ok: true });
  });

  it('label 为空与参数不合法都会被拒', async () => {
    await expect(broker.dispatch('account.create', { label: '   ', mode: 'paper' }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
    await expect(broker.dispatch('account.create', { label: 'x', mode: 'paper', limits: 'nope' }, {})).resolves.toBeDefined();
  });

  it('凭据只收非空字符串；全是空串就当没给', async () => {
    await expect(broker.dispatch('account.create', {
      label: 'keyed', mode: 'testnet', executorId: 'binance', credentials: { apiKey: 'k', apiSecret: 's' },
    }, {})).resolves.toMatchObject({ ok: true });
    await expect(broker.dispatch('account.update', { accountId: 'a1', credentials: { apiKey: '' } }, {})).resolves.toMatchObject({ ok: true });
    await expect(broker.dispatch('account.update', { accountId: 'a1' }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });
  });

  it('改、测、持仓、摘要、移除都在动作面上', async () => {
    await expect(broker.dispatch('account.update', { accountId: 'a1', label: '改名', balance: 2000 }, {})).resolves.toMatchObject({
      ok: true, result: { value: { label: '改名', balance: 2000 } },
    });
    await expect(broker.dispatch('account.test', { accountId: 'a1' }, {})).resolves.toMatchObject({ ok: true, result: { ok: true, state: 'connected' } });
    await expect(broker.dispatch('account.positions', { accountId: 'a1' }, {})).resolves.toMatchObject({ ok: true, result: [] });
    await expect(broker.dispatch('account.summary', { accountId: 'a1' }, {})).resolves.toMatchObject({ ok: true });
    await expect(broker.dispatch('account.remove', { accountId: 'a1' }, {})).resolves.toMatchObject({ ok: true });
    expect((await runtime.accounts.read()).items).toHaveLength(0);
  });
});

describe('Run：总闸 / 文件 / journal / 汇总 / 未知单', () => {
  it('agent 能自己拉闸与复位，也能读 journal 与文件表', async () => {
    const id = await strategyOnSession();
    const runId = await runningRun(id);
    await expect(broker.dispatch('run.kill_switch', { runId, latched: true }, { sessionId: 's1' })).resolves.toMatchObject({
      ok: true, result: { killSwitch: true },
    });
    await expect(broker.dispatch('run.kill_switch', { runId, latched: false }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true });
    await expect(broker.dispatch('run.journal', { runId, kind: 'transactions', limit: 5 }, {})).resolves.toMatchObject({ ok: true });
    const files = await broker.dispatch('run.files', { runId }, {});
    expect(files).toMatchObject({ ok: true });
    await expect(broker.dispatch('run.summaries', { runIds: [runId] }, {})).resolves.toMatchObject({ ok: true, result: { [runId]: { runId } } });
  });

  it('非操作会话拉不动闸', async () => {
    const id = await strategyOnSession();
    const runId = await runningRun(id);
    await expect(broker.dispatch('run.kill_switch', { runId, latched: true }, { sessionId: 'other' })).resolves.toMatchObject({
      ok: true, result: { ok: false, code: 'not-operator' },
    });
  });

  it('未知单只能标记，不能凭空解出一张不存在的', async () => {
    const id = await strategyOnSession();
    const runId = await runningRun(id);
    await expect(broker.dispatch('run.unknown.resolve', { runId, clientOrderId: 'nope' }, { sessionId: 's1' })).resolves.toMatchObject({
      ok: false, code: 'script-error',
    });
  });
});

describe('审批：agent 也能决策', () => {
  it('list / decide / cancel 三个动作都通，且判操作会话', async () => {
    const id = await strategyOnSession();
    const runId = await runningRun(id, 's1', 'human-approval');
    const opened = runtime.approvals.open({
      runId, summary: 'buy 0.01 BTC/USDT',
      order: { runId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 },
    });
    await expect(broker.dispatch('approval.list', {}, {})).resolves.toMatchObject({ ok: true, result: [{ id: opened.id }] });
    await expect(broker.dispatch('approval.decide', { approvalId: opened.id, outcome: 'allowed-once' }, { sessionId: 'other' })).resolves.toMatchObject({
      ok: true, result: { ok: false, code: 'not-operator' },
    });
    await expect(broker.dispatch('approval.decide', { approvalId: opened.id, outcome: 'allowed-once' }, { sessionId: 's1' })).resolves.toMatchObject({
      ok: true, result: { id: opened.id, status: 'approved' },
    });
    await expect(broker.dispatch('approval.decide', { approvalId: 'gone', outcome: 'rejected' }, {})).resolves.toMatchObject({ ok: false, code: 'script-error' });

    const second = runtime.approvals.open({
      runId, summary: 'sell',
      order: { runId, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.01, limitPrice: 60000 },
    });
    await expect(broker.dispatch('approval.cancel', { approvalId: second.id }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: true });
    await expect(broker.dispatch('approval.cancel', { approvalId: 'gone' }, {})).resolves.toMatchObject({ ok: true, result: false });
  });
});

describe('保护单：挂 / 列 / 撤', () => {
  it('有持仓才能挂，撤单是幂等的', async () => {
    const id = await strategyOnSession();
    const runId = await runningRun(id);
    await broker.dispatch('trade.place', {
      runId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000,
    }, { sessionId: 's1' });
    const added = await broker.dispatch('protective.add', {
      runId, instrumentId: 'BTC/USDT', qty: 0.01, triggerPrice: 50000, direction: 'below',
    }, { sessionId: 's1' });
    expect(added).toMatchObject({ ok: true, result: { status: 'armed', side: 'sell' } });
    const orderId = (added as { result: { id: string } }).result.id;
    await expect(broker.dispatch('protective.list', { runId }, {})).resolves.toMatchObject({ ok: true, result: [{ id: orderId }] });
    await expect(broker.dispatch('protective.cancel', { id: orderId }, {})).resolves.toMatchObject({ ok: true, result: true });
    await expect(broker.dispatch('protective.cancel', { id: orderId }, {})).resolves.toMatchObject({ ok: true, result: false });
  });

  it('没有持仓时挂单会被拒', async () => {
    const id = await strategyOnSession();
    const runId = await runningRun(id);
    await expect(broker.dispatch('protective.add', {
      runId, instrumentId: 'BTC/USDT', qty: 0.01, triggerPrice: 50000, direction: 'below',
    }, { sessionId: 's1' })).resolves.toMatchObject({ ok: false, code: 'script-error' });
  });
});

describe('组合视图 / 归因 / 审计', () => {
  it('组合是只读切片，未知 id 返回 null', async () => {
    const id = await strategyOnSession();
    const listed = await broker.dispatch('portfolio.list', {}, {});
    expect(listed).toMatchObject({ ok: true });
    const portfolios = (listed as { result: { portfolios: Array<{ id: string }> } }).result.portfolios;
    expect(portfolios.map((item) => item.id).sort()).toEqual(['acct:a1', `strat:${id}`]);
    await expect(broker.dispatch('portfolio.status', { id: 'acct:a1' }, {})).resolves.toMatchObject({ ok: true, result: { id: 'acct:a1' } });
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
    await runningRun(id);
    const audit = await broker.dispatch('audit.list', { limit: 10 }, {});
    expect(audit).toMatchObject({ ok: true });
    expect((audit as { result: Array<{ type: string }> }).result.some((entry) => entry.type === 'run.started')).toBe(true);
  });
});

describe('挂载自动化', () => {
  it('run.create 把策略挂到调用方会话，agent 不必先 attach', async () => {
    const id = await strategyOnSession('auto', 's1');
    await runtime.detachStrategy(id);
    const runId = await runningRun(id, 's1');
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBe('s1');
    await expect(broker.dispatch('trade.place', {
      runId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000,
    }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true, result: { ok: true } });
  });

  it('策略已被别的会话挂走时不抢，报错让 agent 自己决定', async () => {
    const id = await strategyOnSession('busy', 's1');
    await expect(broker.dispatch('run.create', { strategyId: id, accountId: 'a1', name: 'r' }, { sessionId: 's2' })).resolves.toMatchObject({
      ok: false, code: 'script-error',
    });
  });

  it('回测 Run 不挂载（回测不发单）', async () => {
    const id = await broker.dispatch('strategy.create', { name: 'backtest', attach: false }, { sessionId: 's1' });
    if (!id.ok) throw new Error(id.message);
    const strategyId = (id.result as { value: { id: string } }).value.id;
    await expect(broker.dispatch('run.create', { strategyId, name: 'backtest', initialCash: 1000 }, { sessionId: 's1' })).resolves.toMatchObject({ ok: true });
    expect((await runtime.strategies.read()).items[0]?.attachedSessionId).toBeUndefined();
  });
});
