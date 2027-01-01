import { afterEach, expect, it, vi } from 'vitest';
import { createExecutorSessionApi, type ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createExecutorBridge } from 'dsh-invest-executor-bridge';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { registerInvestActionTool, type InvestActionToolDefinition } from '../../../src/host/actions/tool.ts';
import { registerExecutorBridgeActions } from '../../../src/host/trading/executor-actions.ts';
import { createReadOnlySessionSource } from '../../../src/host/trading/executor-session-source.ts';
import { parseExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { createAutomationHost } from '../../../src/host/trading/automation-host.ts';
import { createAutomationCapital } from '../../../src/host/trading/automation-capital.ts';
import { confirmLiveAutomation } from '../../../src/host/trading/automation-approval.ts';
import type { TradingExecutor } from '../../../src/host/trading/executors.ts';
import { createExecutorSessionHost } from '../../../src/host/trading/executor-session-host.ts';
import { createExecutorRouteHandler } from '../../../src/host/trading/executor-api-host.ts';
import { createExecutorApprovalBroker } from '../../../src/host/trading/executor-approval-broker.ts';
import { createExecutorRiskGate } from '../../../src/host/trading/executor-session-risk.ts';
import { adaptTradingExecutor } from '../../../src/host/trading/executor-adapter.ts';
import type { LiveBarEvent } from '../../../src/host/feed/live.ts';
import type { OrderIntent } from '../../../src/shared/trading/types.ts';

const instrument = { venue: 'demo', ticker: 'ABC', market: 'spot' };
const grid = {
  id: '29a4da18-cbf8-4064-ab49-dfca56cb4a71', accountId: 'acc', instrument,
  plan: { kind: 'grid', lower: 10, upper: 12, levels: 1, cycles: 1, qty: 2 },
};
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of cleanup.splice(0)) await dispose();
  vi.useRealTimers();
});

