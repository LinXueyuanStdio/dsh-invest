/** agent 订阅：executor session 的 SubscriptionPort 用 kind=alerts 收命中。 */

import { describe, expect, it } from 'vitest';
import { createInvestAlertStream } from '../../../src/host/invest/alerts.ts';
import { createAlertsPlanner } from '../../../src/host/mux/kinds/alerts.ts';
import { createMuxBroker } from '../../../src/host/mux/broker.ts';
import { createMuxSessionSubscriptions } from '../../../src/host/mux/session-subscriptions.ts';

const tick = async (): Promise<void> => {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
};

describe('agent alerts subscription', () => {
  it('跨工作区的 Agent 只收到各自和全局预警，投递正文不附带工作区', async () => {
    const stream = createInvestAlertStream();
    const broker = createMuxBroker({ plan: createAlertsPlanner({ stream: () => stream }), graceMs: 0 });
    const delivered: unknown[] = [];
    const subscriptions = createMuxSessionSubscriptions({
      broker, workspaceOf: id => '/' + id,
      deliver: async ({ agentSessionId, payload }) => { delivered.push([agentSessionId, payload]); return {}; },
    });
    for (const agentSessionId of ['a', 'b']) await subscriptions.open({ agentSessionId, kind: 'alerts', key: {} });
    const event = { type: 'hit' as const, alertId: 'alert-1', at: 't', payload: {} };
    stream.publish({ ...event, workspace: '/a' });
    await tick();
    expect(delivered).toEqual([['a', event]]);
    stream.publish(event);
    await tick();
    expect(delivered).toEqual([['a', event], ['a', event], ['b', event]]);
    await subscriptions.dispose();
    await broker.dispose();
  });

  it('open kind=alerts → publish 投递一次 → close 后不再投递', async () => {
    const stream = createInvestAlertStream();
    const broker = createMuxBroker({ plan: createAlertsPlanner({ stream: () => stream }), graceMs: 0 });
    const delivered: unknown[] = [];
    const subscriptions = createMuxSessionSubscriptions({
      broker,
      workspaceOf: () => '/tmp/ws',
      deliver: async (input) => { delivered.push(input); return { messageId: 'm1' }; },
    });
    const opened = await subscriptions.open({ agentSessionId: 'sess-1', kind: 'alerts', key: { alertId: 'alert-1' } });
    stream.publish({ type: 'hit', alertId: 'alert-1', at: 't', payload: { title: 'BTC', hit: { price: 101 } } });
    await tick();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      agentSessionId: 'sess-1',
      subscriptionId: opened.subscriptionId,
      kind: 'alerts',
      key: { alertId: 'alert-1' },
      payload: { type: 'hit', alertId: 'alert-1' },
    });
    expect(await subscriptions.close({ agentSessionId: 'sess-1', subscriptionId: opened.subscriptionId })).toBe(true);
    stream.publish({ type: 'hit', alertId: 'alert-1', at: 't2', payload: {} });
    await tick();
    expect(delivered).toHaveLength(1);
    await subscriptions.dispose();
    await broker.dispose();
  });
});
