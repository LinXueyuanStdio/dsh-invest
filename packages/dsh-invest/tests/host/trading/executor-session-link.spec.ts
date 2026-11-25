import { expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createMemoryExecutorSessionPersistence, type ExecutorSessionPersistence, type ExecutorSessionWriter } from 'dsh-invest-executor-session-persistence';
import { projectLink } from 'dsh-invest-executor-session-projection';
import { createExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts';
import { createExecutorRouteHandler } from '../../../src/host/trading/executor-api-host.ts';
import type { ExecutorSessionRuntime } from '../../../src/host/trading/executor-session-runtime.ts';
import { headerOf, legacyFactory, TRADING_ACCOUNT } from './helpers/executor-session.ts';

type EventOf = Parameters<typeof projectLink>[0][number];

/** 把指定事件的 append 卡住，用来测 stop 与 link 的先后顺序。 */
function gatedPersistence(hold: (event: EventOf) => boolean) {
  const inner = createMemoryExecutorSessionPersistence();
  let openGate: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { openGate = resolve; });
  let enter: () => void = () => undefined;
  const entered = new Promise<void>((resolve) => { enter = resolve; });
  const wrap = (writer: ExecutorSessionWriter): ExecutorSessionWriter => ({
    ...writer,
    async append(events) {
      if (events.some(hold)) {
        enter();
        await gate;
      }
      return writer.append(events);
    },
  });
  const persistence: ExecutorSessionPersistence = {
    ...inner,
    async create(header) { return wrap(await inner.create(header)); },
    async open(executorSessionId) { return wrap(await inner.open(executorSessionId)); },
  };
  return { persistence, entered, release: () => openGate() };
}

function fakeRuntime(): ExecutorSessionRuntime {
  return {
    async created() {},
    async opened() {},
    onBar() { return false; },
    wake() { return false; },
    async release() {},
    size: 0,
    clockOf: () => undefined,
    loopOf: () => undefined,
  };
}

function rig() {
  return createExecutorSessionService({
    persistence: createMemoryExecutorSessionPersistence(),
    registry: new ExecutorRegistry(),
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    createRuntime: () => fakeRuntime(),
    now: () => 1,
  });
}

it('keeps two open agent sessions and closes one', async () => {
  const service = rig();
  await service.create(headerOf());
  expect(await service.link('es_1', 's1')).toBe(true);
  expect(await service.link('es_1', 's2')).toBe(true);
  expect(await service.listAgents('es_1')).toEqual(['s1', 's2']);
  expect(await service.unlink('es_1', 's1')).toBe(true);
  expect(await service.listAgents('es_1')).toEqual(['s2']);
  expect(await service.unlink('es_1')).toBe(true);
  expect(await service.listAgents('es_1')).toEqual([]);
  await service.close('es_1');
});

it('rejects an empty, duplicate, or unknown agent session', async () => {
  const service = rig();
  await service.create(headerOf());
  expect(await service.link('es_1', 's1')).toBe(true);
  expect(await service.link('es_1', 's1')).toBe(false);
  expect(await service.link('es_1', '')).toBe(false);
  expect(await service.link('missing', 's1')).toBe(false);
  expect(await service.unlink('es_1', 's2')).toBe(false);
  expect(await service.unlink('missing')).toBe(false);
  expect(await service.listAgents('es_1')).toEqual(['s1']);
  expect(await service.listAgents('missing')).toEqual([]);
  await service.close('es_1');
});

it('refuses link and unlink once the session is terminal', async () => {
  const stopped = rig();
  await stopped.create(headerOf(), { agentSessionId: 's1' });
  expect(await stopped.stop('es_1')).toBe(true);
  expect(await stopped.listAgents('es_1')).toEqual([]);
  expect(await stopped.link('es_1', 's2')).toBe(false);
  expect(await stopped.unlink('es_1', 's1')).toBe(false);
  expect(await stopped.unlink('es_1')).toBe(false);

  const failed = rig();
  const handle = await failed.create(headerOf());
  await handle.append([{ type: 'session/failed', data: { status: 'failed', message: 'boom' }, seq: handle.lastSeq + 1, time: 1 }]);
  expect(await failed.link('es_1', 's1')).toBe(false);
  expect(await failed.unlink('es_1')).toBe(false);
  expect(await failed.listAgents('es_1')).toEqual([]);
  await failed.close('es_1');
});

it('closes open links before session/stopped', async () => {
  const service = rig();
  await service.create(headerOf(), { agentSessionId: 's1' });
  expect(await service.link('es_1', 's2')).toBe(true);
  expect(await service.listAgents('es_1')).toEqual(['s1', 's2']);
  expect(await service.stop('es_1')).toBe(true);
  expect(await service.listAgents('es_1')).toEqual([]);

  const handle = (await service.open('es_1'))!;
  const read = async (): Promise<EventOf[]> => {
    const events: EventOf[] = [];
    for await (const event of handle.events()) events.push(event);
    return events;
  };
  const events = await read();
  const tail = events.slice(-2);
  expect(tail.map((event) => event.type)).toEqual(['link/unlinked', 'session/stopped']);
  expect(tail[0]).toMatchObject({ data: { reason: 'stopped' } });
  expect(projectLink(events).links.map((link) => link.status)).toEqual(['unlinked', 'unlinked']);

  // stopped 之后不再接受 link/unlink：日志不应再长出一条 link 事件。
  expect(await service.link('es_1', 's3')).toBe(false);
  expect(await service.unlink('es_1')).toBe(false);
  expect((await read()).map((event) => event.type)).toEqual(events.map((event) => event.type));
  await service.close('es_1');
});