// 保留会话、调度、风控、审批与适配器，只替换行情、交易所和存储。
async function setup(mode: 'live' | 'paper' = 'paper', market = 'spot') {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  const session = mode === 'live' ? 'live' : 'exs_auto';
  const persistence = createMemoryExecutorSessionPersistence();
  const broker = createExecutorApprovalBroker();
  const executorId = mode + ':demo:' + market;
  const account = { accountId: 'acc', accountRef: 'ref', venue: 'demo', mode };
  const riskMode = mode === 'live' ? 'human-approval' : 'full-access';
  const orders: OrderIntent[] = [];
  const inverse = market.startsWith('inverse');
  const kind = market === 'spot' ? 'spot' : 'perp';
  const wallet = {
    afterIntent: undefined as (() => Promise<void>) | undefined,
    qty: 0, leverage: 2, cash: 1000, volumes: [1, 3, 2],
    sellable: undefined as number | undefined, beforeRiskSnapshot: undefined as (() => Promise<void>) | undefined,
  };
  const tradingAccount = { id: 'acc', label: 'Demo', executorId, mode, defaultRiskRuleId: riskMode, createdAt: 0, updatedAt: 0 };
  const valuation = (qty: number, price: number) => inverse ? qty * 20 : qty * price;
  const snapshot = async () => ({
    cash: wallet.cash, equity: wallet.cash, availableCash: wallet.cash,
    positions: wallet.qty ? [{
      instrument: { ...instrument, market }, qty: wallet.qty, avgPrice: 10, markPrice: 10,
      notional: valuation(Math.abs(wallet.qty), 10), leverage: wallet.leverage,
      ...(wallet.sellable === undefined ? {} : { sellableQty: wallet.sellable }),
    }] : [],
  });
  const trading: TradingExecutor = {
    id: executorId, modes: [mode], marketType: market, venue: 'demo', snapshot,
    settleCurrency: inverse ? 'BTC' : 'USD',
    riskNotional: (_, _side, qty, price) => valuation(qty, price),
    async orderForm() {
      return {
        currency: 'USD', settlement: { days: 0, currency: inverse ? 'BTC' : 'USD' },
        entries: [{ type: 'limit', fields: ['price', 'leverage', 'reduceOnly'] }],
        quantity: { unit: inverse ? 'contract' : 'coin', step: 1, minQty: 1, inverse, contractSize: inverse ? 20 : 1 },
        price: { tick: 0.5 }, leverage: { min: 1, max: 10, step: 1 },
      };
    },
    async previewOrder(order) {
      if (order.type !== 'limit') throw new Error('expected limit');
      return { qty: order.qty, price: order.limitPrice, notional: valuation(order.qty, order.limitPrice) };
    },
    async place(order) {
      orders.push(order);
      if (order.type !== 'limit') throw new Error('expected limit');
      wallet.qty += (order.side === 'buy' ? 1 : -1) * order.qty;
      return { qty: order.qty, price: order.limitPrice, notional: valuation(order.qty, order.limitPrice) };
    },
  };
  const host = createExecutorSessionHost({
    persistence,
    scheduleOf: () => ({ kind: 'every', everyMs: 300_000 }),
    buildExecutors: (_, append) => [adaptTradingExecutor({
      executorId, executorSessionId: session, mode, pluginId: 'demo', kind, account,
      async append(event) {
        await append(event);
        if (event.type === 'order/intent') await wallet.afterIntent?.();
      },
      tradingAccount, trading, marketType: market,
      dispatchAutomation: (id, order, send) => control.dispatch(session, id, order, send),
    })],
    gatesOf: (handle) => ({
      risk: createExecutorRiskGate({
        sessionOfTarget: () => session, headerOf: () => handle.header, eventsOf: () => persistence.read(session),
        pricingOf: async () => ({
          state: 'connected', market, canonicalTicker: trading.canonicalTicker,
          snapshot: async () => { await wallet.beforeRiskSnapshot?.(); return snapshot(); },
          amount: (_, _side, qty, price) => valuation(qty, price),
        }),
      }),
      approval: broker.gateFor(session),
    }),
    onAttach: ({ id }) => control.attach(id),
    onDetach: (id) => control.detach(id),
  });
  let receive: ((event: LiveBarEvent) => void) | undefined;
  const control = createAutomationHost({
    host, persistence, warn: () => {}, marketOf: () => market,
    canonicalTicker: (_, ticker) => trading.canonicalTicker?.(ticker) ?? ticker,
    capital: createAutomationCapital({
      open: async () => ({ trading, tradingAccount }),
      bars: async (_, intervalMs) => [...wallet.volumes, 999].map((volume, i) => ({
        time: Date.now() - (wallet.volumes.length - i) * intervalMs, open: 1, high: 1, low: 1, close: 1, volume,
      })),
    }),
    live: () => ({
      subscribe(query, callback) {
        receive = callback;
        return { query, transport: () => 'polling', stop: () => { receive = undefined; } };
      },
    }),
  });
  cleanup.push(async () => { control.dispose(); await host.dispose(); });
  await host.create(parseExecutorSessionHeader({
    v: 4, kind: 'header', sessionId: session, seq: 0, createdAt: Date.now(), by: 'human', timezone: 'UTC',
    restore: 'auto', generation: 1, agents: [], ...(mode === 'live' ? { purpose: 'live' } : {}),
    accounts: [{ ...account, executorId, pluginId: 'demo', kind, instruments: [] }],
    policies: { risk: { version: 1, value: { mode: riskMode } } },
  }), 'human');
  async function request(input?: unknown) {
    let reply = '';
    const response = { statusCode: 0, setHeader() {}, write() {}, end(text?: string) { reply = text ?? ''; } };
    const handle = createExecutorRouteHandler({
      api: {} as ExecutorSessionApi, body: async () => input, automations: async () => control,
    });
    await handle({ method: input === undefined ? 'GET' : 'POST' }, response, '/executor-sessions/' + session + '/automations');
    return { status: response.statusCode, ...JSON.parse(reply) };
  }
  return {
    session, host, control, broker, orders, request, wallet, persistence, trading,
    listening: () => receive !== undefined,
    bar(time: number, close: number, closed = false) {
      receive?.({ bar: { time, close, open: close, high: close, low: close }, closed, transport: 'polling' });
    },
  };
}

