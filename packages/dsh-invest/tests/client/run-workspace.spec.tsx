import { describe, expect, test, vi } from 'vitest';
import { RunWorkspace } from '../../src/client/components/run-workspace.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => params === undefined ? key : `${key}:${Object.values(params).join(':')}`;
const run = { id: 'r1', name: 'Run 1', slug: 'r1', portfolioId: 'p1', accountId: 'a1', executionMode: 'paper', sessionId: '', status: 'running', riskMode: 'autonomous', riskPolicies: [], createdAt: 1 };

function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async readState() { return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous' }] }, portfolios: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', accountIds: ['a1'] }] }, runs: [run] } as never; },
    async accountPositions() { return [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110 }]; },
    async accountSummary() { return { cash: 1000, positionsValue: 110, equity: 1110, pnl: 110, dayPnl: 0 }; },
    async readRunReport() { return { metrics: { trades: 1, exposurePct: 10 } }; },
    async readRunJournal(_id: string, kind: string) { return { records: kind === 'events' ? [{ type: 'decision', signalId: 's1' }] : [{ type: 'fill', fill: { clientOrderId: 'c1' } }], lastSeq: 1, badTail: false }; },
    async openOrders() { return [{ clientOrderId: 'o1', side: 'buy', qty: 1 }]; },
    async listTriggers() { return [{ id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above', cooldownMs: 1 }]; },
    async listTriggerStates() { return [{ id: 't1', fireCount: 2, lastFiredAt: 1 }]; },
    async addTrigger() { return { id: 't2' }; },
    async removeTrigger() { return true; },
    async startRun() { return run; }, async pauseRun() { return run; }, async stopRun() { return run; }, async resumeRun() { return run; },
    async reconcileRun() { return { ok: true }; },
    async setKillSwitch() { return undefined; },
    async placeOrder() { return {}; },
    async decideApproval() { return {}; },
    async resolveUnknown() { return undefined; },
    ...overrides,
  } as unknown as TradingApi;
}

describe('RunWorkspace', () => {
  test('renders facts, positions, orders and drives run controls', async () => {
    const view = mount(<RunWorkspace t={t} api={api()} runId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('Run 1');
    expect(view.text()).toContain('BTC/USDT');
    expect(view.text()).toContain('o1');
    expect(view.text()).toContain('price.cross 100');
    expect(view.text()).toContain('trading.trigger.fired');
    expect(view.text()).toContain('trading.risk.none');
    expect(view.text()).toContain('c1');
    for (const id of ['run-start', 'run-pause', 'run-stop', 'run-reconcile', 'run-kill']) expect(view.query(`[data-testid="${id}"]`)).not.toBeNull();
    await flush(() => { (view.query('[data-testid="run-pause"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="run-stop"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="run-reconcile"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="run-kill"]') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.run.pause');
    const created = mount(<RunWorkspace t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, portfolios: { revision: 1, items: [] }, runs: [{ ...run, status: 'created' }] } as never; } })} runId="r1" />);
    await flush(() => {});
    await flush(() => { (created.query('[data-testid="run-start"]') as HTMLButtonElement).click(); });
    expect(created.text()).toContain('trading.run.start');
    created.unmount();
    await flush(() => { (view.queryAll('[role="tab"]')[1] as HTMLButtonElement).click(); });
    expect(view.text()).toContain('decision');
    view.unmount();
  });

  test('adds and removes a trigger', async () => {
    const add = vi.fn(async () => ({ id: 't2' }));
    const remove = vi.fn(async () => true);
    const view = mount(<RunWorkspace t={t} api={api({ addTrigger: add, removeTrigger: remove })} runId="r1" />);
    await flush(() => {});
    const form = view.query('.dsh-invest-run-trigger-form')!;
    const inputs = form.querySelectorAll('input');
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[0]!, 'ETH/USDT');
      inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[1]!, '5');
      inputs[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const kind = form.querySelectorAll('select')[0] as HTMLSelectElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(kind, 'pct.change');
      kind.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(kind, 'price.cross');
      kind.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const direction = form.querySelectorAll('select')[1] as HTMLSelectElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(direction, 'below');
      direction.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(() => { (view.query('.dsh-invest-run-trigger-form button') as HTMLButtonElement).click(); });
    expect(add).toHaveBeenCalled();
    await flush(() => { (view.query('.dsh-invest-run-trigger-actions button') as HTMLButtonElement).click(); });
    expect(remove).toHaveBeenCalledWith('t1');
    view.unmount();
    const noState = mount(<RunWorkspace t={t} api={api({ async listTriggerStates() { return []; } })} runId="r1" />);
    await flush(() => {});
    expect(noState.text()).toContain('price.cross 100');
    noState.unmount();
  });

  test('reconciles and resolves an unknown order', async () => {
    const resolve = vi.fn(async () => undefined);
    const view = mount(<RunWorkspace t={t} api={api({ async readRunJournal(_id: string, kind: string) { return { records: kind === 'events' ? [] : [{ type: 'order-unknown', intent: { clientOrderId: 'c9' } }], lastSeq: 1, badTail: false }; }, resolveUnknown: resolve })} runId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('trading.unknownOrder');
    const buttons = view.queryAll('.dsh-invest-trade-unknown-actions button') as HTMLButtonElement[];
    await flush(() => { buttons[0]!.click(); });
    expect(view.text()).toContain('trading.reconcile.done');
    await flush(() => { (view.queryAll('.dsh-invest-trade-unknown-actions button')[1] as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.unknown.confirm');
    await flush(() => { (view.queryAll('.dsh-invest-trade-unknown-actions button')[1] as HTMLButtonElement).click(); });
    expect(resolve).toHaveBeenCalledWith('r1', 'c9');
    view.unmount();
  });

  test('renders risk policies and fallback log records', async () => {
    const view = mount(<RunWorkspace t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, portfolios: { revision: 1, items: [] }, runs: [{ ...run, riskPolicies: [{ id: 'core:limits', version: '1' }] }] } as never; }, async readRunJournal() { return { records: [{}], lastSeq: 1, badTail: false }; }, async listTriggerStates() { return []; } })} runId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('core:limits');
    expect(view.text()).toContain('event');
    view.unmount();
  });

  test('handles an unknown order without a client id', async () => {
    const view = mount(<RunWorkspace t={t} api={api({ async readRunJournal() { return { records: [{ type: 'order-unknown', intent: {} }], lastSeq: 1, badTail: false }; } })} runId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('trading.unknownOrder');
    expect(view.queryAll('.dsh-invest-trade-unknown-actions button')).toHaveLength(1);
    view.unmount();
  });

  test('places a manual order and approves the pending result', async () => {
    const place = vi.fn(async () => ({ approval: { id: 'ap1', runId: 'r1', summary: 'buy 1', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 } }));
    const decide = vi.fn(async () => ({}));
    const view = mount(<RunWorkspace t={t} api={api({ placeOrder: place, decideApproval: decide })} runId="r1" />);
    await flush(() => {});
    await flush(() => { (view.query('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(place).toHaveBeenCalled();
    expect(view.text()).toContain('buy 1');
    const buttons = view.queryAll('.dsh-invest-trade-pending button') as HTMLButtonElement[];
    await flush(() => { buttons[0]!.click(); });
    expect(decide).toHaveBeenCalledWith('ap1', 'allowed-once');
    view.unmount();
  });

  test('handles paused/human/killed runs, expired approvals, and reconcile failure', async () => {
    const paused = mount(<RunWorkspace t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, portfolios: { revision: 1, items: [] }, runs: [{ ...run, status: 'paused', riskMode: 'human-approval', killSwitch: true }] } as never; } })} runId="r1" />);
    await flush(() => {});
    expect(paused.text()).toContain('trading.risk.human');
    expect(paused.text()).toContain('trading.kill.reset');
    await flush(() => { (paused.query('[data-testid="run-start"]') as HTMLButtonElement).click(); });
    paused.unmount();

    const reconcile = mount(<RunWorkspace t={t} api={api({ async reconcileRun() { return { ok: false, message: 'nope' }; } })} runId="r1" />);
    await flush(() => {});
    await flush(() => { (reconcile.query('[data-testid="run-reconcile"]') as HTMLButtonElement).click(); });
    expect(reconcile.text()).toContain('nope');
    reconcile.unmount();

    const expired = mount(<RunWorkspace t={t} api={api({ async placeOrder() { return { approval: { id: 'ap2', runId: 'r1', summary: 'old', createdAt: 1, status: 'pending', expiresAt: Date.now() - 1000 } }; } })} runId="r1" />);
    await flush(() => {});
    await flush(() => { (expired.query('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(expired.text()).toContain('trading.order.expired');
    expired.unmount();
  });

  test('fails open without a client and stringifies a non-Error', async () => {
    const noClient = mount(<RunWorkspace t={t} runId="r1" />);
    await flush(() => {});
    expect(noClient.text()).toContain('trading.unavailable');
    noClient.unmount();
    const stringError = mount(<RunWorkspace t={t} api={api({ async readState() { throw 'offline'; } })} runId="r1" />);
    await flush(() => {});
    expect(stringError.text()).toContain('offline');
    stringError.unmount();
  });

  test('edits the order form, rejects an approval, and handles fallback rows', async () => {
    const reject = vi.fn(async () => ({}));
    const view = mount(<RunWorkspace t={t} api={api({
      async accountPositions() { return [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 110, markPrice: 100, notional: 100 }]; },
      async accountSummary() { return { cash: 1, positionsValue: 0, equity: 1, pnl: -5, dayPnl: 0 }; },
      async openOrders() { return [{}]; },
      async placeOrder() { return { approval: { id: 'ap3', runId: 'r1', summary: 'old', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 } }; },
      decideApproval: reject,
    })} runId="r1" />);
    await flush(() => {});
    const change = (testid: string, value: string): void => {
      const input = view.query(`[data-testid="${testid}"]`) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await flush(() => { change('order-instrument', 'ETH/USDT'); change('order-qty', '2'); change('order-price', '2000'); });
    const side = view.query('[data-testid="order-side"]') as HTMLSelectElement;
    await flush(() => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(side, 'sell'); side.dispatchEvent(new Event('change', { bubbles: true })); });
    const check = view.query('.dsh-invest-run-check input') as HTMLInputElement;
    await flush(() => { check.click(); });
    await flush(() => { (view.query('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    const buttons = view.queryAll('.dsh-invest-trade-pending button') as HTMLButtonElement[];
    await flush(() => { buttons[1]!.click(); });
    expect(reject).toHaveBeenCalledWith('ap3', 'rejected');
    await flush(() => { (view.queryAll('[role="tab"]')[0] as HTMLButtonElement).click(); });
    expect(view.text()).toContain('order');
    view.unmount();
  });

  test('accepts an order with no approval and renders empty rows', async () => {
    const view = mount(<RunWorkspace t={t} api={api({ async placeOrder() { return {}; }, async accountPositions() { return []; }, async openOrders() { return []; } })} runId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('trading.positions.empty');
    expect(view.text()).toContain('trading.openOrders.empty');
    await flush(() => { (view.query('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.order.placed');
    view.unmount();
  });

  test('surfaces a read failure and a missing run', async () => {
    const broken = mount(<RunWorkspace t={t} api={api({ async readState() { throw new Error('max-drawdown'); } })} runId="r1" />);
    await flush(() => {});
    expect(broken.text()).toContain('trading.error.maxDrawdown');
    const failedOrder = mount(<RunWorkspace t={t} api={api({ async placeOrder() { throw new Error('max-drawdown'); } })} runId="r1" />);
    await flush(() => {});
    await flush(() => { (failedOrder.query('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(failedOrder.text()).toContain('trading.error.maxDrawdown');
    failedOrder.unmount();
    broken.unmount();
    const missing = mount(<RunWorkspace t={t} api={api({ async readState() { return { accounts: { items: [], revision: 0 }, portfolios: { items: [], revision: 0 }, runs: [] } as never; } })} runId="missing" />);
    await flush(() => {});
    expect(missing.text()).toContain('trading.error.runNotFound');
    missing.unmount();
  });
});
