import { describe, expect, it, vi } from 'vitest';
import { createPrivatePlanners } from '../../../../src/host/mux/kinds/private.ts';
import type { InvestHub } from '../../../../src/host/invest/hub/index.ts';
import type { MuxSink } from '../../../../src/host/mux/server.ts';

const sink: MuxSink = { push: () => true, status: () => {}, error: () => {} };
const request = (kind: 'orders' | 'balance', key: Record<string, unknown>) => ({
  kind, key, sessionId: 's1', sink, signal: new AbortController().signal,
});

describe('createPrivatePlanners', () => {
  it('授权后把 credentialRef 交给 Hub；订单用 journal 投递', async () => {
    const subscribe = vi.fn(async (_venue: string, _request: unknown, _sink: unknown, _topic: unknown) => ({ stop: () => {} }));
    const planners = createPrivatePlanners({
      hub: { subscribe } as unknown as InvestHub,
      workspaceOf: () => '/ws',
      authorizeCredential: () => true,
    });
    const plan = await planners.get('orders')!(request('orders', {
      venue: 'ccxt.okx', credential: 'conn-1', symbol: 'BTC/USDT',
    }) as never);
    expect(plan.identity).toContain('conn-1');
    await plan.open(sink);
    const call = subscribe.mock.calls[0]!;
    expect(call[0]).toBe('ccxt.okx');
    expect(call[1]).toMatchObject({ channel: 'orders', credentialRef: 'conn-1', series: { symbol: 'BTC/USDT' } });
    expect(call[3]).toEqual({ delivery: 'journal', maxQueue: 64, overflow: 'reset' });
  });

  it('没有授权回调或授权失败都拒绝，且不碰 Hub', async () => {
    const subscribe = vi.fn();
    const denied = createPrivatePlanners({
      hub: { subscribe } as unknown as InvestHub,
      workspaceOf: () => '/ws',
      authorizeCredential: () => false,
    });
    await expect(denied.get('balance')!(request('balance', {
      venue: 'ccxt.okx', credential: 'conn-1',
    }) as never)).rejects.toMatchObject({ code: 'forbidden' });

    const closed = createPrivatePlanners({ hub: { subscribe } as unknown as InvestHub });
    await expect(closed.get('balance')!(request('balance', {
      venue: 'ccxt.okx', credential: 'conn-1',
    }) as never)).rejects.toMatchObject({ code: 'forbidden' });
    expect(subscribe).not.toHaveBeenCalled();
  });
});