it('restores the filled grid leg and submits its sell only once through the session loop', async () => {
  const { request, host, session, orders } = await setup();
  expect(await request({ action: 'start', ...grid })).toMatchObject({ status: 200, item: { status: 'running' } });
  await vi.advanceTimersByTimeAsync(1100);
  expect(orders).toMatchObject([{ side: 'buy', qty: 2, limitPrice: 10 }]);
  await host.close(session);
  await vi.advanceTimersByTimeAsync(5000);
  expect(orders).toHaveLength(1);
  await host.open(session);
  await vi.advanceTimersByTimeAsync(4000);
  expect(orders).toMatchObject([{ side: 'buy' }, { side: 'sell', qty: 2, limitPrice: 12 }]);
  expect(await request()).toMatchObject({ items: [{ status: 'completed' }] });
});

it('requires live confirmation and refuses an approval issued after the plan was stopped', async () => {
  const { request, broker, session, orders, host } = await setup('live');
  expect(await request({ action: 'start', ...grid })).toMatchObject({ status: 400, code: 'live-confirm-required' });
  expect(await request({ action: 'start', ...grid, confirmLive: true })).toMatchObject({ status: 200 });
  await vi.advanceTimersByTimeAsync(2100);
  const [actionId] = broker.pending(session);
  expect(actionId).toBeTruthy();
  expect(orders).toHaveLength(0);
  expect(await request({ action: 'stop', id: grid.id })).toMatchObject({ item: { status: 'stopped' } });
  expect(broker.decide(session, actionId!, 'approved')).toBe(true);
  await vi.advanceTimersByTimeAsync(3000);
  expect(orders).toHaveLength(0);
  expect(await host.read(session)).toContainEqual(expect.objectContaining({
    type: 'risk/assess', data: expect.objectContaining({ reason: 'automation-inactive' }),
  }));
});

it('uses the risk engine instrument key to reject aliases of an already running grid', async () => {
  const { request } = await setup();
  const first = { ...grid, action: 'start', instrument: { ...instrument, ticker: 'ABC/USD' } };
  expect(await request(first)).toMatchObject({ status: 200 });
  const second = { ...first, id: 'f' + grid.id.slice(1), instrument: { ...instrument, ticker: 'abcusd' } };
  expect(await request(second)).toMatchObject({ status: 400, code: 'automation-conflict' });
});

it('keeps the live limit order behind the normal approval gate and reports completed progress', async () => {
  const { request, broker, session, orders } = await setup('live');
  const input = { action: 'start', ...grid, confirmLive: true,
    plan: { kind: 'dca', qty: 1, price: 10, intervalMs: 1000, count: 1 } };
  await Promise.all([request(input), request(input)]);
  await vi.advanceTimersByTimeAsync(2100);
  expect(broker.pending(session)).toHaveLength(1);
  expect(orders).toHaveLength(0);
  expect(await request()).toMatchObject({ items: [{ progress: { filled: 0, pending: 1 } }] });
  expect(broker.decide(session, broker.pending(session)[0]!, 'approved')).toBe(true);
  await vi.advanceTimersByTimeAsync(4000);
  expect(orders).toMatchObject([{ side: 'buy', limitPrice: 10, qty: 1 }]);
  expect(await request()).toMatchObject({ items: [{ status: 'completed', progress: { filled: 1, pending: 0 } }] });
});

it('blocks an oversized slice before the venue receives the order', async () => {
  const { request, orders } = await setup();
  const plan = { kind: 'twap', side: 'buy', qty: 50, price: 10, intervalMs: 1000, count: 2 };
  expect(await request({ action: 'start', ...grid, plan })).toMatchObject({ status: 200 });
  await vi.advanceTimersByTimeAsync(4100);
  expect(orders).toHaveLength(0);
  expect(await request()).toMatchObject({ items: [{ status: 'blocked' }] });
});

