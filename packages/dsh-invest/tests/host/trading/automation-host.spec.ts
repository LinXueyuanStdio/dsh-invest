import { afterEach, expect, it, vi } from 'vitest';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { parseExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { createAutomationHost } from '../../../src/host/trading/automation-host.ts';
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
async function setup(mode: 'live' | 'paper' = 'paper') {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  const session = mode === 'live' ? 'live' : 'exs_auto';
  const persistence = createMemoryExecutorSessionPersistence();
  const broker = createExecutorApprovalBroker();
  const executorId = mode + ':demo:spot';
  const account = { accountId: 'acc', accountRef: 'ref', venue: 'demo', mode };
  const riskMode = mode === 'live' ? 'human-approval' : 'full-access';
  const orders: OrderIntent[] = [];
  const host = createExecutorSessionHost({
    persistence,
    scheduleOf: () => ({ kind: 'every', everyMs: 300_000 }),
    buildExecutors: (_, append) => [adaptTradingExecutor({
      executorId, executorSessionId: session, mode, pluginId: 'demo', kind: 'spot', account, append,
      tradingAccount: { id: 'acc', label: 'Demo', executorId, mode, defaultRiskRuleId: riskMode, createdAt: 0, updatedAt: 0 },
      trading: {
        id: executorId, modes: [mode], marketType: 'spot', venue: 'demo',
        async place(order) {
          orders.push(order);
          if (order.type !== 'limit') throw new Error('expected limit');
          return { qty: order.qty, price: order.limitPrice, notional: order.qty * order.limitPrice };
        },
      },
    })],
    gatesOf: (handle) => ({
      risk: createExecutorRiskGate({
        sessionOfTarget: () => session, headerOf: () => handle.header, eventsOf: () => persistence.read(session),
        pricingOf: async () => ({ state: 'connected', market: 'spot' }),
      }),
      approval: broker.gateFor(session),
    }),
    onAttach: ({ id }) => control.attach(id),
    onDetach: (id) => control.detach(id),
  });
  let receive: ((event: LiveBarEvent) => void) | undefined;
  const control = createAutomationHost({
    host, persistence, warn: () => {}, marketOf: () => 'spot',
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
    accounts: [{ ...account, executorId, pluginId: 'demo', kind: 'spot', instruments: [] }],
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
    session, host, control, broker, orders, request,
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
