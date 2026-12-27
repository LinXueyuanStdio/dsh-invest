import { describe, expect, it } from 'vitest';
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import { assertExecutorEvent, type ExecutorEvent, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { automationOrderAllowed, createAutomationRuntime } from '../../../src/host/trading/automation-runtime.ts';

const session = 'session1';
const instrument = { venue: 'venue', market: 'spot', ticker: 'ABC/USD' };
const grid = {
  id: '7532c4f7-50a2-43ba-b3d8-8494ab493afb', accountId: 'alice', instrument,
  plan: { kind: 'grid', lower: 9, upper: 10, levels: 1, qty: 2, cycles: 1 },
};

function fixture(mode: 'live' | 'paper' = 'paper') {
  const header: ExecutorSessionHeader = {
    v: 4, kind: 'header', sessionId: session, seq: 0, createdAt: 0, by: 'human', timezone: 'UTC', restore: 'auto',
    agents: [], generation: 1, policies: {}, accounts: [{
      venue: instrument.venue, executorId: 'e1', pluginId: 'venue', kind: 'spot', mode, accountId: grid.accountId,
      accountRef: 'ref', instruments: [instrument],
    }],
  };
  const events: ExecutorEvent[] = [];
  const calls: ActionCall[] = [];
  const clock = { now: 120_000, state: 'running', market: 'spot', accept: true };
  function write(event: PendingExecutorEvent) {
    const value = { ...event, seq: events.length + 1, at: clock.now };
    assertExecutorEvent(value);
    events.push(JSON.parse(JSON.stringify(value)) as ExecutorEvent);
  }
  function order(status: 'ack' | 'partial' | 'filled' | 'unknown' | 'canceled', filledQty = 0, accountId = grid.accountId) {
    const { clientOrderId } = calls.at(-1)!.args as { clientOrderId: string };
    write({ v: 2, type: `order/${status}`, data: {
      clientOrderId, status, accountId, executorId: 'e1', mode, instrument, filledQty, source: 'session',
    } });
  }
  const ports = {
    now: () => clock.now,
    inspect: async () => ({ state: clock.state, header }),
    marketOf: () => clock.market,
    append: async (_id: string, event: PendingExecutorEvent) => write(event),
    read: async () => events,
    async submit(_id: string, call: ActionCall) {
      expect(automationOrderAllowed(events, call.actionId)).toBe(true);
      calls.push(call);
      const { actionId, name, args, actor, admission, target } = call;
      write({ v: 2, type: 'action/call', data: { actionId, name, args, actor, admission, target } });
      return { ok: clock.accept };
    },
  };
  return { ports, runtime: createAutomationRuntime(ports), events, calls, clock, write, order };
}

describe('会话内自动策略', () => {
  it('实盘必须显式确认，核对账户、市场与标的后才启动', async () => {
    const { runtime, events, clock } = fixture('live');
    await expect(runtime.start(session, grid)).rejects.toMatchObject({ code: 'live-confirm-required' });
    const spec = { ...grid, confirmLive: true };
    await expect(runtime.start(session, { ...spec, accountId: 'bob' })).rejects.toMatchObject({ code: 'account-mismatch' });
    for (const change of [{ ticker: 'DEF' }, { venue: 'other' }, { market: 'stock' }]) {
      await expect(runtime.start(session, { ...spec, instrument: { ...instrument, ...change } }))
        .rejects.toMatchObject({ code: 'instrument-mismatch' });
    }
    clock.market = 'linear-usdt';
    await expect(runtime.start(session, { ...spec, instrument: { ...instrument, market: clock.market } }))
      .rejects.toMatchObject({ code: 'bad-args' });
    expect(events).toHaveLength(0);
    clock.market = 'spot';
    expect(await runtime.start(session, spec)).toEqual({ ...grid, status: 'running', progress: { filled: 0, pending: 0 } });
  });

  it('重复点击幂等，启动后不可用相同 id 修改参数或重复运行同一标的', async () => {
    const { runtime, events } = fixture();
    await Promise.all([runtime.start(session, grid), runtime.start(session, grid)]);
    expect(events).toHaveLength(1);
    await expect(runtime.start(session, { ...grid, plan: { ...grid.plan, qty: 3 } }))
      .rejects.toMatchObject({ code: 'automation-conflict' });
    await expect(runtime.start(session, { ...grid, id: 'a' + grid.id.slice(1) }))
      .rejects.toMatchObject({ code: 'automation-conflict' });
  });

  it('并发 tick 只提交一笔限价单，恢复后仅在足额成交时发出上档卖单', async () => {
    const { runtime, ports, calls, order, events } = fixture();
    await runtime.start(session, grid);
    await Promise.all([runtime.tick(session), runtime.tick(session)]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      actor: 'automation', name: 'order.place', target: { kind: 'executor', executorId: 'e1', accountId: 'alice' },
      args: { instrument, type: 'limit', side: 'buy', qty: 2, price: 9, clientOrderId: expect.stringMatching(/^auto[a-f0-9]{28}$/) },
    });
    order('ack');
    const resumed = createAutomationRuntime(ports);
    expect(await resumed.tick(session)).toMatchObject([{ progress: { filled: 0, pending: 1 } }]);
    order('partial', 1);
    await resumed.tick(session);
    expect(calls).toHaveLength(1);
    order('filled', 2);
    await resumed.tick(session);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ args: { side: 'sell', price: 10, qty: 2 } });
    expect(calls[1]!.actionId).not.toBe(calls[0]!.actionId);
    expect(automationOrderAllowed(events, calls[0]!.actionId)).toBe(false);
    order('filled', 2);
    const completed = [{ ...grid, status: 'completed', progress: { filled: 2, pending: 0 } }];
    expect(await resumed.tick(session)).toEqual(completed);
    expect(await createAutomationRuntime(ports).list(session)).toEqual(completed);
  });

  it('停止后未审批的单无法再通过风控，已有成交不生成补单', async () => {
    const { runtime, calls, events, order } = fixture();
    await runtime.start(session, grid);
    await runtime.tick(session);
    expect(await runtime.stop(session, grid.id)).toMatchObject({ status: 'stopped' });
    expect(automationOrderAllowed(events, calls[0]!.actionId)).toBe(false);
    expect(automationOrderAllowed(events, 'manual')).toBe(true);
    expect(automationOrderAllowed(events, 'automation:unknown')).toBe(false);
    order('filled', 2);
    await runtime.tick(session);
    expect(calls).toHaveLength(1);
    expect(await runtime.start(session, grid)).toMatchObject({ status: 'stopped' });
  });

  it('旧策略停用后仍等同账户同标的的挂单撤销才能重开', async () => {
    const { runtime, order } = fixture();
    await runtime.start(session, grid);
    await runtime.tick(session);
    order('ack');
    await runtime.stop(session, grid.id);
    const next = { ...grid, id: 'a' + grid.id.slice(1) };
    await expect(runtime.start(session, next)).rejects.toMatchObject({ code: 'automation-conflict' });
    order('canceled');
    expect(await runtime.start(session, next)).toMatchObject({ status: 'running' });
  });

  it.each(['withdrawn', 'denied', 'rejected', 'unknown', 'mismatch', 'missing', 'kill', 'canceled', 'no-receipt'])(
    '无法确认委托时停止自动执行且不重试 (%s)', async (kind) => {
      const { runtime, ports, calls, clock, write, order } = fixture();
      await runtime.start(session, grid);
      if (kind === 'rejected') clock.accept = false;
      await runtime.tick(session);
      const actionId = calls[0]!.actionId;
      if (kind === 'withdrawn') {
        write({ v: 2, type: 'approval/request', data: { actionId, approvalId: 'p1', policyId: 'human', dueAt: 999_999 } });
        write({ v: 2, type: 'approval/withdrawn', data: { approvalId: 'p1', by: 'policy', reason: 'stopped' } });
      }
      if (kind === 'denied') write({ v: 2, type: 'action/result', data: { actionId, status: 'rejected' } });
      if (kind === 'no-receipt') write({ v: 2, type: 'action/result', data: { actionId, status: 'accepted' } });
      if (kind === 'unknown') order('unknown');
      if (kind === 'canceled') order('canceled');
      if (kind === 'mismatch') order('filled', 2, 'bob');
      if (kind === 'kill') write({ v: 2, type: 'risk/kill-switch', data: { latched: true, reason: 'stop' } });
      const next = kind === 'missing' ? createAutomationRuntime(ports) : runtime;
      expect(await next.tick(session)).toMatchObject([{ status: 'blocked' }]);
      await next.tick(session);
      expect(calls).toHaveLength(1);
    },
  );

  it('条件单只消费指定标的的连续新鲜收盘价，重启保留上一分钟的基线', async () => {
    const { runtime, ports, calls, clock } = fixture();
    await runtime.start(session, { ...grid, plan: {
      kind: 'condition', side: 'buy', direction: 'above', threshold: 10, qty: 1, price: 11,
    } });
    await runtime.tick(session, { instrument, close: 9, at: 1 });
    await runtime.tick(session, { instrument, close: 10, at: clock.now });
    clock.now += 60_000;
    expect(await runtime.tick(session, { instrument, close: 9, at: clock.now })).toMatchObject([
      { progress: { lastPrice: 9, lastPriceAt: clock.now } },
    ]);
    clock.now += 60_000;
    await runtime.tick(session, { instrument: { ...instrument, ticker: 'DEF' }, close: 11, at: clock.now });
    expect(calls).toHaveLength(0);
    await createAutomationRuntime(ports).tick(session, { instrument, close: 11, at: clock.now });
    expect(calls).toHaveLength(1);
  });

  it('持久化失败不送单，损坏的检查点不可跳过或重置', async () => {
    const { runtime, ports, calls, write } = fixture();
    await runtime.start(session, grid);
    const blocked = createAutomationRuntime({ ...ports, append: async () => { throw new Error('disk-full'); } });
    await expect(blocked.tick(session)).rejects.toThrow('disk-full');
    write({ v: 2, type: 'plugin:automation', ignorable: true, data: { ...grid, status: 'running', state: {} } });
    await expect(runtime.tick(session)).rejects.toMatchObject({ code: 'automation-invalid-state' });
    expect(calls).toHaveLength(0);
  });

  it.each(['stopped', 'failed'])('会话 %s 后显示策略已停用，拒绝继续调度且不改历史', async (state) => {
    const { runtime, calls, clock, events } = fixture();
    await runtime.start(session, grid);
    clock.state = state;
    expect(await runtime.list(session)).toMatchObject([{ status: 'stopped', progress: { pending: 0 } }]);
    await expect(runtime.tick(session)).rejects.toMatchObject({ code: 'session-not-running' });
    expect(calls).toHaveLength(0);
    expect(events).toHaveLength(1);
  });
});