function derivative(market: string, direction: 'long' | 'short') {
  return { ...grid, instrument: { ...instrument, market },
    contract: { direction, leverage: 2, reduceOnly: false }, budget: 40 };
}

it.each(['linear-usdt', 'inverse-btc'])('opens and closes both directions with the correct margin basis for %s', async (market) => {
  const { request, orders, wallet } = await setup('paper', market);
  const inverse = market === 'inverse-btc';
  for (const direction of ['long', 'short'] as const) {
    const short = direction === 'short';
    const command = { ...derivative(market, direction), id: (short ? 'b' : 'a') + grid.id.slice(1) };
    const { preview } = await request({ action: 'preview', ...command });
    expect(preview).toMatchObject({ notional: inverse ? 40 : short ? 24 : 20, reserved: inverse ? 2 : 20,
      currency: 'USD', reserveCurrency: inverse ? 'BTC' : 'USD', unit: inverse ? 'contract' : 'coin' });
    expect(await request({ action: 'start', ...command, reviewed: preview })).toMatchObject({ status: 200 });
    await vi.advanceTimersByTimeAsync(3500);
    expect(orders.slice(-2)).toMatchObject([
      { side: short ? 'sell' : 'buy', leverage: 2, limitPrice: short ? 12 : 10 },
      { side: short ? 'buy' : 'sell', leverage: 2, limitPrice: short ? 10 : 12, reduceOnly: true },
    ]);
    expect(wallet.qty).toBe(0);
  }
  expect(orders).toHaveLength(4);
});

it('enforces shared capital across different symbols and releases the budget on stop', async () => {
  const { request, orders, wallet } = await setup('paper', 'linear-usdt');
  wallet.cash = 30;
  const command = derivative('linear-usdt', 'long');
  const { preview } = await request({ action: 'preview', ...command });
  expect(await request({ action: 'start', ...command, reviewed: preview })).toMatchObject({ status: 200 });
  const other = { ...command, action: 'preview', id: 'c' + grid.id.slice(1), instrument: { ...command.instrument, ticker: 'DEF' } };
  expect(await request(other)).toMatchObject({ code: 'insufficient-capital' });
  await request({ action: 'stop', id: grid.id });
  expect(await request(other)).toMatchObject({ status: 200 });
  expect(await request({ ...other, budget: 5 })).toMatchObject({ code: 'budget-exceeded' });
  expect(await request({ ...other, contract: { ...command.contract, leverage: 11 } })).toMatchObject({ code: 'leverage-unavailable' });
  expect(await request({ ...other, plan: { ...grid.plan, lower: 9.99 } })).toMatchObject({ code: 'price-not-on-step' });
  expect(orders).toHaveLength(0);
});

it('keeps upstream request details out of failed previews', async () => {
  const { request, trading, orders } = await setup('live', 'linear-usdt');
  vi.spyOn(trading, 'previewOrder').mockRejectedValue(new Error('private request metadata'));
  const response = await request({ action: 'preview', ...derivative('linear-usdt', 'long') });
  expect(response).toMatchObject({ status: 400, code: 'preview-unavailable' });
  expect(JSON.stringify(response)).not.toContain('private request metadata');
  expect(orders).toHaveLength(0);
});

it('freezes VWAP lots from closed volumes and rejects a changed profile before starting', async () => {
  const { request, wallet, orders } = await setup('paper', 'linear-usdt');
  const command = { ...derivative('linear-usdt', 'short'), budget: 100,
    plan: { kind: 'vwap', qty: 6, count: 3, intervalMs: 60000, price: 10, side: 'sell' } };
  const { preview } = await request({ action: 'preview', ...command });
  expect(preview.plan.slices).toEqual([1, 3, 2]);
  wallet.volumes = [3, 2, 1];
  expect(await request({ action: 'start', ...command, reviewed: preview })).toMatchObject({ code: 'preview-changed' });
  wallet.volumes = [1, 3, 2];
  expect(await request({ action: 'start', ...command, reviewed: preview })).toMatchObject({ status: 200 });
  wallet.volumes = [];
  await vi.advanceTimersByTimeAsync(124000);
  expect(orders.map((order) => order.qty)).toEqual([1, 3, 2]);
  expect(orders.every((order) => order.side === 'sell' && order.leverage === 2)).toBe(true);
});

