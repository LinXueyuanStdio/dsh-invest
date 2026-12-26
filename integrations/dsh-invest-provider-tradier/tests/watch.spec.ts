import { expect, it, vi } from 'vitest';
import type { BrokerWatch } from 'dsh-invest-broker';
import { createWatch } from '../src/watch.ts';

function fixture(enabled = true) {
  type Options = Parameters<BrokerWatch>[0];
  const ws: Awaited<ReturnType<Options['connect']>> = {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: vi.fn(),
    close: vi.fn(),
  };
  const fetch = vi.fn(async () => ({ status: 200, text: async () => JSON.stringify({ stream: { sessionid: 'id' } }) }));
  const connect = vi.fn(async () => ws);
  const options: Options = {
    key: 'key',
    context: async () => ({
      credentials: { accountId: 'AB', accessToken: 'sample', streamOrders: enabled ? 'STREAM' : '' },
      now: () => 123,
      mode: 'testnet',
      fetch,
    }),
    connect,
    notify: vi.fn(),
  };
  return { options, ws, fetch, connect, watch: createWatch() };
}

it('shares one session, scopes events to the account, backs off and closes on last unsubscribe', async () => {
  vi.useFakeTimers();
  try {
    const { options, ws, fetch, connect, watch } = fixture();
    const first = watch(options),
      other = vi.fn(),
      second = watch({ ...options, notify: other });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledOnce();
    expect(connect).toHaveBeenCalledWith('wss://sandbox-ws.tradier.com/v1/accounts/events');
    ws.onopen!(null);
    expect(ws.send).toHaveBeenCalledWith(JSON.stringify({ events: ['order'], sessionid: 'id', excludeAccounts: [] }));
    for (const event of [{ event: 'order', account: 'CD' }, { event: 'heartbeat' }, { event: 'order', account: 'AB' }])
      ws.onmessage!({ data: JSON.stringify(event) });
    expect(other).toHaveBeenCalledOnce();
    expect(options.notify).toHaveBeenCalledWith({ kind: 'order', at: 123 });
    first();
    expect(ws.close).not.toHaveBeenCalled();
    ws.onclose!(null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
    second();
    expect(vi.getTimerCount()).toBe(0);
    expect(ws.onmessage).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('is opt-in and can unsubscribe before credentials arrive', async () => {
  for (const enabled of [true, false]) {
    const { watch, options, fetch } = fixture(enabled);
    const stop = watch(options);
    if (enabled) stop();
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
    stop();
  }
});
