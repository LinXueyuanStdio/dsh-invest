import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createSqliteExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-sqlite';
import { createSessionTraces } from '../../../src/host/actions/session-traces.ts';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createInvestHandler } from '../../../src/index.ts';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';
import type { ActionTrace } from '../../../src/host/actions/catalog.ts';
import { FeedError } from '../../../src/host/feed/index.ts';
import { accessFailure, executorCall, executorHttp, type ExecutorAccess } from '../../../src/host/trading/executor-access.ts';
import { attachExecutorSocket } from '../../../src/host/trading/executor-socket.ts';

const strategy = { kind: 'strategy', strategySessionId: 'same', strategyId: 'trend', version: '1', expectedMode: 'paper' };
const executorSessionId = 'es_one';
const workspace = 'private-workspace';
const target = { kind: 'compose' };
const submit = { name: 'message.send', target, args: { text: 'private-message' }, rationale: 'private-rationale' };

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const release of cleanup.splice(0)) await release();
});

async function fixture() {
  const actions = createActionRegistry();
  const directory = await mkdtemp(join(tmpdir(), 'executor-calls-'));
  const store = createSqliteExecutorSessionPersistence({ root: join(directory, 'local') });
  const other = createSqliteExecutorSessionPersistence({ root: join(directory, 'foreign') });
  const writer = await store.create({ ...sampleHeader(executorSessionId), agents: ['same', 'other'] });
  const foreignWriter = await other.create(sampleHeader(executorSessionId));
  cleanup.push(async () => {
    await writer.close();
    await foreignWriter.close();
    store.closeIdle();
    other.closeIdle();
    await rm(directory, { recursive: true, force: true });
  });
  const source = createSessionTraces({
    workspaceFor: async () => workspace,
    storeFor: async root => root === workspace ? store : other,
    liveAgent: async () => undefined,
    warn: message => { throw new Error(message); },
  });
  const api = {
    snapshot: async () => ({
      executorSessionId, status: 'running', accounts: [{ mode: 'paper' }],
      link: { status: 'linked', sessionIds: ['same', 'other'] }, strategies: [strategy],
      actions: [{ available: true, name: 'message.send', target }],
    }),
    link: async () => true,
    submit: async () => ({ ok: true, status: 'queued' }),
  } as unknown as ExecutorSessionApi;
  const access: ExecutorAccess = {
    executorSessionId, workspace, actions, api, trace: source.strategy, current: async () => true,
  };
  const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
    actionTraces: async (_, filter) => source.read(workspace, filter),
  });
  async function read(query: string) {
    let payload = '';
    const response = {
      statusCode: 0, setHeader() {}, end(body: string) { payload = body; },
    };
    await handler({
      url: '/dsh-invest/action-traces?' + query, method: 'GET', socket: { remoteAddress: '127.0.0.1' },
    } as never, response as never);
    return { status: response.statusCode, ...JSON.parse(payload) } as {
      status: number; nextBeforeSeq?: number; traces: ActionTrace[];
    };
  }
  return { access, source, read, writer };
}

it('keeps waiting event reads scoped and rechecks the key and binding before returning', async () => {
  const { access } = await fixture();
  const path = '/executor-sessions/es_one/events?fromSeq=7&waitMs=500';
  const own = { seq: 7, type: 'plugin:strategy-market', data: { strategySessionId: 'same', frames: [] } };
  access.actions.register({
    name: 'executor.list_events', side: 'host', title: 'events', idempotency: 'pure', args: { type: 'object' },
    async run(input) {
      expect(input).toMatchObject({ fromSeq: 7, waitMs: 500 });
      return { events: [own, { ...own, seq: 8, data: { strategySessionId: 'other' } }] };
    },
  });
  await expect(executorHttp(access, 'GET', path, 'same', null)).resolves.toEqual({
    events: [own, { seq: 8, type: own.type }],
  });
  const expired = { ...access, current: async () => false };
  await expect(executorHttp(expired, 'GET', path, 'same', null)).rejects.toMatchObject({ status: 401 });
  const snapshot = await access.api.snapshot(executorSessionId);
  vi.spyOn(access.api, 'snapshot').mockResolvedValueOnce(snapshot).mockResolvedValue({ ...snapshot, strategies: [] });
  await expect(executorHttp(access, 'GET', path, 'same', null)).rejects.toMatchObject({ status: 403 });
  await expect(executorHttp(access, 'GET', path.replace('500', '1001'), 'same', null))
    .rejects.toMatchObject({ status: 400 });
});

