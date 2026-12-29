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
