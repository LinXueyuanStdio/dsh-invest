/**
 * stop-only 生命周期：`session/stopped` 是最后一条，停后不再接受控制。
 * @module tests/host/trading/executor-session-stop
 */

import { expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import {
  createMemoryExecutorSessionPersistence,
  type ExecutorSessionPersistence,
  type ExecutorSessionWriter,
} from 'dsh-invest-executor-session-persistence';
import { createInvestHandler } from '../../../src/index.ts';
import { createExecutorSessionService, type ExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts';
import type { ExecutorSessionRuntime } from '../../../src/host/trading/executor-session-runtime.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';
import { headerOf, fakeTimers, legacyFactory, TRADING_ACCOUNT } from './helpers/executor-session.ts';

/** 记录 append 的类型，用来钉住「release 在前、stopped 最后」。 */
function tracingPersistence(log: string[]): ExecutorSessionPersistence {
  const base = createMemoryExecutorSessionPersistence();
  const wrap = (writer: ExecutorSessionWriter): ExecutorSessionWriter => ({
    executorSessionId: writer.executorSessionId,
    header: writer.header,
    async append(events) {
      for (const event of events) log.push(`append:${event.type}`);
      await writer.append(events);
    },
    flush: () => writer.flush(),
    close: () => writer.close(),
  });
  return {
    create: async (header) => wrap(await base.create(header)),
    open: async (id) => wrap(await base.open(id)),
    list: () => base.list(),
    read: (id) => base.read(id),
    ...(base.readHeader === undefined ? {} : { readHeader: (id: string) => base.readHeader!(id) }),
  };
}

function rig(log: string[], override?: ExecutorSessionRuntime) {
  const persistence = tracingPersistence(log);
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({
    registry,
    factories: [legacyFactory()],
    rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }],
  });
  const runtime: ExecutorSessionRuntime = override ?? {
    async created() {},
    async opened() {},
    onBar() { return false; },
    wake() { return false; },
    async release(id) { log.push(`release:${id}`); },
    size: 0,
    clockOf: () => undefined,
    loopOf: () => undefined,
  };
  const service = createExecutorSessionService({
    persistence,
    registry,
    bind: host.bind,
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    createRuntime: () => runtime,
    now: () => 1,
  });
  return { service, persistence };
}

function invoke(
  handler: ReturnType<typeof createInvestHandler>,
  method: string,
  url: string,
): Promise<{ statusCode: number; body: string }> {
  const out = { statusCode: 0, body: '' };
  const response = {
    set statusCode(value: number) { out.statusCode = value; },
    get statusCode() { return out.statusCode; },
    setHeader() {},
    end(body?: string) { out.body = body ?? ''; },
  };
  const done = handler(
    { method, url, headers: {}, socket: { remoteAddress: '127.0.0.1' } } as never,
    response as never,
  );
  return Promise.resolve(done).then(() => out);
}

it('stops the runtime first and writes session/stopped last', async () => {
  const log: string[] = [];
  const { service, persistence } = rig(log);
  await service.create(headerOf());
  expect(service.activeIds()).toEqual(['es_1']);

  expect(await service.stop('es_1')).toBe(true);

  const releaseAt = log.indexOf('release:es_1');
  const stoppedAt = log.indexOf('append:session/stopped');
  expect(releaseAt).toBeGreaterThan(-1);
  expect(stoppedAt).toBeGreaterThan(releaseAt);
  expect(log.at(-1)).toBe('append:session/stopped');
  expect(log.filter((entry) => entry === 'append:session/stopped')).toHaveLength(1);
  expect(log.some((entry) => entry.includes('session/paused'))).toBe(false);

  const events = await persistence.read('es_1');
  expect(events.at(-1)).toMatchObject({ type: 'session/stopped', data: { reason: 'user' } });
  expect(events.some((event) => event.type === 'session/paused')).toBe(false);
});

it('stops the real runtime before writing session/stopped', async () => {
  const log: string[] = [];
  const persistence = tracingPersistence(log);
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({
    registry,
    factories: [legacyFactory()],
    rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }],
  });
  const time = fakeTimers();
  const service = createExecutorSessionService({
    persistence,
    registry,
    bind: host.bind,
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    now: time.now,
    timers: time.timers,
  });
  await service.create(headerOf());

  expect(await service.stop('es_1')).toBe(true);

  const events = await persistence.read('es_1');
  const types = events.map((event) => event.type);
  expect(types).toContain('clock/stopped');
  expect(types.indexOf('clock/stopped')).toBeLessThan(types.indexOf('session/stopped'));
  expect(types.at(-1)).toBe('session/stopped');
  expect(log.at(-1)).toBe('append:session/stopped');
});