it.each([
  { qty: -1, leverage: 2, reason: 'opposite-position' },
  { qty: 1, leverage: 4, reason: 'leverage-unavailable' },
])('blocks $reason both before and after a live approval', async ({ qty, leverage, reason }) => {
  const { request, session, broker, wallet, orders, host } = await setup('live', 'linear-usdt');
  const command = derivative('linear-usdt', 'long');
  Object.assign(wallet, { qty, leverage });
  expect(await request({ action: 'preview', ...command })).toMatchObject({ code: reason });
  wallet.qty = 0;
  const { preview } = await request({ action: 'preview', ...command });
  expect(await request({ action: 'start', ...command, reviewed: preview, confirmLive: true })).toMatchObject({ status: 200 });
  await vi.advanceTimersByTimeAsync(1500);
  wallet.qty = qty;
  expect(broker.decide(session, broker.pending(session)[0]!, 'approved')).toBe(true);
  await vi.advanceTimersByTimeAsync(2500);
  expect(orders).toHaveLength(0);
  expect(await host.read(session)).toContainEqual(expect.objectContaining({
    type: 'risk/assess', data: expect.objectContaining({ reason }),
  }));
});

it('rechecks external short holdings after approval and never turns a reduce-only buy into a long', async () => {
  const { request, session, broker, wallet, orders } = await setup('live', 'linear-usdt');
  const command = { ...derivative('linear-usdt', 'short'),
    contract: { direction: 'short', leverage: 2, reduceOnly: true },
    plan: { kind: 'twap', side: 'buy', price: 10, qty: 1, count: 2, intervalMs: 1000 } };
  expect(await request({ action: 'preview', ...command })).toMatchObject({ code: 'invalid-reduce-only' });
  wallet.qty = -2;
  const { preview } = await request({ action: 'preview', ...command });
  expect(preview.reserved).toBe(0);
  await request({ action: 'start', ...command, reviewed: preview, confirmLive: true });
  await vi.advanceTimersByTimeAsync(1500);
  expect(broker.decide(session, broker.pending(session)[0]!, 'approved')).toBe(true);
  await vi.advanceTimersByTimeAsync(1500);
  expect(orders).toMatchObject([{ side: 'buy', reduceOnly: true, qty: 1 }]);
  wallet.qty = 0;
  expect(broker.decide(session, broker.pending(session)[0]!, 'approved')).toBe(true);
  await vi.advanceTimersByTimeAsync(2500);
  expect(orders).toHaveLength(1);
  expect(await request()).toMatchObject({ items: [{ status: 'blocked' }] });
});

it('routes a chat preview through invest_action, then requires live confirmation and a separate order decision', async () => {
  const { session, host, persistence, control, orders, broker } = await setup('live', 'linear-usdt');
  await host.link(session, { kind: 'agent', agentSessionId: 'chat' });
  const api = createExecutorSessionApi({
    sessions: createReadOnlySessionSource({ host, persistence }),
    bridge: createExecutorBridge(host.composeOf(session)!), now: Date.now,
  });
  const hostActions = createActionRegistry();
  const ask = vi.fn(async ({ questions: [question] }: { questions: [{ id: string; options: [{ label: string }] }] }) =>
    ({ answers: [{ id: question.id, selected: [question.options[0].label] }] }));
  const dispose = registerExecutorBridgeActions(hostActions, async () => api, {
    automationsFor: async () => control,
    confirmLiveAutomation: (context, input) => confirmLiveAutomation({ get: () => ({}) }, { ask }, context, input),
  });
  const tools: InvestActionToolDefinition[] = [];
  const unregister = registerInvestActionTool({
    register(tool) { tools.push(tool); return () => {}; },
  }, createBroker({ hostActions, clientActions: () => [] }));
  cleanup.push(async () => { unregister(); dispose(); });
  const tool = tools.find((item) => item.name === 'invest_action')!;
  const call = (name: string, args: unknown) => tool.execute({ name: 'executor.automation.' + name, args },
    { agent: { session: { id: 'chat' } } });
  const { id: automationId, ...input } = derivative('linear-usdt', 'short');
  const args = { executorSessionId: session, automationId, ...input };
  const preview = await call('preview', args);
  expect(preview).toMatchObject({ ok: true, result: { reserved: 20 } });
  expect(ask).not.toHaveBeenCalled();
  expect(orders).toHaveLength(0);
  const reviewed = JSON.parse(JSON.stringify(preview.ok && preview.result));
  expect(await call('start', { ...args, reviewed })).toMatchObject({ ok: true, result: { status: 'running' } });
  expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1500);
  expect(orders).toHaveLength(0);
  expect(broker.decide(session, broker.pending(session)[0]!, 'approved')).toBe(true);
  await vi.advanceTimersByTimeAsync(1500);
  expect(orders).toMatchObject([{ side: 'sell', qty: 2, leverage: 2 }]);
  expect(await call('stop', { executorSessionId: session, automationId })).toMatchObject({ ok: true, result: { status: 'stopped' } });
});

