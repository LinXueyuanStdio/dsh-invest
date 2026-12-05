/**
 * 事件提醒运行时的行为：判定、去重、cursor、源降级与宿主投递。
 *
 * llm / ctx.schedule / 事件源全部是假实现；这里只断言运行时自身的选择。
 */

import { describe, expect, it } from 'vitest';
import type { Domain } from '@deepseek-ai/dsh-storage-domain';
import { ScheduleService } from '../../src/host/service.ts';
import {
  EventWatchError,
  EventWatchRuntime,
  parseVerdicts,
  type EventLlmLike,
  type HostScheduleLike,
} from '../../src/host/event/runtime.ts';
import type { EventSource } from '../../src/host/event/sources.ts';
import type { EventWatchSpec } from '../../src/shared/event-alert.ts';
import type { ScheduleTask } from '../../src/shared/schedule.ts';
import type { ScheduleDomain } from '../../src/host/domain.ts';
import { FakeClock } from './fake-clock.ts';
import { FakeDomain } from './fake-domain.ts';

const AT = '2026-11-29T00:00:00.000Z';

interface Harness {
  readonly clock: FakeClock;
  readonly domain: FakeDomain;
  readonly service: ScheduleService;
  readonly runtime: EventWatchRuntime;
  readonly hostCalls: Array<Record<string, unknown>>;
  readonly sourceCalls: Array<{ source: string; since: string }>;
}

function spec(overrides: Partial<EventWatchSpec> = {}): EventWatchSpec {
  return {
    title: '业绩预告',
    query: '业绩预增',
    every: 60_000,
    lookbackMs: 86_400_000,
    delivery: 'inbox',
    ...overrides,
  };
}

function harness(options: {
  readonly sources?: readonly EventSource[];
  readonly llm?: EventLlmLike;
  readonly host?: HostScheduleLike;
  readonly hostPage?: boolean;
  readonly clock?: FakeClock;
} = {}): Harness {
  const clock = options.clock ?? new FakeClock(Date.parse(AT));
  const domain = new FakeDomain();
  const service = new ScheduleService({
    domain: domain as unknown as Domain<ScheduleDomain>,
    now: () => clock.now,
    timers: clock.timersPort,
    randomId: (() => { let next = 0; return () => `id-${String(++next)}`; })(),
  });
  const hostCalls: Array<Record<string, unknown>> = [];
  const sourceCalls: Array<{ source: string; since: string }> = [];
  const host: HostScheduleLike | undefined = options.host ?? {
    async create(request) {
      hostCalls.push(request as unknown as Record<string, unknown>);
      return { id: `host-${hostCalls.length}` };
    },
  };
  const runtime = new EventWatchRuntime({
    service,
    reads: () => undefined,
    llm: () => options.llm,
    hostSchedule: () => host,
    hostPage: () => options.hostPage ?? true,
    now: () => clock.now,
    randomId: (() => { let next = 0; return () => `r-${String(++next)}`; })(),
    warn: () => {},
    sources: options.sources ?? [],
  });
  service.registerHandler('event-alert', (input) => runtime.run(input), 'Event alert');
  return { clock, domain, service, runtime, hostCalls, sourceCalls };
}

async function createTask(test: Harness, watch: EventWatchSpec, sessionId?: string): Promise<ScheduleTask> {
  const created = await test.service.create({
    title: watch.title,
    handler: 'event-alert',
    payload: { spec: watch },
    timing: { kind: 'every', everyMs: watch.every, anchor: AT },
    ...(sessionId === undefined ? {} : { sessionId }),
  });
  if (!created.ok) throw new Error(created.message);
  return test.domain.tables.tasks.get(created.value.id) as ScheduleTask;
}

async function runTask(test: Harness, id: string): Promise<void> {
  const task = test.domain.tables.tasks.get(id) as ScheduleTask;
  await test.runtime.run({
    task,
    occurrenceAt: new Date(test.clock.now).toISOString(),
    trigger: 'schedule',
    signal: new AbortController().signal,
  });
}

/** 一个按脚本返回候选的源。 */
function sourceOf(
  id: string,
  candidates: () => Array<Record<string, unknown>>,
  calls: Array<{ source: string; since: string }>,
): EventSource {
  return {
    id,
    title: { zh: id, en: id },
    async search({ since }) {
      calls.push({ source: id, since });
      return candidates() as never;
    },
  };
}

function llmOf(text: string): EventLlmLike {
  return {
    listProviders: () => [{ id: 'fake-provider' }],
    listModels: async () => [{ id: 'fake-model' }],
    stream: () => (async function* () {
      yield { type: 'text-delta', text };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })(),
  };
}

