import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { ExecutorAccount, ExecutorV2 } from 'dsh-invest-executor';
import type { ClockSchedule, ClockTimers } from 'dsh-invest-executor-clock';
import type { ExecutorSessionHandleV2 } from 'dsh-invest-executor-session';
import {
  assertExecutorV2Event,
  parseExecutorSessionHeaderV2,
  type ExecutorEventV2,
  type ExecutorSessionHeaderV2,
} from 'dsh-invest-executor-session-format';
import type { ExecutorSessionPersistenceV2 } from 'dsh-invest-executor-session-persistence';
import { createJsonlExecutorSessionPersistenceV2 } from 'dsh-invest-executor-session-persistence-jsonl';
import {
  createExecutorSessionHostV2,
  type ExecutorSessionHostV2,
} from '../../../src/host/trading/executor-session-host-v2.ts';

const NOW = 1762596181000;
const SESSION = 'exs_host_v2';
const EXEC = 'paper:binance:spot';
const EVERY_MINUTE: ClockSchedule = { kind: 'every', everyMs: 60_000 };

const ACCOUNT: ExecutorAccount = {
  accountId: 'acc-1',
  mode: 'paper',
  venue: 'binance',
  accountRef: 'vault:binance-paper-01',
  currency: 'USDT',
};

function header(sessionId = SESSION): ExecutorSessionHeaderV2 {
  return parseExecutorSessionHeaderV2({
    v: 2,
    kind: 'header',
    sessionId,
    seq: 0,
    createdAt: 1762596180000,
    by: 'human:lxy',
    timezone: 'Asia/Shanghai',
    restore: 'auto',
    agents: [],
    accounts: [{
      executorId: EXEC,
      pluginId: 'binance',
      kind: 'spot',
      mode: 'paper',
      venue: 'binance',
      accountId: ACCOUNT.accountId,
      accountRef: ACCOUNT.accountRef,
      instruments: ['BTC/USDT'],
    }],
    policies: {},
    generation: 1,
  });
}

interface FakeExecutor {
  readonly executor: ExecutorV2;
  readonly closes: string[];
}

/** 执行器替身：宿主编排只关心它被建了几次、什么时候被关，不关心它怎么下单。 */
function fakeExecutor(): FakeExecutor {
  const closes: string[] = [];
  return {
    closes,
    executor: {
      executorId: EXEC,
      pluginId: 'binance',
      kind: 'spot',
      account: ACCOUNT,
      actions: () => [],
      inbox: () => [],
      claim: () => [],
      async submit() {
        throw new Error('fake executor does not execute actions');
      },
      async pumpOne() {
        return undefined;
      },
      async close() {
        closes.push(EXEC);
      },
    },
  };
}

function fakeTimers(start = NOW): { readonly timers: ClockTimers; readonly armed: number[] } {
  let current = start;
  let next = 0;
  const armed: number[] = [];
  return {
    timers: {
      setTimer: (_run, delay) => {
        armed.push(current + delay);
        next += 1;
        return next;
      },
      clearTimer: () => undefined,
    },
    armed,
  };
}

const roots: string[] = [];
const hosts: ExecutorSessionHostV2[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose().catch(() => undefined)));
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

interface Rig {
  readonly persistence: ExecutorSessionPersistenceV2;
  readonly host: ExecutorSessionHostV2;
  /** 每 buildExecutors 一次就压一个替身进来，用来数「这个会话被建过几次 compose」。 */
  readonly built: FakeExecutor[];
  readonly armed: number[];
}

async function rig(options: {
  persistence?: ExecutorSessionPersistenceV2;
  onAttach?: (handle: ExecutorSessionHandleV2) => void;
  onDetach?: (executorSessionId: string) => void;
} = {}): Promise<Rig> {
  let persistence = options.persistence;
  if (persistence === undefined) {
    const root = await mkdtemp(join(tmpdir(), 'executor-session-host-v2-'));
    roots.push(root);
    persistence = createJsonlExecutorSessionPersistenceV2({ root, project: null });
  }
  const built: FakeExecutor[] = [];
  const time = fakeTimers();
  const host = createExecutorSessionHostV2({
    persistence,
    buildExecutors: () => {
      const fake = fakeExecutor();
      built.push(fake);
      return [fake.executor];
    },
    scheduleOf: () => EVERY_MINUTE,
    now: () => NOW,
    timers: time.timers,
    ...(options.onAttach === undefined ? {} : { onAttach: options.onAttach }),
    ...(options.onDetach === undefined ? {} : { onDetach: options.onDetach }),
  });
  hosts.push(host);
  return { persistence, host, built, armed: time.armed };
}

