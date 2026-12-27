import { describe, expect, it } from 'vitest';
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import { assertExecutorEvent, type ExecutorEvent, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import {
  automationOrderAllowed, createAutomationRuntime, type AutomationDispatchOrder,
} from '../../../src/host/trading/automation-runtime.ts';
import type { AutomationStart, AutomationView } from '../../../src/shared/trading/automation.ts';
import type { AutomationPreview } from '../../../src/shared/trading/automation-preview.ts';

const session = 'session1';
const instrument = { venue: 'venue', market: 'spot', ticker: 'ABC/USD' };
const grid = {
  id: '7532c4f7-50a2-43ba-b3d8-8494ab493afb', accountId: 'alice', instrument,
  plan: { kind: 'grid', lower: 9, upper: 10, levels: 1, qty: 2, cycles: 1 },
};

function fixture(mode: 'live' | 'paper' = 'paper', market = 'spot') {
  const ref = { ...instrument, market };
  const header: ExecutorSessionHeader = {
    v: 4, kind: 'header', sessionId: session, seq: 0, createdAt: 0, by: 'human', timezone: 'UTC', restore: 'auto',
    agents: [], generation: 1, policies: {}, accounts: [{
      venue: instrument.venue, executorId: 'e1', pluginId: 'venue', kind: 'spot', mode, accountId: grid.accountId,
      accountRef: 'ref', instruments: [ref, { ...ref, ticker: 'XYZ' }],
    }],
  };
  const events: ExecutorEvent[] = [];
  const calls: ActionCall[] = [];
  const clock = { now: 120_000, state: 'running', market, accept: true };
  function write(event: PendingExecutorEvent) {
    const value = { ...event, seq: events.length + 1, at: clock.now };
    assertExecutorEvent(value);
    events.push(JSON.parse(JSON.stringify(value)) as ExecutorEvent);
  }
  function order(status: 'ack' | 'partial' | 'filled' | 'unknown' | 'canceled', filledQty = 0, accountId = grid.accountId) {
    const { clientOrderId } = calls.at(-1)!.args as { clientOrderId: string };
    write({ v: 2, type: `order/${status}`, data: {
      clientOrderId, status, accountId, executorId: 'e1', mode, instrument: ref, filledQty, source: 'session',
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
  it('执行器返回的别名归为同一标的，不能启用第二条策略', async () => {
    const { ports } = fixture();
    const runtime = createAutomationRuntime({
      ...ports, canonicalTicker: (executorId, ticker) => executorId === 'e1' && ticker === 'XYZ' ? 'ABCUSD' : ticker,
    });
    await runtime.start(session, grid);
    await expect(runtime.start(session, { ...grid, id: 'b' + grid.id.slice(1), instrument: { ...instrument, ticker: 'XYZ' } }))
      .rejects.toMatchObject({ code: 'automation-conflict' });
  });

  it('按首个受理回报计算 TWAP 间隔，补查和重启均不提前发单或重新计时', async () => {
    const { ports, runtime, calls, clock, order } = fixture('live');
    await runtime.start(session, { ...grid, confirmLive: true,
      plan: { kind: 'twap', side: 'buy', price: 10, qty: 2, count: 2, intervalMs: 60_000 } });
    await runtime.tick(session);
    clock.now += 65_000;
    order('ack');
    clock.now += 500;
    order('ack');
    order('filled', 2);
    await createAutomationRuntime(ports).tick(session);
    expect(calls).toHaveLength(1);
    clock.now += 59_499;
    const resumed = createAutomationRuntime(ports);
    await resumed.tick(session);
    expect(calls).toHaveLength(1);
    clock.now += 1;
    await resumed.tick(session);
    expect(calls).toHaveLength(2);
  });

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

describe('合约与成交量拆单', () => {
  const contract = { direction: 'short', leverage: 5, reduceOnly: false } as const;

  function prepared(market: string) {
    const base = fixture('live', market);
    const input = { ...grid, instrument: { ...instrument, market }, contract, budget: 200 };
    const options = { notional: 20, reject: false, slices: [1, 3] };
    const peers: (readonly AutomationView[])[] = [];
    const checked: AutomationView[] = [];
    const ports = {
      ...base.ports,
      async prepare(_id: string, spec: AutomationStart, active: readonly AutomationView[]): Promise<AutomationPreview> {
        peers.push(active);
        const { accountId, instrument, plan, contract } = spec;
        return {
          accountId, instrument, ...(contract ? { contract } : {}),
          plan: plan.kind === 'vwap' ? { ...plan, slices: options.slices } : plan,
          budget: spec.budget ?? options.notional, notional: options.notional,
          reserveCurrency: market === 'inverse-btc' ? 'BTC' : 'USD',
          reserved: market === 'inverse-btc' ? 0.01 : options.notional / (contract?.leverage ?? 1),
          currency: 'USD', unit: 'contract',
        };
      },
      async checkOrder(_id: string, entry: AutomationView, _order: unknown, active: readonly AutomationView[]) {
        checked.push(entry);
        peers.push(active);
        if (options.reject) throw Object.assign(new Error('changed'), { code: 'budget-exceeded' });
      },
    };
    return { ...base, input, options, ports, checked, peers, runtime: createAutomationRuntime(ports) };
  }

  it('取消最终资金复核时不写入运行状态', async () => {
    const { ports, runtime, input, events } = prepared('linear-usdt');
    const reviewed = await runtime.preview(session, input);
    const abort = new AbortController();
    const starting = createAutomationRuntime({
      ...ports,
      async prepare(...args) {
        const result = await ports.prepare(...args);
        abort.abort();
        return result;
      },
    });
    await expect(starting.start(session, { ...input, reviewed, confirmLive: true }, abort.signal))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(events).toHaveLength(0);
  });

  it('新委托复核失败仍保留上笔已成交进度，不把未送出的新单记为挂单', async () => {
    const { runtime, input, options, ports, order, calls, events } = prepared('linear-usdt');
    const reviewed = await runtime.preview(session, input);
    await runtime.start(session, { ...input, reviewed, confirmLive: true });
    await runtime.tick(session);
    order('filled', 2);
    options.reject = true;
    await runtime.tick(session);
    expect(calls).toHaveLength(1);
    expect(events.at(-1)?.data).toMatchObject({ state: { pending: [], completed: [1] } });
    expect(await createAutomationRuntime(ports).list(session)).toMatchObject([
      { status: 'blocked', reason: 'budget-exceeded', progress: { filled: 1 } },
    ]);
  });

  it('发单前逐项核对网格方向、合约、价量和归属，重新审查预算，只接受一次发送', async () => {
    const { runtime, input, calls, options } = prepared('linear-usdt');
    const reviewed = await runtime.preview(session, input);
    await runtime.start(session, { ...input, reviewed, confirmLive: true });
    await runtime.tick(session);
    const { actionId, args } = calls[0]!;
    const actual = { ...(args as AutomationDispatchOrder), accountId: input.accountId, reduceOnly: undefined };
    let sent = 0;
    const send = async () => ++sent;
    for (const change of [
      { accountId: 'other' }, { clientOrderId: 'forged' }, { qty: 3 }, { price: 20 }, { side: 'buy' as const },
      { instrument }, { leverage: 4 }, { reduceOnly: true },
    ]) {
      await expect(runtime.dispatch(session, actionId, { ...actual, ...change }, send)).rejects.toThrow('order-mismatch');
    }
    options.reject = true;
    await expect(runtime.dispatch(session, actionId, actual, send)).rejects.toMatchObject({ code: 'budget-exceeded' });
    expect(sent).toBe(0);
    options.reject = false;
    await expect(runtime.dispatch(session, actionId, actual, send)).resolves.toBe(1);
    await expect(runtime.dispatch(session, actionId, actual, send)).rejects.toThrow('automation-inactive');
    expect(sent).toBe(1);
  });

  it.each(['stopped', 'duplicate', 'kill-switch'])('发单前复验 %s', async (state) => {
    const { runtime, input, calls, write, order } = prepared('linear-usdt');
    const reviewed = await runtime.preview(session, input);
    await runtime.start(session, { ...input, reviewed, confirmLive: true });
    await runtime.tick(session);
    if (state === 'stopped') await runtime.stop(session, input.id);
    if (state === 'duplicate') order('ack');
    if (state === 'kill-switch') write({ v: 2, type: 'risk/kill-switch', data: { latched: true, reason: 'stop' } });
    const { actionId, args } = calls[0]!;
    const actual = { ...(args as AutomationDispatchOrder), accountId: input.accountId };
    await expect(runtime.dispatch(session, actionId, actual, async () => true))
      .rejects.toThrow(state === 'kill-switch' ? 'kill-switch' : 'automation-inactive');
  });

  it.each(['linear-usdt', 'inverse-btc', 'perp'])('%s 空网格先卖再只减仓买入，重启后沿用已核对的资金口径', async (market) => {
    const { runtime, input, options, ports, calls, checked, order } = prepared(market);
    if (market === 'inverse-btc') options.notional = 200;
    const reviewed = await runtime.preview(session, input);
    expect(calls).toHaveLength(0);
    await expect(runtime.start(session, { ...input, reviewed })).rejects.toMatchObject({ code: 'live-confirm-required' });
    await runtime.start(session, { ...input, reviewed, confirmLive: true });
    await runtime.tick(session);
    expect(calls[0]).toMatchObject({ args: { side: 'sell', leverage: 5, reduceOnly: false, price: 10 } });
    order('filled', 2);
    await createAutomationRuntime(ports).tick(session);
    expect(calls[1]).toMatchObject({ args: { side: 'buy', leverage: 5, reduceOnly: true, price: 9 } });
    expect(checked).toHaveLength(2);
    expect(checked[1]).toMatchObject({
      contract, budget: 200, reserved: reviewed.reserved, reserveCurrency: reviewed.reserveCurrency, notional: options.notional,
    });
  });

  it('合约的方向、开平、预算及复核不可缺失，现货禁止合约参数', async () => {
    const { runtime, input, events } = prepared('linear-usdt');
    const plan = { kind: 'twap', qty: 1, count: 2, side: 'buy', intervalMs: 1_000, price: 10 };
    for (const invalid of [
      { ...grid, contract }, { ...input, budget: undefined }, { ...input, contract: undefined }, { ...input, plan },
    ]) await expect(runtime.preview(session, invalid)).rejects.toMatchObject({ code: 'bad-args' });
    await expect(runtime.start(session, { ...input, confirmLive: true })).rejects.toMatchObject({ code: 'preview-changed' });
    const reducing = { ...input, plan, contract: { ...contract, reduceOnly: true } };
    const reviewed = await runtime.preview(session, reducing);
    await expect(runtime.start(session, { ...input, reviewed, confirmLive: true }))
      .rejects.toMatchObject({ code: 'preview-changed' });
    expect(events).toHaveLength(0);
  });

  it('缺少执行器预演端口不能启动合约，运行中丢失复核能力也不提交', async () => {
    const { runtime, input, ports, calls } = prepared('perp');
    const incomplete = createAutomationRuntime({ ...ports, checkOrder: undefined });
    const reviewed = await runtime.preview(session, input);
    const spec = { ...input, reviewed, confirmLive: true };
    await expect(incomplete.start(session, spec)).rejects.toMatchObject({ code: 'preview-unavailable' });
    await runtime.start(session, spec);
    expect(await incomplete.tick(session)).toMatchObject([{ status: 'blocked', reason: 'preview-unavailable' }]);
    expect(calls).toHaveLength(0);
  });

  it('启动和每一单复核名义本金上限，拒绝后不能继续入队', async () => {
    const { runtime, input, options, calls } = prepared('inverse-btc');
    options.notional = 201;
    await expect(runtime.preview(session, input)).rejects.toMatchObject({ code: 'budget-exceeded' });
    options.notional = 200;
    const reviewed = await runtime.preview(session, input);
    await runtime.start(session, { ...input, reviewed, confirmLive: true });
    options.reject = true;
    expect(await runtime.tick(session)).toMatchObject([{ status: 'blocked', reason: 'budget-exceeded' }]);
    await runtime.tick(session);
    expect(calls).toHaveLength(0);
  });

  it('VWAP 禁止手填切片，复核后冻结历史量分配，默认预算的请求重试仍幂等', async () => {
    const { runtime, ports, options, calls, order, clock } = prepared('spot');
    const plan = { kind: 'vwap', side: 'buy', count: 2, qty: 4, intervalMs: 60_000, price: 5 };
    const input = { ...grid, plan, confirmLive: true };
    await expect(runtime.preview(session, { ...input, plan: { ...plan, slices: [2, 2] } }))
      .rejects.toMatchObject({ code: 'bad-args' });
    const reviewed = await runtime.preview(session, input);
    const spec = { ...input, reviewed };
    options.slices = [2, 2];
    await expect(runtime.start(session, spec)).rejects.toMatchObject({ code: 'preview-changed' });
    options.slices = [1, 3];
    const first = await runtime.start(session, spec);
    options.slices = [3, 1];
    expect(await runtime.start(session, spec)).toEqual(first);
    await runtime.tick(session);
    expect(calls[0]).toMatchObject({ args: { qty: 1 } });
    order('filled', 1);
    clock.now += 60_000;
    await createAutomationRuntime(ports).tick(session);
    expect(calls[1]).toMatchObject({ args: { qty: 3 } });
  });

  it('已停用但仍有挂单的计划继续占用账户预算，撤单后才释放', async () => {
    const { runtime, input, peers, order } = prepared('perp');
    const reviewed = await runtime.preview(session, input);
    await runtime.start(session, { ...input, reviewed, confirmLive: true });
    await runtime.tick(session);
    order('ack');
    await runtime.stop(session, input.id);
    const second = { ...input, id: 'b' + input.id.slice(1), instrument: { ...input.instrument, ticker: 'XYZ' } };
    await runtime.preview(session, second);
    expect(peers.at(-1)).toMatchObject([{ id: input.id, reserved: 4 }]);
    order('canceled');
    await runtime.preview(session, second);
    expect(peers.at(-1)).toEqual([]);
  });
});