it('distinguishes market failures from invalid strategy input without forwarding provider details', () => {
  for (const [code, status] of [['rate-limited', 429], ['not-covered', 422], ['upstream-error', 503]] as const) {
    const failure = accessFailure(new FeedError(code, 'private-provider-detail'));
    expect(failure).toMatchObject({ status, code, message: code });
  }
});

it('filters before limiting, isolates workspaces, executor targets and same-named callers', async () => {
  const { access, source, read } = await fixture();
  const entry = { action: 'executor.read_market', meta: false, at: 1, ms: 1, outcome: 'ok', argKeys: [] } as const;
  await (await source.beginAgent('same'))({ ...entry, sessionId: 'same' });
  await (await source.beginAgent('other'))({ ...entry, sessionId: 'other', executorSessionId });
  await executorHttp(access, 'POST', '/executor-sessions/es_one/actions', 'same', submit);
  await (await source.beginAgent('same'))({ ...entry, sessionId: 'same', executorSessionId: 'es_other' });
  await (await source.beginAgent('unrelated'))({ ...entry, sessionId: 'unrelated' });
  await source.strategy({ ...entry, executorSessionId, strategySessionId: 'same' }, 'foreign');
  const all = await read('executorSessionId=es_one&limit=2');
  expect(all).toMatchObject({ status: 200, nextBeforeSeq: 2, traces: [
    { action: 'executor.submit', strategySessionId: 'same', outcome: 'ok' },
    { sessionId: 'other' },
  ] });
  expect(JSON.stringify(all)).not.toContain('private-');
  expect(await read('executorSessionId=es_one&sessionId=same')).toMatchObject({ traces: [{ sessionId: 'same' }] });
  expect(await read('executorSessionId=es_one&strategySessionId=same')).toMatchObject({ traces: [{ strategySessionId: 'same' }] });
  expect((await read('strategySessionId=same')).status).toBe(400);
  expect((await read('executorSessionId=es_one&strategySessionId=same&sessionId=same')).status).toBe(400);
  expect((await read('')).status).toBe(400);
  expect((await read('executorSessionId=es_one&beforeSeq=2')).traces).toMatchObject([{ sessionId: 'same' }]);
  expect((await read('executorSessionId=es_one&afterSeq=2')).traces).toMatchObject([{ strategySessionId: 'same' }]);
  expect((await read('executorSessionId=missing')).status).toBe(404);
  expect(await read('executorSessionId=es_one&view=stats&limit=1')).toMatchObject({
    status: 200, traces: [], statistics: { current: { total: 3 } },
  });
  expect(await read('executorSessionId=es_one&view=stats&strategySessionId=same')).toMatchObject({
    statistics: { current: { total: 1 }, actions: [{ action: 'executor.submit' }] },
  });
  expect((await read('executorSessionId=es_one&view=stats&range=2m')).status).toBe(400);
  expect((await read('executorSessionId=es_one&view=stats&beforeSeq=2')).status).toBe(400);
  expect((await read('executorSessionId=es_one&range=5m&sessionId=same')).traces).toEqual([]);
});

