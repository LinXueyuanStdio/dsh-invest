import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { PendingExecutorEventLog } from 'dsh-invest-executor';
import {
  assertExecutorLogEvent,
  parseExecutorSessionHeaderLog,
  type ExecutorEventLog,
  type ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import type {
  ExecutorSessionPersistenceLog,
  ExecutorSessionWriterLog,
} from 'dsh-invest-executor-session-persistence';
import {
  createJsonlExecutorSessionPersistenceLog,
  type ExecutorSessionWarning,
} from 'dsh-invest-executor-session-persistence-jsonl';
import { createExecutorSessionServiceLog } from '../../../src/host/trading/executor-session-service-log.ts';

const NOW = 1762596181000;

function header(sessionId = 'exs_v2_1', createdAt = 1762596180000): ExecutorSessionHeaderLog {
  return parseExecutorSessionHeaderLog({
    v: 2,
    kind: 'header',
    sessionId,
    seq: 0,
    createdAt,
    by: 'human:lxy',
    timezone: 'Asia/Shanghai',
    restore: 'auto',
    agents: [],
    accounts: [{
      executorId: 'paper:binance:spot',
      pluginId: 'binance',
      kind: 'spot',
      mode: 'paper',
      venue: 'binance',
      accountId: 'acc-1',
      accountRef: 'vault:binance-paper-01',
      instruments: ['BTC/USDT'],
    }],
    policies: {},
    generation: 1,
  });
}

function pending(type: ExecutorEventLog['type'], data: unknown): PendingExecutorEventLog {
  return { v: 2, type, data };
}

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup(wrap?: (persistence: ExecutorSessionPersistenceLog) => ExecutorSessionPersistenceLog): Promise<{
  persistence: ExecutorSessionPersistenceLog;
  service: ReturnType<typeof createExecutorSessionServiceLog>;
  warnings: ExecutorSessionWarning[];
}> {
  const root = await mkdtemp(join(tmpdir(), 'executor-session-service-v2-'));
  roots.push(root);
  const warnings: ExecutorSessionWarning[] = [];
  const base = createJsonlExecutorSessionPersistenceLog({
    root,
    project: null,
    onWarning: (warning) => warnings.push(warning),
  });
  const persistence = wrap === undefined ? base : wrap(base);
  return { persistence, service: createExecutorSessionServiceLog({ persistence, now: () => NOW }), warnings };
}

/** 按住指定事件的 append，用来验证 stop 会等在途 link 结算再写终态。 */
function gateAppends(hold: (event: ExecutorEventLog) => boolean): {
  readonly wrap: (base: ExecutorSessionPersistenceLog) => ExecutorSessionPersistenceLog;
  readonly entered: Promise<void>;
  readonly release: () => void;
} {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let enter: () => void = () => undefined;
  const entered = new Promise<void>((resolve) => { enter = resolve; });
  const wrapWriter = (writer: ExecutorSessionWriterLog): ExecutorSessionWriterLog => ({
    ...writer,
    async append(events) {
      if (events.some(hold)) {
        enter();
        await gate;
      }
      return writer.append(events);
    },
  });
  return {
    wrap: (base) => ({
      ...base,
      async create(header) { return wrapWriter(await base.create(header)); },
      async open(sessionId) { return wrapWriter(await base.open(sessionId)); },
    }),
    entered,
    release: () => release(),
  };
}

/** `assertExecutorLogEvent` 是日志的准入门槛：seq 从 1 起连续，每条都要过 guard。 */
function expectValidLog(events: readonly ExecutorEventLog[]): void {
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]!;
    expect(event.v).toBe(2);
    expect(event.seq).toBe(index + 1);
    assertExecutorLogEvent(event);
  }
}

test('append stamps v/seq/at and refuses a payload the v2 guard rejects', async () => {
  const { persistence, service } = await setup();
  const handle = await service.create(header('exs_stamp'));
  expect(handle.lastSeq).toBe(0);

  await service.append(handle, pending('session/created', { by: 'host' }));
  expect(handle.lastSeq).toBe(1);
  expect(await persistence.read('exs_stamp')).toMatchObject([
    { v: 2, seq: 1, at: NOW, type: 'session/created', data: { by: 'host' } },
  ]);

  // link/agent-opened 的 agentSessionId 是必填 text：guard 拒绝时既不动 lastSeq 也不落盘。
  await expect(service.append(handle, pending('link/agent-opened', { agentSessionId: '' })))
    .rejects.toMatchObject({ code: 'invalid-event' });
  expect(handle.lastSeq).toBe(1);
  expect((await persistence.read('exs_stamp')).map((event) => event.type)).toEqual(['session/created']);
  await handle.close();
});

