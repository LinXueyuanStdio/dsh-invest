import { expect, it } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createExecutorKeyStore } from '../../../src/host/trading/executor-keys.ts';
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createMessageAction } from '../../../src/host/trading/executor-messages.ts';
import { executorAccessFor } from '../../../src/host/trading/executor-access.ts';

it('authenticates only the configured TLS origin and rechecks keys on rotation', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'executor-access-'));
  const file = join(workspace, 'executor-keys.sqlite');
  const keys = createExecutorKeyStore(file);
  try {
    const first = keys.create(workspace, 'es_one', 'first');
    const second = keys.create(workspace, 'es_one', 'second');
    expect(keys.list(workspace, 'es_one')).toHaveLength(2);
    expect(keys.list('other', 'es_one')).toHaveLength(0);
    expect(keys.delete('other', 'es_one', first.keyId)).toBe(false);
    expect(keys.delete(workspace, 'es_two', first.keyId)).toBe(false);
    expect(JSON.stringify(keys.list(workspace, 'es_one'))).not.toContain(first.apiKey);
    keys.close();
    expect((await readFile(file)).includes(first.apiKey)).toBe(false);
    const origin = 'https://exec.example';
    const resolve = executorAccessFor(keys, () => origin, {} as Parameters<typeof executorAccessFor>[2], async root => {
      expect(root).toBe(workspace);
      return {} as ExecutorSessionApi;
    });
    const headers = { authorization: 'Bearer ' + first.apiKey, host: 'exec.example' };
    const socket = { remoteAddress: '192.0.2.5', encrypted: true };
    await expect(resolve({ headers, socket: { ...socket, encrypted: false } })).rejects.toMatchObject({ status: 401 });
    for (const change of [{ host: 'another.example' }, { 'x-forwarded-proto': 'https' }, { origin }, { 'x-dsh-invest-workspace': workspace }]) {
      await expect(resolve({ headers: { ...headers, ...change }, socket })).rejects.toMatchObject({ status: 401 });
    }
    const access = await resolve({ headers, socket });
    expect(await access.current()).toBe(true);
    const receipt = keys.deliver(first);
    expect(JSON.stringify(receipt)).not.toContain(first.apiKey);
    expect(await readFile(receipt.deliveryPath, 'utf8')).toBe(first.apiKey);
    expect(keys.delete(workspace, 'es_one', first.keyId)).toBe(true);
    await expect(readFile(receipt.deliveryPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await access.current()).toBe(false);
    await expect(resolve({ headers, socket })).rejects.toMatchObject({ status: 401 });
    expect(keys.resolve(second.apiKey)).toEqual({ workspace, executorSessionId: 'es_one' });
    expect(keys.list(workspace, 'es_one')).toEqual([{ keyId: second.keyId, name: 'second',
      suffix: second.suffix, createdAt: second.createdAt }]);
  } finally {
    keys.close();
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