it('accepts only an explicit human response to the live strategy review', async () => {
  const { request, orders } = await setup('live', 'inverse-btc');
  const { preview } = await request({ action: 'preview', ...derivative('inverse-btc', 'short') });
  const context = { sessionId: 'chat' };
  const input = { executorSessionId: 'live', preview };
  const agents = { get: () => ({}) };
  expect(await confirmLiveAutomation(agents, undefined, context, input)).toBe(false);
  expect(await confirmLiveAutomation(agents, { ask: async () => ({ answers: [{ id: 'trade-approval', custom: 'yes' }] }) }, context, input)).toBe(false);
  const questions = { ask: async ({ questions: [question] }: { questions: [{ detail: string; id: string; options: [{ label: string }] }] }) => {
    expect(question.detail).toContain('40 USD');
    expect(question.detail).toContain('2 BTC');
    expect(question.detail).toContain('inverse-btc');
    return { answers: [{ id: question.id, selected: [question.options[0].label] }] };
  } };
  expect(await confirmLiveAutomation(agents, questions, context, input)).toBe(true);
  expect(orders).toHaveLength(0);
});

it('submits once on a fresh closed-minute crossing, ignoring old and still-forming bars', async () => {
  const { request, orders, bar, listening } = await setup();
  const plan = { kind: 'condition', side: 'buy', threshold: 10, direction: 'above', qty: 1, price: 10 };
  expect(await request({ ...grid, plan, action: 'start' })).toMatchObject({ status: 200 });
  const now = Date.now();
  bar(now - 180_000, 9, true);
  bar(now - 120_000, 12, true);
  bar(now - 60_000, 9);
  bar(now, 11);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(orders).toHaveLength(0);
  bar(now + 60_000, 8);
  bar(now + 60_000, 9);
  await vi.advanceTimersByTimeAsync(2500);
  expect(orders).toMatchObject([{ side: 'buy', limitPrice: 10 }]);
  expect(listening()).toBe(false);
});

async function awaitingApproval(plan?: Record<string, unknown>) {
  const env = await setup('live', 'linear-usdt');
  const input = { ...derivative('linear-usdt', 'long'), ...(plan ? { plan } : {}) };
  const { preview } = await env.request({ action: 'preview', ...input });
  expect(await env.request({ action: 'start', ...input, reviewed: preview, confirmLive: true })).toMatchObject({ status: 200 });
  await vi.advanceTimersByTimeAsync(1500);
  expect(env.broker.pending(env.session)).toHaveLength(1);
  const approve = () => expect(env.broker.decide(env.session, env.broker.pending(env.session)[0]!, 'approved')).toBe(true);
  return { ...env, approve };
}