it('serializes link behind a stop whose stopped write is still pending', async () => {
  const gated = gatedPersistence((event) => event.type === 'session/stopped');
  const service = createExecutorSessionService({
    persistence: gated.persistence,
    registry: new ExecutorRegistry(),
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    createRuntime: () => fakeRuntime(),
    now: () => 1,
  });
  await service.create(headerOf(), { agentSessionId: 's1' });
  const stopping = service.stop('es_1');
  // session/stopped 已排到 writer，但还没落盘：此时 link 必须让路。
  await gated.entered;
  const linked = await service.link('es_1', 's2');
  gated.release();
  expect(await stopping).toBe(true);
  expect(linked).toBe(false);

  const handle = (await service.open('es_1'))!;
  const events: EventOf[] = [];
  for await (const event of handle.events()) events.push(event);
  expect(events.slice(-2).map((event) => event.type)).toEqual(['link/unlinked', 'session/stopped']);
  expect(events.at(-2)).toMatchObject({ data: { reason: 'stopped' } });
  expect(projectLink(events).links.map((link) => link.status)).toEqual(['unlinked']);
  expect(events.filter((event) => event.type === 'link/agent' && (event.data as { sessionId?: string }).sessionId === 's2')).toEqual([]);
  expect(await service.listAgents('es_1')).toEqual([]);
  await service.close('es_1');
});

it('lets an in-flight link finish before stop closes the links', async () => {
  const gated = gatedPersistence((event) => event.type === 'link/agent' && (event.data as { sessionId?: string }).sessionId === 's2');
  const service = createExecutorSessionService({
    persistence: gated.persistence,
    registry: new ExecutorRegistry(),
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    createRuntime: () => fakeRuntime(),
    now: () => 1,
  });
  await service.create(headerOf(), { agentSessionId: 's1' });
  const linking = service.link('es_1', 's2');
  // link/agent 还卡在 writer 里；stop 必须等这条链结算，再读打开的 link。
  await gated.entered;
  const stopping = service.stop('es_1');
  gated.release();
  expect(await linking).toBe(true);
  expect(await stopping).toBe(true);

  const handle = (await service.open('es_1'))!;
  const events: EventOf[] = [];
  for await (const event of handle.events()) events.push(event);
  expect(events.slice(-2).map((event) => event.type)).toEqual(['link/unlinked', 'session/stopped']);
  expect(events.at(-2)).toMatchObject({ data: { reason: 'stopped' } });
  expect(projectLink(events).links.map((link) => link.status)).toEqual(['unlinked', 'unlinked']);
  expect(await service.listAgents('es_1')).toEqual([]);
  await service.close('es_1');
});

it('folds multiple links in the log and closes one', async () => {
  const service = rig();
  await service.create(headerOf());
  await service.link('es_1', 's1');
  await service.link('es_1', 's2');
  await service.unlink('es_1', 's1');
  const handle = (await service.open('es_1'))!;
  const events: EventOf[] = [];
  for await (const event of handle.events()) events.push(event);
  const state = projectLink(events);
  expect(state.links.map((link) => [link.sessionId, link.status])).toEqual([['s1', 'unlinked'], ['s2', 'linked']]);
  // 后 unlink 的那条 asOfSeq 更靠后。
  expect(state.links[0]!.asOfSeq).toBeGreaterThan(state.links[1]!.asOfSeq);
  // 旧口径：最后一条 link 事件。
  expect(state).toMatchObject({ status: 'unlinked', sessionId: 's1' });
  await service.close('es_1');
});

function response() {
  const out = { statusCode: 0, body: '' };
  return {
    out,
    res: {
      get statusCode() { return out.statusCode; },
      set statusCode(value: number) { out.statusCode = value; },
      setHeader() {},
      write(chunk: string) { out.body += chunk; },
      end(body?: string) { out.body += body ?? ''; },
    },
  };
}

it('passes an optional agentSessionId through the unlink route', async () => {
  const calls: string[] = [];
  const api = {
    async unlink(id: string, agentSessionId?: string) {
      calls.push(agentSessionId === undefined ? `unlink:${id}` : `unlink:${id}:${agentSessionId}`);
      return true;
    },
  } as unknown as ExecutorSessionApi;

  const fromBody = createExecutorRouteHandler({ api, body: async () => ({ agentSessionId: 's1' }) });
  let out = response();
  await fromBody({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/unlink');
  expect(out.out.statusCode).toBe(200);

  const fromQuery = createExecutorRouteHandler({ api });
  out = response();
  await fromQuery({ method: 'POST', url: '/executor-sessions/es_1/unlink?agentSessionId=s2', headers: {} }, out.res, '/executor-sessions/es_1/unlink');
  expect(out.out.statusCode).toBe(200);

  // 旧路由：没有 agentSessionId 就是解除全部。
  out = response();
  await fromQuery({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/unlink');
  expect(out.out.statusCode).toBe(200);

  const badBody = createExecutorRouteHandler({ api, body: async () => ({ agentSessionId: 42 }) });
  out = response();
  await badBody({ method: 'POST', headers: {} }, out.res, '/executor-sessions/es_1/unlink');
  expect(out.out.statusCode).toBe(400);

  expect(calls).toEqual(['unlink:es_1:s1', 'unlink:es_1:s2', 'unlink:es_1']);
});