it('applies combined event predicates before limiting and keeps statistics unfiltered', async () => {
  const { source, read } = await fixture();
  const record = await source.beginAgent('same');
  const entry = { action: 'chart.open', sessionId: 'same', at: Date.now(), ms: 2, meta: false, argKeys: ['ticker'] };
  await record({ ...entry, outcome: 'failed', code: 'E_EMPTY' });
  await record({ ...entry, outcome: 'ok' });
  await record({ ...entry, action: 'chart.close', outcome: 'failed' });
  const scope = 'executorSessionId=es_one&sessionId=same&range=5m';
  const result = await read(scope + '&action=chart.open&outcome=failed&search=ICK&limit=1');
  expect(result).toMatchObject({ status: 200, counts: { total: 2, failed: 1, rejected: 0, ok: 1 },
    traces: [{ seq: 1, code: 'E_EMPTY' }] });
  expect(result.nextBeforeSeq).toBeUndefined();
  expect(await read(scope + '&view=stats')).toMatchObject({ statistics: { current: { total: 3 } } });
  for (const bad of ['outcome=unknown', 'action=', 'action=a&action=b', 'search=%00', 'search=a&search=b', 'view=stats&search=x']) {
    expect((await read(scope + '&' + bad)).status).toBe(400);
  }
});

it('pins a slow call to its original session and retains its history after unlink', async () => {
  const { source, writer, read } = await fixture();
  const record = await source.beginAgent('same');
  await writer.append([{ v: 2, seq: 1, at: 1, type: 'link/agent-closed', data: { agentSessionId: 'same', reason: 'user' } }]);
  const call = { sessionId: 'same', at: 123, ms: 10, action: 'chart.open', meta: false, outcome: 'ok', argKeys: [] } as const;
  await record(call);
  await (await source.beginAgent('same'))(call);
  expect((await read('executorSessionId=es_one')).traces).toMatchObject([{ sessionId: 'same', seq: 1 }]);
});

it('captures WS link and submit once, without counting handshake or link validation', async () => {
  const { access, read } = await fixture();
  const events = new EventEmitter();
  const frames: string[] = [];
  const socket = Object.assign(events, {
    send(frame: string) { frames.push(frame); },
    close() { events.emit('close'); },
  });
  attachExecutorSocket(socket, access, async () => { throw new Error('unexpected subscription'); });
  try {
    events.emit('message', JSON.stringify({ ch: 'hello', protocol: 2 }));
    events.emit('message', JSON.stringify({ ch: 'call', id: 'link', name: 'executor.link', args: { executorSessionId, strategy } }));
    events.emit('message', JSON.stringify({ ch: 'call', id: 'submit', name: 'executor.submit', args: { executorSessionId, ...submit } }));
    await vi.waitFor(() => expect(frames.some(frame => frame.includes('"id":"submit"'))).toBe(true));
    expect((await read('executorSessionId=es_one')).traces.map(trace => trace.action)).toEqual(['executor.submit', 'executor.link']);
  } finally {
    socket.close();
  }
});

it('ignores unbound identities, records rejection and failure, never changes the returned result', async () => {
  const { access, read } = await fixture();
  const input = { executorSessionId, ...submit };
  await expect(executorCall(access, 'unbound', 'executor.submit', input)).rejects.toMatchObject({ status: 403 });
  await expect(executorCall(access, 'same', 'executor.submit', { ...input, actor: 'agent' })).rejects.toMatchObject({ status: 403 });
  access.api.submit = async () => { throw new Error('private-failure'); };
  await expect(executorCall(access, 'same', 'executor.submit', input)).rejects.toThrow('private-failure');
  await expect(executorCall(access, 'same', 'executor.submit', { ...input, name: 'unsupported' })).rejects.toMatchObject({ status: 403 });
  const report = await read('executorSessionId=es_one');
  expect(report).toMatchObject({ traces: [
    { outcome: 'rejected', code: 'unavailable-target' }, { outcome: 'failed' },
  ] });
  expect(JSON.stringify(report)).not.toContain('private-');
});