test('create, start, link, unlink, stop produce one guard-valid log with stopped last', async () => {
  const { persistence, service, warnings } = await setup();
  const handle = await service.create(header('exs_life'));
  await service.append(handle, pending('session/created', { by: 'host' }));
  await service.append(handle, pending('session/started', { by: 'host' }));
  expect(handle.state).toBe('running');

  expect(await service.link('exs_life', 'agent-1')).toBe(true);
  expect(await service.link('exs_life', 'agent-2')).toBe(true);
  expect(await service.listAgents('exs_life')).toEqual(['agent-1', 'agent-2']);
  // 已打开的 agent 不重复打开。
  expect(await service.link('exs_life', 'agent-1')).toBe(false);

  expect(await service.unlink('exs_life', 'agent-1')).toBe(true);
  expect(await service.listAgents('exs_life')).toEqual(['agent-2']);
  // 没打开的 agent 没有可关的。
  expect(await service.unlink('exs_life', 'agent-1')).toBe(false);

  expect(await service.stop('exs_life')).toBe(true);
  expect(handle.state).toBe('stopped');
  const events = await persistence.read('exs_life');
  expectValidLog(events);
  expect(events.map((event) => event.type)).toEqual([
    'session/created',
    'session/started',
    'link/agent-opened',
    'link/agent-opened',
    'link/agent-closed',
    // stop 先把仍然开着的 agent-2 关掉，再写终态。
    'link/agent-closed',
    'session/stopped',
  ]);
  // link 的 opened/closed 都由 host 写；stop 的关闭理由是 stopped 而不是 user。
  expect(events[2]?.data).toEqual({ agentSessionId: 'agent-1', by: 'host' });
  expect(events[4]?.data).toEqual({ agentSessionId: 'agent-1', reason: 'user' });
  expect(events.slice(-2).map((event) => event.data)).toEqual([
    { agentSessionId: 'agent-2', reason: 'stopped' },
    { reason: 'user', by: 'host' },
  ]);
  expect(events.at(-1)?.type).toBe('session/stopped');

  // 终态之后：listAgents 空，link/unlink/第二次 stop 全 false。
  expect(await service.listAgents('exs_life')).toEqual([]);
  expect(await service.link('exs_life', 'agent-3')).toBe(false);
  expect(await service.unlink('exs_life', 'agent-2')).toBe(false);
  expect(await service.unlink('exs_life')).toBe(false);
  expect(await service.stop('exs_life')).toBe(false);
  expect((await persistence.read('exs_life')).map((event) => event.type)).toEqual(events.map((event) => event.type));

  const reopened = await service.open('exs_life');
  expect(reopened?.state).toBe('stopped');
  expect(await service.listAgents('exs_life')).toEqual([]);
  await reopened?.close();

  expect(warnings).toEqual([]);
});

test('unlink without an agent closes every open link as separate guard-valid events', async () => {
  const { persistence, service } = await setup();
  const handle = await service.create(header('exs_all'));
  await service.append(handle, pending('session/created', { by: 'host' }));
  await service.append(handle, pending('session/started', { by: 'host' }));
  await service.link('exs_all', 'agent-1');
  await service.link('exs_all', 'agent-2');

  expect(await service.unlink('exs_all')).toBe(true);
  expect(await service.listAgents('exs_all')).toEqual([]);
  expect(await service.unlink('exs_all')).toBe(false);

  const events = await persistence.read('exs_all');
  expectValidLog(events);
  expect(events.filter((event) => event.type === 'link/agent-closed').map((event) => event.data)).toEqual([
    { agentSessionId: 'agent-1', reason: 'user' },
    { agentSessionId: 'agent-2', reason: 'user' },
  ]);
  // 全部关掉之后仍可重新打开，fold 不把 closed 当成永久黑名单。
  expect(await service.link('exs_all', 'agent-1')).toBe(true);
  expect(await service.listAgents('exs_all')).toEqual(['agent-1']);
  await handle.close();
});

test('link works on a created session whose log is not materialized yet', async () => {
  const { persistence, service } = await setup();
  const handle = await service.create(header('exs_fresh'));
  expect(await service.link('exs_fresh', 'agent-1')).toBe(true);
  expect(await service.listAgents('exs_fresh')).toEqual(['agent-1']);
  const events = await persistence.read('exs_fresh');
  expectValidLog(events);
  expect(events.map((event) => event.type)).toEqual(['link/agent-opened']);
  await handle.close();
});

test('unknown sessions are undefined/false/empty rather than an error', async () => {
  const { service } = await setup();
  expect(await service.open('missing')).toBeUndefined();
  expect(await service.listAgents('missing')).toEqual([]);
  expect(await service.link('missing', 'agent-1')).toBe(false);
  expect(await service.unlink('missing')).toBe(false);
  expect(await service.stop('missing')).toBe(false);
});