it('rejects a latched order after intent persistence and never resends it on restart', async () => {
  const { wallet, approve, host, session, persistence, orders, broker } = await awaitingApproval();
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => { resume = resolve; });
  wallet.afterIntent = () => paused;
  approve();
  await vi.advanceTimersByTimeAsync(500);
  const events = () => persistence.read(session);
  try {
    expect((await events()).filter((event) => event.type === 'order/intent')).toHaveLength(1);
    await host.composeOf(session)!.append({ v: 2, type: 'risk/kill-switch', data: { latched: true, reason: 'stop' } });
  } finally {
    resume();
  }
  await vi.advanceTimersByTimeAsync(2000);
  expect(orders).toHaveLength(0);
  const orderEvents = async () => (await events()).filter((event) => event.type.startsWith('order/'));
  const [intent, rejected] = await orderEvents();
  const { clientOrderId } = intent!.data as { clientOrderId: string };
  expect(rejected).toMatchObject({ type: 'order/rejected', data: { clientOrderId } });
  await host.composeOf(session)!.append({ v: 2, type: 'risk/kill-switch', data: { latched: false, reason: 'reset' } });
  await host.close(session);
  await host.open(session);
  await vi.advanceTimersByTimeAsync(4000);
  expect(orders).toHaveLength(0);
  expect(broker.pending(session)).toHaveLength(0);
  expect(await orderEvents()).toHaveLength(2);
});

it('does not send an approved order if stop completes while the risk snapshot is pending', async () => {
  const { request, wallet, orders, approve } = await awaitingApproval();
  let stopped = false;
  wallet.beforeRiskSnapshot = async () => {
    wallet.beforeRiskSnapshot = undefined;
    const { item } = await request({ action: 'stop', id: grid.id });
    stopped = item.status === 'stopped' && orders.length === 0;
  };
  approve();
  await vi.advanceTimersByTimeAsync(2500);
  expect(stopped).toBe(true);
  expect(orders).toHaveLength(0);
});

it('honors stop requested while the final capital check is in flight', async () => {
  const { request, wallet, orders, trading, approve } = await awaitingApproval();
  let stop: Promise<{ item: { status: string } }> | undefined;
  vi.spyOn(trading, 'snapshot').mockImplementationOnce(async () => {
    stop = request({ action: 'stop', id: grid.id });
    // Allow the asynchronous route to reach the stop handler before this read returns.
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { cash: wallet.cash, availableCash: wallet.cash, positions: [] };
  });
  approve();
  await vi.advanceTimersByTimeAsync(2500);
  expect(await stop).toMatchObject({ item: { status: 'stopped' } });
  expect(orders).toHaveLength(0);
});

it.each([0, 15])('rechecks the entire reservation when equity drops to %s before approval', async (equity) => {
  const { wallet, orders, approve, request } = await awaitingApproval();
  // A single order needs 10 but the plan reserves 20.
  wallet.cash = equity;
  approve();
  await vi.advanceTimersByTimeAsync(2500);
  expect(orders).toHaveLength(0);
  expect(await request()).toMatchObject({ items: [{ status: 'blocked' }] });
});

it('waits the full TWAP interval after delayed approval and placement', async () => {
  const { broker, session, orders, approve } = await awaitingApproval({
    kind: 'twap', side: 'buy', qty: 1, price: 10, count: 2, intervalMs: 10_000,
  });
  await vi.advanceTimersByTimeAsync(12_000);
  approve();
  await vi.advanceTimersByTimeAsync(4000);
  expect(orders).toHaveLength(1);
  expect(broker.pending(session)).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(8500);
  approve();
  await vi.advanceTimersByTimeAsync(1500);
  expect(orders).toHaveLength(2);
});

it('retains the filled entry when the grid exit is blocked', async () => {
  const { request, wallet, host, session } = await setup('paper', 'linear-usdt');
  const command = derivative('linear-usdt', 'long');
  const { preview } = await request({ action: 'preview', ...command });
  await request({ action: 'start', ...command, reviewed: preview });
  await vi.advanceTimersByTimeAsync(1100);
  expect((await host.read(session)).some((event) => event.type === 'order/filled')).toBe(true);
  wallet.leverage = 3;
  await vi.advanceTimersByTimeAsync(2000);
  expect(await request()).toMatchObject({ items: [{ status: 'blocked', progress: { filled: 1 } }] });
});

