import { expect, it } from 'vitest';
import { callExecutor } from '../src/executor-call.ts';
import type { IO } from '../src/attach.ts';
import type { GlobalFlags } from '../src/flags.ts';

it('uses the exact TLS endpoint and session identity without host discovery or following redirects', async () => {
  const env = { DSH_INVEST_URL: 'https://exec.example', EXECUTOR_SESSION_API_KEY: 'test-key', DSH_STRATEGY_SESSION_ID: 's1' };
  const requests: string[] = [];
  const io = {
    env,
    fetchImpl: async (url: URL, init: RequestInit) => {
      requests.push(String(url));
      expect(init.redirect).toBe('error');
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer test-key');
      expect(new Headers(init.headers).get('x-strategy-session-id')).toBe('s1');
      return Response.json({ ok: true });
    },
  } as unknown as IO;
  const call = (name: string) => callExecutor(name, ['--args', '{"executorSessionId":"es_1"}'], {} as GlobalFlags, io);
  await expect(call('executor.read_snapshot')).resolves.toEqual({ ok: true });
  await expect(call('executor.report')).resolves.toEqual({ ok: true });
  await expect(call('executor.create')).rejects.toThrow();
  env.DSH_INVEST_URL = 'http://exec.example';
  await expect(call('executor.read_snapshot')).rejects.toThrow();
  expect(requests).toEqual(['https://exec.example/dsh-invest/executor-sessions/es_1',
    'https://exec.example/dsh-invest/executor-sessions/es_1/report']);
});

it.each([
  ['executor.read_market', 'market', { kind: 'bars', timeframe: '15m', limit: 100 }],
  ['executor.list_orders', 'orders', { openOnly: true }],
  ['executor.list_fills', 'fills', { orderId: 'order-1' }],
  ['executor.list_ledger_entries', 'ledger', { from: 1700000000000 }],
  ['executor.read_order_form', 'order-form', {}],
] as const)('routes %s with a structured instrument to the private session resource', async (name, resource, fields) => {
  const instrument = { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' };
  const input = { executorSessionId: 'es_1', accountId: 'a1', instrument, ...fields };
  const requests: URL[] = [];
  const io = {
    env: { DSH_INVEST_URL: 'https://exec.example', EXECUTOR_SESSION_API_KEY: 'test-key', DSH_STRATEGY_SESSION_ID: 's1' },
    fetchImpl: async (url: URL) => {
      requests.push(url);
      return Response.json({ ok: true });
    },
  } as unknown as IO;
  const raw = ['--args', JSON.stringify(input)];
  await callExecutor(name, raw, {} as GlobalFlags, io);
  await expect(callExecutor('data.read_quotes', raw, {} as GlobalFlags, io)).rejects.toThrow();
  expect(requests).toHaveLength(1);
  expect(requests[0]!.pathname).toBe('/dsh-invest/executor-sessions/es_1/' + resource);
  expect(Object.fromEntries(requests[0]!.searchParams)).toEqual({
    accountId: 'a1', instrument: JSON.stringify(instrument),
    ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value)])),
  });
});