test('stop waits for an in-flight link before writing the terminal event', async () => {
  const gate = gateAppends((event) => event.type === 'link/agent-opened');
  const { persistence, service } = await setup(gate.wrap);
  const handle = await service.create(header('exs_race'));
  await service.append(handle, pending('session/created', { by: 'host' }));
  await service.append(handle, pending('session/started', { by: 'host' }));

  const linking = service.link('exs_race', 'agent-1');
  await gate.entered; // link 已停在 append 上
  const stopping = service.stop('exs_race');
  gate.release();
  expect(await linking).toBe(true);
  expect(await stopping).toBe(true);

  const events = await persistence.read('exs_race');
  expectValidLog(events);
  expect(events.map((event) => event.type)).toEqual([
    'session/created',
    'session/started',
    'link/agent-opened',
    // stop 等在途 link 结算后，同批关掉它再写终态。
    'link/agent-closed',
    'session/stopped',
  ]);
  expect(events.at(-2)?.data).toEqual({ agentSessionId: 'agent-1', reason: 'stopped' });
  expect(events.at(-1)?.type).toBe('session/stopped');
});

test('concurrent appends are serialized into one contiguous seq block', async () => {
  const { persistence, service } = await setup();
  const handle = await service.create(header('exs_parallel'));
  await service.append(handle, pending('session/created', { by: 'host' }));
  await service.append(handle, pending('session/started', { by: 'host' }));

  // 两个在途 append：seq 在串行链内盖，所以不撞号、也不抛 sequence。
  await Promise.all([
    service.append(handle, pending('title/title', { title: 'first' })),
    service.append(handle, pending('title/title', { title: 'second' })),
  ]);

  const events = await persistence.read('exs_parallel');
  expectValidLog(events);
  expect(events.map((event) => event.type)).toEqual([
    'session/created',
    'session/started',
    'title/title',
    'title/title',
  ]);
  expect(events.slice(2).map((event) => (event.data as { readonly title: string }).title))
    .toEqual(['first', 'second']);
  expect(handle.lastSeq).toBe(4);
  await handle.close();
});

test('an append already in flight when stop starts still lands before the terminal event', async () => {
  const gate = gateAppends((event) => event.type === 'title/title');
  const { persistence, service } = await setup(gate.wrap);
  const handle = await service.create(header('exs_append_race'));
  await service.append(handle, pending('session/created', { by: 'host' }));
  await service.append(handle, pending('session/started', { by: 'host' }));

  const writing = service.append(handle, pending('title/title', { title: 'before-stop' }));
  await gate.entered; // append 已停在自己的写入上
  const stopping = service.stop('exs_append_race');
  gate.release();
  await expect(writing).resolves.toBeUndefined();
  expect(await stopping).toBe(true);

  const events = await persistence.read('exs_append_race');
  expectValidLog(events);
  expect(events.map((event) => event.type)).toEqual([
    'session/created',
    'session/started',
    'title/title',
    'session/stopped',
  ]);
});

test('stop takes a custom reason and later appends fail closed', async () => {
  const { persistence, service } = await setup();
  const handle = await service.create(header('exs_reason'));
  await service.append(handle, pending('session/created', { by: 'host' }));
  await service.append(handle, pending('session/started', { by: 'host' }));

  expect(await service.stop('exs_reason', 'backtest')).toBe(true);
  expect((await persistence.read('exs_reason')).at(-1)?.data).toEqual({ reason: 'backtest', by: 'host' });
  // stop 关了句柄：之后任何写入都是 closed，且不落第 4 条事件。
  await expect(service.append(handle, pending('title/title', { title: 'late' })))
    .rejects.toMatchObject({ code: 'closed' });
  expect((await persistence.read('exs_reason')).map((event) => event.type))
    .toEqual(['session/created', 'session/started', 'session/stopped']);
});

test('close releases the lock without a lifecycle event; dispose lets the session reopen', async () => {
  const { persistence, service } = await setup();
  await service.create(header('exs_dispose'));
  const handle = await service.open('exs_dispose');
  await service.append(handle!, pending('session/created', { by: 'host' }));

  await service.close('exs_dispose');
  // close 不写事件，且幂等。
  expect((await persistence.read('exs_dispose')).map((event) => event.type)).toEqual(['session/created']);
  await service.close('exs_dispose');
  expect((await persistence.read('exs_dispose')).map((event) => event.type)).toEqual(['session/created']);

  // 锁已释放：重新 open 拿得到句柄与状态。
  const reopened = await service.open('exs_dispose');
  expect(reopened?.state).toBe('created');
  expect(await service.listAgents('exs_dispose')).toEqual([]);

  // dispose 关掉缓存的句柄并清空内部表；之后同一实例仍能重新 open。
  await service.dispose();
  const afterDispose = await service.open('exs_dispose');
  expect(afterDispose?.state).toBe('created');
  expect(afterDispose?.lastSeq).toBe(1);
  await service.dispose();
});

test('stop on a session that never started is refused by the log state machine', async () => {
  const { persistence, service } = await setup();
  const handle = await service.create(header('exs_idle'));
  await service.append(handle, pending('session/created', { by: 'host' }));

  // created -> stopped 不在 v2 转换表里：service 不合成非法终态，错误原样冒泡。
  await expect(service.stop('exs_idle')).rejects.toMatchObject({ code: 'invalid-transition' });
  expect(handle.state).toBe('created');
  expect((await persistence.read('exs_idle')).map((event) => event.type)).toEqual(['session/created']);
  expect(await service.listAgents('exs_idle')).toEqual([]);
  await handle.close();
});
