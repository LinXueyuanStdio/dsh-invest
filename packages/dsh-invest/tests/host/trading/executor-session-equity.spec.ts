import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { createExecutorSessionEquityStore } from '../../../src/host/trading/executor-session-equity.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(options: { minIntervalMs?: number; maxPoints?: number } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'equity-'));
  roots.push(root);
  let clock = 1_000;
  const store = createExecutorSessionEquityStore({
    fileOf: (id) => join(root, `${id}.jsonl`),
    now: () => clock,
    ...options,
  });
  return { root, store, advance: (ms: number) => { clock += ms; } };
}

const point = (at: number, accountId: string, equity: number, agentSessionId?: string) => ({
  at, accountId, equity, cash: equity, positionsValue: 0,
  ...(agentSessionId === undefined ? {} : { agentSessionId }),
});

it('samples once per account inside the throttle window', async () => {
  const { store, advance } = await fixture({ minIntervalMs: 15_000 });
  await store.sample('es_1', [point(1_000, 'a1', 100, 'agent-1'), point(1_000, 'a2', 200, 'agent-1')]);
  advance(5_000);
  await store.sample('es_1', [point(6_000, 'a1', 110, 'agent-1')]);
  expect(await store.read('es_1')).toHaveLength(2);
  advance(10_000);
  await store.sample('es_1', [point(16_000, 'a1', 120, 'agent-1')]);
  expect((await store.read('es_1')).map((row) => row.equity)).toEqual([100, 200, 120]);
});

it('filters by agent and account and keeps the last N points', async () => {
  const { store, advance } = await fixture({ minIntervalMs: 0 });
  for (let index = 0; index < 5; index += 1) {
    await store.sample('es_1', [point(1_000 + index, 'a1', 100 + index, index % 2 === 0 ? 'agent-1' : 'agent-2')]);
    advance(1);
  }
  expect((await store.read('es_1', { agent: 'agent-1' })).map((row) => row.equity)).toEqual([100, 102, 104]);
  expect((await store.read('es_1', { account: 'a1', limit: 2 })).map((row) => row.equity)).toEqual([103, 104]);
  expect(await store.read('es_1', { agent: 'missing' })).toEqual([]);
});

it('ignores broken lines and trims beyond the point cap', async () => {
  const { root, store, advance } = await fixture({ minIntervalMs: 0, maxPoints: 3 });
  for (let index = 0; index < 5; index += 1) {
    await store.sample('es_1', [point(1_000 + index, 'a1', 100 + index)]);
    advance(1);
  }
  await writeFile(join(root, 'es_1.jsonl'), `${await readFile(join(root, 'es_1.jsonl'), 'utf8')}{broken\n`, 'utf8');
  expect((await store.read('es_1')).map((row) => row.equity)).toEqual([102, 103, 104]);
  expect(await store.read('missing')).toEqual([]);
});