/**
 * loop 的 scheduler/armed 是 start 之后异步落盘的，create/open 返回时它可能还在路上。
 * 等日志长到预期条数再断言，避免用固定 sleep 猜 I/O 时长。
 */
async function logOf(
  persistence: ExecutorSessionPersistenceV2,
  sessionId: string,
  atLeast: number,
): Promise<readonly ExecutorEventV2[]> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const events = await persistence.read(sessionId);
    if (events.length >= atLeast) return events;
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`timed out waiting for ${String(atLeast)} events in ${sessionId}`);
}

function expectGuardValid(events: readonly ExecutorEventV2[]): void {
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]!;
    expect(event.v).toBe(2);
    expect(event.seq).toBe(index + 1);
    assertExecutorV2Event(event);
  }
}

test('create writes created/started and arms the scheduler', async () => {
  const { host, persistence, built, armed } = await rig();

  const handle = await host.create(header(), 'human:lxy');
  expect(handle.state).toBe('running');
  expect(built).toHaveLength(1);

  const events = await logOf(persistence, SESSION, 3);
  expectGuardValid(events);
  // v2 的第一批就是这两条：状态先落盘，循环随后武装（v1 的 clock/started 不再出现）。
  expect(events.map((event) => event.type)).toEqual([
    'session/created',
    'session/started',
    'scheduler/armed',
  ]);
  expect(events[0]?.data).toEqual({ by: 'human:lxy' });
  expect(events[1]?.data).toEqual({ by: 'human:lxy' });
  expect(events.every((event) => event.at === NOW)).toBe(true);
  expect(events[2]?.data).toMatchObject({
    schedule: EVERY_MINUTE,
    committedAt: NOW,
    nextAt: NOW + 60_000,
  });
  expect(armed).toEqual([NOW + 60_000]);
  expect(host.composeOf(SESSION)).toBeDefined();
});

test('stop writes scheduler/stopped before session/stopped and releases the compose', async () => {
  const { host, persistence, built } = await rig();
  await host.create(header(), 'human:lxy');
  await logOf(persistence, SESSION, 3);

  expect(await host.stop(SESSION)).toBe(true);

  const events = await persistence.read(SESSION);
  expectGuardValid(events);
  expect(events.slice(-2).map((event) => event.type)).toEqual([
    'scheduler/stopped',
    'session/stopped',
  ]);
  expect(events.at(-2)?.data).toMatchObject({ reason: 'session-closed' });
  expect(events.at(-1)?.data).toEqual({ reason: 'user', by: 'host' });
  // 执行器随 compose 一起关掉；缓存也不该留下。
  expect(built[0]?.closes).toEqual([EXEC]);
  expect(host.composeOf(SESSION)).toBeUndefined();
  // 终态之后再 stop 是 no-op，也不往日志里补东西。
  expect(await host.stop(SESSION)).toBe(false);
  expect((await persistence.read(SESSION)).map((event) => event.type)).toEqual(
    events.map((event) => event.type),
  );
});

test('concurrent stops write one terminal block and both settle', async () => {
  const { host, persistence } = await rig();
  await host.create(header(), 'human:lxy');
  await logOf(persistence, SESSION, 3);

  // 第一次 stop 同步占位，第二次只等它结算并回答 false——不写第二条终态、也不撞 closed。
  const results = await Promise.allSettled([host.stop(SESSION), host.stop(SESSION)]);
  expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
  expect(results.map((result) => result.status === 'fulfilled' ? result.value : result.reason))
    .toEqual([true, false]);

  const events = await persistence.read(SESSION);
  expectGuardValid(events);
  expect(events.filter((event) => event.type === 'scheduler/stopped')).toHaveLength(1);
  expect(events.filter((event) => event.type === 'session/stopped')).toHaveLength(1);
  expect(events.slice(-2).map((event) => event.type)).toEqual([
    'scheduler/stopped',
    'session/stopped',
  ]);
});

test('open returns undefined for a session that does not exist', async () => {
  const { host } = await rig();
  expect(await host.open('exs_missing')).toBeUndefined();
});