it('matches the native ticker to the position and prevents a second grid on the same contract', async () => {
  const { request, trading, orders, wallet } = await setup('paper', 'linear-usdt');
  trading.canonicalTicker = (ticker) => ticker === 'NATIVE' ? 'ABC' : ticker;
  const command = derivative('linear-usdt', 'long');
  const alias = { ...command, instrument: { ...command.instrument, ticker: 'NATIVE' } };
  wallet.qty = -1;
  expect(await request({ action: 'preview', ...alias })).toMatchObject({ code: 'opposite-position' });
  wallet.qty = 0;
  const { preview } = await request({ action: 'preview', ...alias });
  expect(await request({ action: 'start', ...alias, reviewed: preview })).toMatchObject({ status: 200 });
  expect(await request({ action: 'preview', ...command, id: 'c' + grid.id.slice(1) })).toMatchObject({ code: 'automation-conflict' });
  await vi.advanceTimersByTimeAsync(3500);
  expect(orders).toMatchObject([{ side: 'buy' }, { side: 'sell', reduceOnly: true }]);
});

it('checks the lowest reduce-only buy before opening a short grid', async () => {
  const { request, trading, orders } = await setup('paper', 'linear-usdt');
  const command = derivative('linear-usdt', 'short');
  const preview = vi.spyOn(trading, 'previewOrder').mockImplementation(async (order) => {
    if (order.type !== 'limit') throw new Error('expected limit');
    const notional = order.qty * order.limitPrice;
    return { price: order.limitPrice, qty: order.qty, notional, issues: notional < 21 ? ['order-too-small'] : [] };
  });
  expect(await request({ action: 'preview', ...command })).toMatchObject({ code: 'order-spec-invalid' });
  expect(preview.mock.calls.map(([order]) => order)).toMatchObject([
    { side: 'sell', limitPrice: 12, reduceOnly: false }, { side: 'buy', limitPrice: 10, reduceOnly: true },
  ]);
  expect(orders).toHaveLength(0);
});

it('refuses to infer free margin from the entire futures wallet', async () => {
  const { request, trading } = await setup('paper', 'inverse-btc');
  const command = { ...derivative('inverse-btc', 'short'), action: 'preview' };
  const snapshot = vi.spyOn(trading, 'snapshot');
  const balance = { cash: 10, equity: 10, positions: [] };
  snapshot.mockResolvedValueOnce(balance);
  expect(await request(command)).toMatchObject({ code: 'balance-unavailable' });
  snapshot.mockResolvedValueOnce({ ...balance, availableCash: 0.1 });
  expect(await request(command)).toMatchObject({ code: 'insufficient-capital' });
  snapshot.mockResolvedValueOnce({ ...balance, margin: 7, frozenCash: 2 });
  expect(await request(command)).toMatchObject({ code: 'insufficient-capital' });
  snapshot.mockResolvedValueOnce({ ...balance, margin: 7, frozenCash: 1 });
  expect(await request(command)).toMatchObject({ status: 200 });
});

it('requires sellable holdings for the plan and rechecks each cash sale after approval', async () => {
  const { request, wallet, orders, broker, session } = await setup('live');
  const command = { ...grid, action: 'start', confirmLive: true,
    plan: { kind: 'twap', side: 'sell', qty: 1, price: 10, count: 2, intervalMs: 1000 } };
  expect(await request(command)).toMatchObject({ code: 'insufficient-position' });
  wallet.qty = 3;
  wallet.sellable = 1;
  expect(await request(command)).toMatchObject({ code: 'insufficient-position' });
  wallet.sellable = 2;
  expect(await request(command)).toMatchObject({ status: 200 });
  await vi.advanceTimersByTimeAsync(1500);
  wallet.sellable = 0;
  expect(broker.decide(session, broker.pending(session)[0]!, 'approved')).toBe(true);
  await vi.advanceTimersByTimeAsync(2500);
  expect(orders).toHaveLength(0);
});
