import { expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createMessageAction } from '../../../src/host/trading/executor-messages.ts';
import { executorAccessFor } from '../../../src/host/trading/executor-access.ts';

it('authenticates only the configured TLS origin and rechecks keys on rotation', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'executor-access-'));
  try {
    const keyFile = join(workspace, 'executor.key');
    const config = join(workspace, 'keys.json');
    const key = randomBytes(32).toString('hex');
    await writeFile(keyFile, key);
    const entry = { workspace, executorSessionId: 'es_one', keyFile, origin: 'https://exec.example' };
    await writeFile(config, JSON.stringify([entry]));
    const resolve = executorAccessFor(config, {} as Parameters<typeof executorAccessFor>[1], async root => {
      expect(root).toBe(workspace);
      return {} as ExecutorSessionApi;
    });
    const headers = { authorization: 'Bearer ' + key, host: 'exec.example' };
    const socket = { remoteAddress: '192.0.2.5', encrypted: true };
    await expect(resolve({ headers, socket: { ...socket, encrypted: false } })).rejects.toMatchObject({ status: 401 });
    for (const change of [{ host: 'another.example' }, { 'x-forwarded-proto': 'https' }, { origin: entry.origin }, { 'x-dsh-invest-workspace': workspace }]) {
      await expect(resolve({ headers: { ...headers, ...change }, socket })).rejects.toMatchObject({ status: 401 });
    }
    const access = await resolve({ headers, socket });
    expect(await access.current()).toBe(true);
    await writeFile(keyFile, randomBytes(32).toString('hex'));
    expect(await access.current()).toBe(false);
    await writeFile(keyFile, key);
    await writeFile(config, JSON.stringify([entry, { ...entry, executorSessionId: 'es_two' }]));
    await expect(resolve({ headers, socket })).rejects.toMatchObject({ status: 401 });
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it('delivers to the specified linked agent, resolves replies and requires explicit broadcast', async () => {
  const history: PendingExecutorEvent[] = [];
  const delivered: string[] = [];
  let linked = ['a1', 'a2'];
  const messages = createMessageAction({
    executorSessionId: 'executor',
    agents: () => ({ get: (agentSessionId: string) => ({ followup: () => { delivered.push(agentSessionId); } }) }),
    listAgents: async () => linked,
    hasStrategy: async strategySessionId => ['s1', 's2'].includes(strategySessionId),
    history: async () => history,
    append: async event => { history.push(event); },
  });
  const base: ActionCall = { actionId: 'ask', name: 'message.send', admission: 'next-step', actor: 'agent',
    agentSessionId: 'a1', target: { kind: 'compose' }, args: { text: 'Question', to: { kind: 'strategy', strategySessionId: 's1' } } };
  const send = (actionId: string, args: object, strategySessionId = 's1') => messages.execute({
    ...base, actor: 'strategy', agentSessionId: undefined, strategySessionId, actionId, args: { text: 'Answer', ...args },
  });
  expect((await messages.execute(base)).status).toBe('accepted');
  expect((await send('ambiguous', {})).status).toBe('rejected');
  expect((await send('spoof', { replyTo: 'ask' }, 's2')).status).toBe('rejected');
  expect((await send('reply', { replyTo: 'ask' })).status).toBe('accepted');
  expect((await send('direct', { to: { kind: 'agent', agentSessionId: 'a2' } })).status).toBe('accepted');
  expect((await send('broadcast', { to: { kind: 'agent', broadcast: true } })).status).toBe('accepted');
  expect(delivered).toEqual(['a1', 'a2', 'a1', 'a2']);
  linked = ['a2'];
  expect((await send('late', { replyTo: 'ask' })).status).toBe('rejected');
  expect((await send('default', {})).status).toBe('accepted');
  linked = [];
  expect((await send('empty', {})).status).toBe('rejected');
  expect(delivered).toEqual(['a1', 'a2', 'a1', 'a2', 'a2']);
});
