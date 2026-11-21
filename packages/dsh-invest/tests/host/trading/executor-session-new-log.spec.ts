import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import { createJsonlExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-jsonl';
import { createExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import { fakeTimers, flush, headerOf, legacyFactory, TRADING_ACCOUNT } from './helpers/executor-session.ts';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

it('creates a new session with only session.v1.jsonl and session.lock', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-executor-new-'));
  roots.push(root);
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] });
  const time = fakeTimers();
  const service = createExecutorSessionService({
    persistence: createJsonlExecutorSessionPersistence({ root, project: null }),
    registry,
    bind: host.bind,
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    now: time.now,
    timers: time.timers,
  });
  const handle = await service.create(headerOf(), { agentSessionId: 'agent-1' });
  await flush();

  const directory = join(root, '_no-cwd', encodeURIComponent('es_1'));
  const files = (await readdir(directory)).sort();
  expect(files).toEqual(['session.lock', 'session.v1.jsonl']);

  const lines = (await readFile(join(directory, 'session.v1.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  expect(lines[0]).toMatchObject({ type: 'executor-session', version: 1, executorSessionId: 'es_1' });
  expect(lines.slice(1).map((event) => event.type)).toEqual([
    'link/agent', 'title/title', 'clock/started', 'session/running',
  ]);
  expect(lines[1]).toMatchObject({ data: { sessionId: 'agent-1' } });

  await service.close(handle.id);
  host.dispose();
});