describe('parseVerdicts', () => {
  it('按编号解析 YES/NO/UNKNOWN，缺行是 unknown', () => {
    const verdicts = parseVerdicts('1: YES | 预增\n2: NO | 无关', 3);
    expect(verdicts[0]).toEqual({ kind: 'yes', reason: '预增' });
    expect(verdicts[1]).toEqual({ kind: 'no', reason: '无关' });
    expect(verdicts[2]?.kind).toBe('unknown');
  });
});

describe('事件提醒运行时', () => {
  it('关键词过滤 + 模型判定 + occurrenceKey 去重', async () => {
    const calls: Array<{ source: string; since: string }> = [];
    let round = 0;
    const test = harness({
      llm: llmOf('1: YES | 预增'),
      sources: [sourceOf('fake:news', () => {
        round += 1;
        return [
          { id: 'a', at: '2026-11-29T00:00:10.000Z', title: '公司业绩预增', summary: '预增 50%' },
          { id: 'b', at: '2026-11-29T00:00:20.000Z', title: '无关公告' },
        ];
      }, calls)],
    });
    const watch = spec({ judge: { keywords: ['预增'], prompt: '业绩预增' } });
    const task = await createTask(test, watch);
    await runTask(test, task.id);

    const hits = test.service.hitsOf(task.id);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ verdict: 'llm', title: '公司业绩预增', reason: '预增', delivery: 'inbox' });
    expect(round).toBe(1);

    // 第二次运行：源仍返回同一批候选，occurrenceKey 去重后不应再写命中。
    test.clock.now += 60_000;
    await runTask(test, task.id);
    expect(test.service.hitsOf(task.id)).toHaveLength(1);
  });

  it('关键词排除的候选也推进 cursor，不会每轮重取', async () => {
    const calls: Array<{ source: string; since: string }> = [];
    const test = harness({
      sources: [sourceOf('fake:news', () => [
        { id: 'a', at: '2026-11-29T00:00:10.000Z', title: '公司业绩预增' },
        { id: 'b', at: '2026-11-29T00:00:20.000Z', title: '无关公告' },
      ], calls)],
    });
    const task = await createTask(test, spec({ judge: { keywords: ['预增'] } }));
    await runTask(test, task.id);

    const stored = test.domain.tables.tasks.get(task.id) as ScheduleTask;
    const cursor = (stored.payload['state'] as { cursor?: string }).cursor;
    expect(cursor).toBe('2026-11-29T00:00:20.000Z');

    test.clock.now += 60_000;
    await runTask(test, task.id);
    expect(calls[1]?.since).toBe(cursor);
  });

  it('重启从 cursor 续查；首跑只回看 lookbackMs', async () => {
    const calls: Array<{ source: string; since: string }> = [];
    const test = harness({ sources: [sourceOf('fake:news', () => [], calls)] });
    const watch = spec({ every: 60_000, lookbackMs: 3_600_000, judge: { keywords: ['预增'] } });
    const task = await createTask(test, watch);

    await runTask(test, task.id);
    expect(calls[0]?.since).toBe('2026-11-28T23:00:00.000Z');

    const stored = test.domain.tables.tasks.get(task.id) as ScheduleTask;
    const cursor = (stored.payload['state'] as { cursor?: string }).cursor;
    expect(cursor).toBe('2026-11-29T00:00:00.000Z');

    test.clock.now += 60_000;
    await runTask(test, task.id);
    expect(calls[1]?.since).toBe(cursor);
  });

  it('源不可用降级：其它源照常命中，cursor 不跳过失败窗口', async () => {
    const calls: Array<{ source: string; since: string }> = [];
    const failing: EventSource = {
      id: 'fake:failing',
      title: { zh: '失败源', en: 'failing' },
      async search() { throw new Error('upstream down'); },
    };
    const test = harness({
      sources: [
        failing,
        sourceOf('fake:news', () => [
          { id: 'a', at: '2026-11-29T00:00:10.000Z', title: '业绩预增' },
        ], calls),
      ],
    });
    const watch = spec({ every: 60_000, lookbackMs: 3_600_000, judge: { keywords: ['预增'] } });
    const task = await createTask(test, watch);
    await runTask(test, task.id);

    expect(test.service.hitsOf(task.id)).toHaveLength(1);
    const stored = test.domain.tables.tasks.get(task.id) as ScheduleTask;
    const state = stored.payload['state'] as { cursor?: string; notCovered?: readonly string[] };
    expect(state.notCovered?.some((one) => one.startsWith('unavailable: fake:failing'))).toBe(true);
    // 失败源的窗口下界是 2026-11-28T23:00:00Z；cursor 不能越过它。
    expect(state.cursor).toBe('2026-11-28T23:00:00.000Z');
  });

  it('模型判不出记 unknown：写 hit 但不投递', async () => {
    const calls: Array<{ source: string; since: string }> = [];
    const test = harness({
      llm: {
        listProviders: () => [{ id: 'p' }],
        listModels: async () => [{ id: 'm' }],
        stream: () => (async function* () {
          throw new Error('timeout');
        })(),
      },
      sources: [sourceOf('fake:news', () => [
        { id: 'a', at: '2026-11-29T00:00:10.000Z', title: '业绩预增' },
      ], calls)],
    });
    const watch = spec({ delivery: 'host', judge: { prompt: '是不是预增' } });
    const task = await createTask(test, watch);
    await runTask(test, task.id);
    const hits = test.service.hitsOf(task.id);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ verdict: 'unknown', delivery: 'inbox' });
    expect(test.hostCalls).toHaveLength(0);
  });

  it('崩溃恢复幂等：state 丢了也不重复写同一个 occurrenceKey', async () => {
    const calls: Array<{ source: string; since: string }> = [];
    const test = harness({ sources: [sourceOf('fake:news', () => [
      { id: 'a', at: '2026-11-29T00:00:10.000Z', title: '业绩预增' },
    ], calls)] });
    const task = await createTask(test, spec({ judge: { keywords: ['预增'] } }));
    await runTask(test, task.id);
    expect(test.service.hitsOf(task.id)).toHaveLength(1);

    // 模拟 hit 已落盘、state 还没写的崩溃窗口。
    await test.service.patchPayload(task.id, { state: {} });
    test.clock.now += 60_000;
    await runTask(test, task.id);
    expect(test.service.hitsOf(task.id)).toHaveLength(1);
  });

  it('delivery=host 建一条宿主一次性任务；有绑定会话用 session，没有用 new_once', async () => {
    const calls: Array<{ source: string; since: string }> = [];
    const candidates = () => [
      { id: 'a', at: '2026-11-29T00:00:10.000Z', title: '公司业绩预增', summary: '预增 50%', url: 'https://example.com/a' },
    ];
    const test = harness({
      sources: [sourceOf('fake:news', candidates, calls)],
      hostPage: true,
    });
    const watch = spec({ delivery: 'host', judge: { keywords: ['预增'] } });
    const task = await createTask(test, watch);
    await runTask(test, task.id);

    const hit = test.service.hitsOf(task.id)[0];
    expect(hit).toMatchObject({ delivery: 'host', deliveryRef: 'host-1' });
    expect(test.hostCalls[0]).toMatchObject({
      title: '业绩预告',
      timing: { kind: 'at', at: '2026-11-29T00:00:15.000Z' },
      target: { kind: 'new_once' },
    });
    expect(String(test.hostCalls[0]?.['prompt'])).toContain('公司业绩预增');
    expect(String(test.hostCalls[0]?.['prompt'])).toContain('https://example.com/a');

    // 绑定会话时目标是 session。
    const calls2: Array<{ source: string; since: string }> = [];
    const bound = harness({ sources: [sourceOf('fake:news', candidates, calls2)] });
    const boundWatch = spec({ title: '绑定会话', delivery: 'host', judge: { keywords: ['预增'] } });
    const boundTask = await createTask(bound, boundWatch, 'sess-1');
    await runTask(bound, boundTask.id);
    expect(bound.hostCalls[0]?.['target']).toEqual({ kind: 'session', sessionId: 'sess-1' });
  });

  it('delivery=host：宿主没装配 ctx.schedule 或全局关闭时，subscribe 直接拒绝', async () => {
    const noHost = harness();
    const runtime = new EventWatchRuntime({
      service: noHost.service,
      reads: () => undefined,
      llm: () => undefined,
      hostSchedule: () => undefined,
      hostPage: () => true,
      now: () => noHost.clock.now,
      warn: () => {},
    });
    expect(() => runtime.subscribe(spec({ delivery: 'host' }))).toThrow(EventWatchError);

    const off = new EventWatchRuntime({
      service: noHost.service,
      reads: () => undefined,
      llm: () => undefined,
      hostSchedule: () => ({ async create() { return { id: 'x' }; } }),
      hostPage: () => false,
      now: () => noHost.clock.now,
      warn: () => {},
    });
    expect(() => off.subscribe(spec({ delivery: 'host' }))).toThrow(expect.objectContaining({ code: 'host-disabled' }));
  });

  it('subscribe 落成 handler=event-alert 的任务，list 读回 spec', async () => {
    const test = harness();
    const handle = test.runtime.subscribe(spec({ every: 120_000 }), { sessionId: 'sess-1' });
    expect(handle.id).toMatch(/^task-/);
    await handle.ready;
    const list = test.runtime.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: handle.id,
      title: '业绩预告',
      status: 'active',
      spec: { query: '业绩预增', every: 120_000, delivery: 'inbox' },
    });
    await handle.pause();
    expect(test.service.view(handle.id)?.status).toBe('paused');
    await handle.resume();
    expect(test.service.view(handle.id)?.status).toBe('active');
    await handle.dispose();
    expect(test.service.view(handle.id)).toBeUndefined();
  });
});