it('drops the session from activeIds and rejects a second stop', async () => {
  const { service } = rig([]);
  await service.create(headerOf());

  expect(await service.stop('es_1')).toBe(true);
  expect(service.activeIds()).toEqual([]);
  expect(await service.stop('es_1')).toBe(false);
  expect(await service.stop('missing')).toBe(false);
  expect(service.size).toBe(0);
});

it('serializes concurrent stops so only the first wins', async () => {
  const log: string[] = [];
  const { service, persistence } = rig(log);
  await service.create(headerOf());

  const [first, second] = await Promise.all([service.stop('es_1'), service.stop('es_1')]);
  expect(first).toBe(true);
  expect(second).toBe(false);
  expect(log.filter((entry) => entry === 'append:session/stopped')).toHaveLength(1);
  const events = await persistence.read('es_1');
  expect(events.at(-1)?.type).toBe('session/stopped');
});

it('dispose awaits an in-flight stop instead of closing under it', async () => {
  const log: string[] = [];
  let openGate = (): void => {};
  const gate = new Promise<void>((resolve) => { openGate = resolve; });
  let releases = 0;
  const gated: ExecutorSessionRuntime = {
    async created() {},
    async opened() {},
    onBar() { return false; },
    wake() { return false; },
    async release(id) {
      releases += 1;
      // 只拦住 stop 的那次 release，让 dispose 在 stop 还没落盘时启动。
      if (releases === 1) await gate;
      log.push(`release:${id}`);
    },
    size: 0,
    clockOf: () => undefined,
    loopOf: () => undefined,
  };
  const { service, persistence } = rig(log, gated);
  await service.create(headerOf());

  const stopped = service.stop('es_1');
  const disposed = service.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  openGate();

  await expect(Promise.all([stopped, disposed])).resolves.toEqual([true, undefined]);
  expect(service.size).toBe(0);
  const events = await persistence.read('es_1');
  expect(events.at(-1)?.type).toBe('session/stopped');
});

it('refuses to stop a failed session and leaves its log terminal', async () => {
  const log: string[] = [];
  const { service, persistence } = rig(log);
  const handle = await service.create(headerOf());
  await handle.append([{ type: 'session/failed', data: { reason: 'boom' }, seq: handle.lastSeq + 1, time: 1 }]);

  expect(await service.stop('es_1')).toBe(false);
  expect(service.activeIds()).toEqual([]);
  expect(log.some((entry) => entry === 'release:es_1')).toBe(false);

  const events = await persistence.read('es_1');
  expect(events.at(-1)?.type).toBe('session/failed');
  expect(events.some((event) => event.type === 'session/stopped')).toBe(false);
  await service.close('es_1');
});

it('no longer exposes pause or resume on the service interface', async () => {
  type PauseGone = 'pause' extends keyof ExecutorSessionService ? never : true;
  type ResumeGone = 'resume' extends keyof ExecutorSessionService ? never : true;
  const gone: [PauseGone, ResumeGone] = [true, true];
  expect(gone).toEqual([true, true]);

  const { service } = rig([]);
  expect('pause' in service).toBe(false);
  expect('resume' in service).toBe(false);
  expect(typeof service.stop).toBe('function');
  await service.dispose();
});

it('routes stop only; pause/resume are unknown routes', async () => {
  const calls: string[] = [];
  const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
    executorSessions: async () => ({} as ExecutorSessionApi),
    controlExecutorSession: async (_hints, id) => { calls.push(`stop:${id}`); return true; },
  });

  expect((await invoke(handler, 'POST', '/executor-sessions/es_1/pause')).statusCode).toBe(404);
  expect((await invoke(handler, 'POST', '/executor-sessions/es_1/resume')).statusCode).toBe(404);
  expect(calls).toEqual([]);

  const stopped = await invoke(handler, 'POST', '/executor-sessions/es_1/stop');
  expect(stopped.statusCode).toBe(200);
  expect(calls).toEqual(['stop:es_1']);
});