test('forwards onAttach and onDetach around the loop lifetime', async () => {
  const attached: string[] = [];
  const detached: string[] = [];
  const { host } = await rig({
    onAttach: (handle) => { attached.push(handle.id); },
    onDetach: (executorSessionId) => { detached.push(executorSessionId); },
  });

  await host.create(header(), 'human:lxy');
  expect(attached).toEqual([SESSION]);
  expect(detached).toEqual([]);

  await host.stop(SESSION);
  expect(detached).toEqual([SESSION]);
});

test('open leaves a stopped session detached', async () => {
  const { host, persistence, built, armed } = await rig();
  await host.create(header(), 'human:lxy');
  await logOf(persistence, SESSION, 3);
  await host.stop(SESSION);
  const before = await persistence.read(SESSION);
  const armedBefore = armed.length;

  const reopened = await host.open(SESSION);
  expect(reopened?.state).toBe('stopped');
  // 终态日志只读：不建 compose、不武装循环、不追加任何事件。
  expect(await persistence.read(SESSION)).toEqual(before);
  expect(built).toHaveLength(1);
  expect(armed).toHaveLength(armedBefore);
  expect(host.composeOf(SESSION)).toBeUndefined();
});

test('open attaches a running session whose log has no terminal event', async () => {
  const { host, persistence, built, armed } = await rig();
  await host.create(header(), 'human:lxy');
  await logOf(persistence, SESSION, 3);

  // close 只释放循环/句柄与锁：会补 scheduler/stopped，但不写 session 终态。
  await host.close(SESSION);
  const released = await persistence.read(SESSION);
  expect(released.at(-1)?.type).toBe('scheduler/stopped');
  expect(released.some((event) => event.type === 'session/stopped')).toBe(false);

  const reopened = await host.open(SESSION);
  expect(reopened?.state).toBe('running');
  const events = await logOf(persistence, SESSION, released.length + 1);
  expectGuardValid(events);
  expect(events.at(-1)?.type).toBe('scheduler/armed');
  expect(events.filter((event) => event.type === 'scheduler/armed')).toHaveLength(2);
  // 句柄换过：旧 compose 随 close 关掉，新 compose 是第二个执行器。
  expect(built).toHaveLength(2);
  expect(built[0]?.closes).toEqual([EXEC]);
  expect(built[1]?.closes).toEqual([]);
  expect(armed).toHaveLength(2);
});

test('link, listAgents and unlink delegate to the shared v2 log', async () => {
  const { host, persistence } = await rig();
  await host.create(header(), 'human:lxy');
  await logOf(persistence, SESSION, 3);

  expect(await host.link(SESSION, 'agent-1')).toBe(true);
  expect(await host.link(SESSION, 'agent-2')).toBe(true);
  // 同一个 agent 不重复开。
  expect(await host.link(SESSION, 'agent-1')).toBe(false);
  expect(await host.listAgents(SESSION)).toEqual(['agent-1', 'agent-2']);
  expect(await host.unlink(SESSION, 'agent-1')).toBe(true);
  expect(await host.listAgents(SESSION)).toEqual(['agent-2']);
  expect(await host.unlink(SESSION, 'agent-1')).toBe(false);

  const events = await persistence.read(SESSION);
  expectGuardValid(events);
  expect(events.filter((event) => event.type.startsWith('link/')).map((event) => [
    event.type,
    event.data,
  ])).toEqual([
    ['link/agent-opened', { agentSessionId: 'agent-1', by: 'host' }],
    ['link/agent-opened', { agentSessionId: 'agent-2', by: 'host' }],
    ['link/agent-closed', { agentSessionId: 'agent-1', reason: 'user' }],
  ]);
});

test('dispose stops the loop and releases the lock for a fresh host', async () => {
  const first = await rig();
  await first.host.create(header(), 'human:lxy');
  await logOf(first.persistence, SESSION, 3);

  await first.host.dispose();
  expect(first.built[0]?.closes).toEqual([EXEC]);
  const disposed = await first.persistence.read(SESSION);
  expect(disposed.at(-1)?.type).toBe('scheduler/stopped');

  // session.lock 若没释放，这里会以 duplicate 抛错而不是安静地打开。
  const second = await rig({ persistence: first.persistence });
  const reopened = await second.host.open(SESSION);
  expect(reopened?.state).toBe('running');
  const events = await logOf(second.persistence, SESSION, disposed.length + 1);
  expectGuardValid(events);
  expect(events.slice(-2).map((event) => event.type)).toEqual([
    'scheduler/stopped',
    'scheduler/armed',
  ]);
  expect(second.built).toHaveLength(1);
});
