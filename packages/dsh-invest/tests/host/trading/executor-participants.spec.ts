import { expect, it } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createSqliteExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-sqlite';
import { createExecutorKeyStore } from '../../../src/host/trading/executor-keys.ts';
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createMessageAction } from '../../../src/host/trading/executor-messages.ts';
import { executorAccessFor } from '../../../src/host/trading/executor-access.ts';

it('authenticates only the configured TLS origin and rechecks keys on rotation', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'executor-access-'));
  const file = join(workspace, 'es_one', 'session.sqlite');
  const persistence = createSqliteExecutorSessionPersistence({ root: workspace });
  await (await persistence.create(sampleHeader('es_one'))).close();
  const open = () => createExecutorKeyStore({
    origin: () => 'https://exec.example',
    persistenceFor: async () => persistence,
    async *discover() { yield { workspace, executorSessionId: 'es_one', persistence }; },
  });
  let keys = open();
  try {
    const first = await keys.create(workspace, 'es_one', 'first');
    const [route, secret] = first.apiKey.slice('dsh_es_'.length).split('.');
    expect(JSON.parse(Buffer.from(route!, 'base64url').toString())).toEqual(['https://exec.example', 'es_one']);
    expect(await keys.resolve('dsh_es_' + secret)).toBeUndefined();
    expect(await keys.resolve('dsh_es_different.' + secret)).toBeUndefined();
    const second = await keys.create(workspace, 'es_one', 'second');
    expect(await keys.list(workspace, 'es_one')).toHaveLength(2);
    expect(await keys.list('other', 'es_one')).toHaveLength(0);
    expect(await keys.delete('other', 'es_one', first.keyId)).toBe(false);
    expect(await keys.delete(workspace, 'es_two', first.keyId)).toBe(false);
    expect(JSON.stringify(await keys.list(workspace, 'es_one'))).not.toContain(first.apiKey);
    persistence.closeIdle();
    expect((await readFile(file)).includes(first.apiKey)).toBe(false);
    keys = open();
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
    expect(await keys.delete(workspace, 'es_one', first.keyId)).toBe(true);
    expect(await access.current()).toBe(false);
    await expect(resolve({ headers, socket })).rejects.toMatchObject({ status: 401 });
    expect(await keys.resolve(second.apiKey)).toEqual({ workspace, executorSessionId: 'es_one' });
    expect(await keys.list(workspace, 'es_one')).toEqual([{ keyId: second.keyId, name: 'second',
      suffix: second.suffix, createdAt: second.createdAt }]);
  } finally {
    persistence.closeIdle();
    await rm(workspace, { recursive: true, force: true });
  }
});

it('moves only the owning session digest and does not restore revoked keys after restart', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'executor-migrate-'));
  const legacyFile = join(workspace, 'executor-keys.sqlite');
  const persistence = createSqliteExecutorSessionPersistence({ root: workspace });
  const executorSessionId = 'es_move';
  const apiKey = 'dsh_es_' + randomBytes(32).toString('base64url');
  const digest = createHash('sha256').update(apiKey).digest('hex');
  const open = () => createExecutorKeyStore({
    legacyFile, persistenceFor: async () => persistence,
    async *discover() { yield { workspace, executorSessionId, persistence }; },
  });
  try {
    await (await persistence.create(sampleHeader(executorSessionId))).close();
    const legacy = new DatabaseSync(legacyFile);
    try {
      legacy.exec('CREATE TABLE executor_api_keys(keyId, digest, workspace, executorSessionId, name, suffix, createdAt)');
      const insert = legacy.prepare('INSERT INTO executor_api_keys VALUES (?, ?, ?, ?, ?, ?, ?)');
      insert.run('first', digest, workspace, executorSessionId, 'client', apiKey.slice(-4), 1);
      insert.run('second', 'unrelated', 'other', executorSessionId, 'another', '0000', 2);
      const keys = open();
      expect(await keys.resolve(apiKey)).toEqual({ workspace, executorSessionId });
      expect(legacy.prepare('SELECT keyId FROM executor_api_keys').all()).toEqual([{ keyId: 'second' }]);
      expect(persistence.keys.digests(workspace, executorSessionId)).toEqual([digest]);
      expect(await keys.delete(workspace, executorSessionId, 'first')).toBe(true);
      persistence.closeIdle();
      expect(await open().resolve(apiKey)).toBeUndefined();
    } finally { legacy.close(); }
  } finally {
    persistence.closeIdle();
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
