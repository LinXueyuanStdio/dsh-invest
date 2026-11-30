import { describe, expect, it, vi } from 'vitest';
import type { Domain } from '@deepseek-ai/dsh-storage-domain';
import { scheduleDomain, type ScheduleDomain } from '../../src/host/domain.ts';
import { ScheduleService, type ScheduleHandlerInput } from '../../src/host/service.ts';
import { firstFutureOccurrence, nextAfter, normalizeTiming, parseTiming, resolveOccurrence } from '../../src/host/recurrence.ts';
import type { CreateScheduleInput, ScheduleTiming } from '../../src/shared/schedule.ts';
import { timingKey } from '../../src/shared/schedule.ts';
import { FakeClock, flush } from './fake-clock.ts';
import { FakeDomain } from './fake-domain.ts';
import { createFakeScheduler } from './fake-scheduler.ts';

const CRON: ScheduleTiming = { kind: 'cron', expression: '* * * * *', timeZone: 'UTC' };

function makeDomain(): FakeDomain {
  return new FakeDomain();
}

function domainOf(fake: FakeDomain): Domain<ScheduleDomain> {
  return fake as unknown as Domain<ScheduleDomain>;
}

function makeService(options: {
  readonly clock: FakeClock;
  readonly domain?: FakeDomain;
  readonly handler?: (input: ScheduleHandlerInput) => void | Promise<void>;
  readonly timeoutMs?: number;
  readonly maxFailures?: number;
  readonly backoffBaseMs?: number;
  readonly isWorkspaceAvailable?: (workspace: string) => boolean | undefined;
}): { service: ScheduleService; domain: FakeDomain } {
  const domain = options.domain ?? makeDomain();
  const service = new ScheduleService({
    domain: domainOf(domain),
    now: () => options.clock.now,
    timers: options.clock.timersPort,
    timeoutMs: options.timeoutMs,
    maxFailures: options.maxFailures,
    backoffBaseMs: options.backoffBaseMs,
    isWorkspaceAvailable: options.isWorkspaceAvailable,
    randomId: (() => {
      let next = 0;
      return () => `id-${String(++next)}`;
    })(),
  });
  if (options.handler !== undefined) service.registerHandler('executor.tick', options.handler);
  return { service, domain };
}

function input(overrides: Partial<CreateScheduleInput> = {}): CreateScheduleInput {
  return {
    title: '每分钟检查',
    handler: 'executor.tick',
    workspace: '/tmp/ws',
    timing: CRON,
    payload: {},
    ...overrides,
  };
}

describe('domain 声明', () => {
  it('名字/版本/两张表符合宿主规则', () => {
    expect(scheduleDomain.name).toBe('dsh_invest_schedule');
    expect(scheduleDomain.version).toBe(1);
    expect(Object.keys(scheduleDomain.tables).sort()).toEqual(['runs', 'tasks']);
  });
});

describe('recurrence', () => {
  it('cron 保留显式时区并给出严格未来时点', () => {
    const timing: ScheduleTiming = { kind: 'cron', expression: '20 9 * * 1-5', timeZone: 'Asia/Shanghai' };
    expect(parseTiming(timing)).toBeDefined();
    expect(nextAfter(timing, Date.parse('2026-11-29T00:00:00Z'))).toBe('2026-11-30T01:20:00.000Z');
  });

  it('rrue 需要两行 DTSTART/RRULE', () => {
    expect(() => parseTiming({ kind: 'rrule', rrule: 'FREQ=DAILY' })).toThrow();
    const timing: ScheduleTiming = { kind: 'rrule', rrule: 'DTSTART:20261129T090000Z\nRRULE:FREQ=DAILY' };
    expect(firstFutureOccurrence(timing, Date.parse('2026-11-29T00:00:00Z'))).toBe('2026-11-29T09:00:00.000Z');
  });

  it('补跑取最新到期时点并给出下一个未来时点', () => {
    const occurrence = resolveOccurrence(CRON, '2026-11-29T00:01:00.000Z', Date.parse('2026-11-29T00:10:00Z'));
    expect(occurrence.occurrenceAt).toBe('2026-11-29T00:10:00.000Z');
    expect(occurrence.nextScheduledAt).toBe('2026-11-29T00:11:00.000Z');
  });

  it('写入前把 cron 规范成权威表达式', () => {
    expect(normalizeTiming({ kind: 'cron', expression: '05 09 * * 1-5', timeZone: 'Asia/Shanghai' }))
      .toEqual({ kind: 'cron', expression: '5 9 * * 1-5', timeZone: 'Asia/Shanghai' });
  });

  it('timingKey 对等价 cron 相同、对改时区不同', () => {
    expect(timingKey({ kind: 'cron', expression: ' 20 9 * * 1-5 ', timeZone: 'Asia/Shanghai' }))
      .toBe(timingKey({ kind: 'cron', expression: '20 9 * * 1-5', timeZone: 'Asia/Shanghai' }));
    expect(timingKey({ kind: 'cron', expression: '20 9 * * 1-5', timeZone: 'UTC' }))
      .not.toBe(timingKey({ kind: 'cron', expression: '20 9 * * 1-5', timeZone: 'Asia/Shanghai' }));
  });
});

describe('ScheduleService：创建与编辑', () => {
  it('创建时算第一个严格未来时点', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({ clock });
    const created = await service.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.scheduledAt).toBe('2026-11-29T00:01:00.000Z');
    expect(created.value.status).toBe('active');
    expect(created.value.nextAt).toBe('2026-11-29T00:01:00.000Z');
    await service.dispose();
  });

  it('等价编辑不移动已提交时点；改规则才重算', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({ clock });
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');
    const before = created.value.scheduledAt;
    clock.now = Date.parse('2026-11-29T00:00:10Z');

    const renamed = await service.update(created.value.id, { title: '改名' }, created.value.updatedAt);
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.value.scheduledAt).toBe(before);

    const equivalent = await service.update(created.value.id, { timing: { ...CRON } }, renamed.value.updatedAt);
    expect(equivalent.ok).toBe(true);
    if (!equivalent.ok) return;
    expect(equivalent.value.scheduledAt).toBe(before);

    const nonCanonical = await service.update(created.value.id, {
      timing: { kind: 'cron', expression: '*/1 * * * *', timeZone: 'UTC' },
    }, equivalent.value.updatedAt);
    expect(nonCanonical.ok).toBe(true);
    if (!nonCanonical.ok) return;
    expect(nonCanonical.value.scheduledAt).toBe(before);

    const changed = await service.update(created.value.id, {
      timing: { kind: 'cron', expression: '0 9 * * *', timeZone: 'UTC' },
    }, nonCanonical.value.updatedAt);
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    expect(changed.value.scheduledAt).toBe('2026-11-29T09:00:00.000Z');
    await service.dispose();
  });

  it('expectedUpdatedAt 不一致返回 schedule_conflict，且不写', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({ clock });
    const created = await service.create(input({ title: '原' }));
    if (!created.ok) throw new Error('create failed');

    const conflict = await service.update(created.value.id, { title: '新' }, '2020-01-01T00:00:00.000Z');
    expect(conflict).toMatchObject({ ok: false, code: 'schedule_conflict' });
    expect(service.view(created.value.id)?.title).toBe('原');

    const saved = await service.update(created.value.id, { title: '新' }, created.value.updatedAt);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value.title).toBe('新');
    expect(saved.value.updatedAt > created.value.updatedAt).toBe(true);
    await service.dispose();
  });

  it('暂停也带 CAS：版本不一致返回 schedule_conflict', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({ clock });
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');
    const conflict = await service.pause(created.value.id, '2020-01-01T00:00:00.000Z');
    expect(conflict).toMatchObject({ ok: false, code: 'schedule_conflict' });
    expect(service.view(created.value.id)?.status).toBe('active');
    const paused = await service.pause(created.value.id, created.value.updatedAt);
    expect(paused.ok).toBe(true);
    await service.dispose();
  });

  it('无效 timing 在创建时拒绝', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({ clock });
    const bad = await service.create(input({ timing: { kind: 'cron', expression: '0 0 9 * * *', timeZone: 'UTC' } }));
    expect(bad).toMatchObject({ ok: false, code: 'invalid-input' });
    await service.dispose();
  });
});

describe('ScheduleService：补跑、单实例与退避', () => {
  it('重启只补跑最近一次，然后推进到下一个未来时点', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const seen: string[] = [];
    const { service } = makeService({
      clock,
      handler: (event) => { seen.push(event.occurrenceAt); },
    });
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');

    clock.now = Date.parse('2026-11-29T00:10:00Z');
    service.start();
    await service.whenIdle();
    await flush();

    expect(seen).toEqual(['2026-11-29T00:10:00.000Z']);
    expect(service.view(created.value.id)?.scheduledAt).toBe('2026-11-29T00:11:00.000Z');
    expect(service.runsOf(created.value.id)?.runs).toHaveLength(1);
    expect(service.runsOf(created.value.id)?.runs[0]?.trigger).toBe('catchup');
    await service.dispose();
  });

  it('同一任务同时只跑一个实例；手动执行返回 busy', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const { service } = makeService({ clock, handler: async () => { await gate; } });
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');

    clock.now = Date.parse('2026-11-29T00:01:00Z');
    service.start();
    await flush();

    const busy = await service.runNow(created.value.id);
    expect(busy).toMatchObject({ ok: false, code: 'busy' });

    release?.();
    await service.whenIdle();
    await flush();
    await service.dispose();
  });

  it('超时落成失败的 run，并开始退避', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({
      clock,
      timeoutMs: 10,
      handler: () => new Promise<void>(() => { /* 永不 settle */ }),
    });
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');

    clock.now = Date.parse('2026-11-29T00:01:00Z');
    service.start();
    await flush();
    clock.advance(10);
    await service.whenIdle();
    await flush();

    const runs = service.runsOf(created.value.id)?.runs ?? [];
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ ok: false, error: 'timeout' });
    expect(service.view(created.value.id)?.failures).toBe(1);
    expect(service.view(created.value.id)?.nextAttemptAt).toBeDefined();
    await service.dispose();
  });

  it('连续失败到阈值后停用并保留任务', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({
      clock,
      maxFailures: 2,
      backoffBaseMs: 1_000,
      handler: () => { throw new Error('boom'); },
    });
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');

    clock.now = Date.parse('2026-11-29T00:01:00Z');
    service.start();
    await service.whenIdle();
    await flush();
    expect(service.view(created.value.id)?.failures).toBe(1);
    expect(service.view(created.value.id)?.nextAttemptAt).toBe('2026-11-29T00:01:01.000Z');

    clock.advance(1_000);
    await service.whenIdle();
    await flush();

    const view = service.view(created.value.id);
    expect(view).toMatchObject({ status: 'disabled', disabledReason: 'failures', failures: 2 });
    expect(service.list({ status: 'all' })).toHaveLength(1);
    await service.dispose();
  });

  it('已结束任务改到有未来时点的规则会重新开启', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({ clock, handler: () => undefined });
    const created = await service.create(input({
      timing: { kind: 'rrule', rrule: 'DTSTART:20261129T000100Z\nRRULE:FREQ=DAILY;COUNT=1' },
    }));
    if (!created.ok) throw new Error('create failed');

    clock.now = Date.parse('2026-11-29T00:01:00Z');
    service.start();
    await service.whenIdle();
    await flush();
    expect(service.view(created.value.id)?.status).toBe('ended');

    clock.now = Date.parse('2026-11-29T08:00:00Z');
    const updated = await service.update(created.value.id, { timing: CRON }, service.view(created.value.id)?.updatedAt);
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.value).toMatchObject({ status: 'active', scheduledAt: '2026-11-29T08:01:00.000Z' });
    await service.dispose();
  });

  it('工作区消失时标 disabled，不删除任务', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({ clock, isWorkspaceAvailable: () => false });
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');

    service.start();
    await service.whenIdle();
    await flush();

    const view = service.view(created.value.id);
    expect(view).toMatchObject({ status: 'disabled', disabledReason: 'workspace-missing' });
    expect(service.list({ status: 'all' })).toHaveLength(1);
    await service.dispose();
  });

  it('恢复清空失败并从当前时刻重算', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({
      clock,
      maxFailures: 1,
      handler: () => { throw new Error('boom'); },
    });
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');

    clock.now = Date.parse('2026-11-29T00:01:00Z');
    service.start();
    await service.whenIdle();
    await flush();
    expect(service.view(created.value.id)?.status).toBe('disabled');

    clock.now = Date.parse('2026-11-29T08:00:00Z');
    const resumed = await service.resume(created.value.id);
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    expect(resumed.value).toMatchObject({ status: 'active', failures: 0 });
    expect(resumed.value.scheduledAt).toBe('2026-11-29T08:01:00.000Z');
    await service.dispose();
  });
});

describe('处理器注册面', () => {
  it('注册时可带展示名，撤销后一起消失', () => {
    const clock = new FakeClock(0);
    const { service } = makeService({ clock });
    const dispose = service.registerHandler('acme.sync', () => undefined, '夜间同步');
    expect(service.handlersList()).toContainEqual({ id: 'acme.sync', label: '夜间同步' });
    dispose();
    expect(service.handlersList().some((handler) => handler.id === 'acme.sync')).toBe(false);
    void service.dispose();
  });
});

describe('原始规则的保留', () => {
  it('新建 daily / 编辑 weekly 后视图都带 rule', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service } = makeService({ clock });
    const created = await service.create({
      title: '每天检查',
      handler: 'executor.tick',
      workspace: '/tmp/ws',
      timing: { kind: 'daily', time: '09:20', timeZone: 'Asia/Shanghai' },
    });
    if (!created.ok) throw new Error('create failed');
    expect(created.value.timing).toEqual({ kind: 'cron', expression: '20 9 * * *', timeZone: 'Asia/Shanghai' });
    expect(created.value.rule).toEqual({ kind: 'daily', time: '09:20', timeZone: 'Asia/Shanghai' });

    const updated = await service.update(created.value.id, {
      timing: { kind: 'weekly', time: '10:30', weekdays: [1, 3], timeZone: 'Asia/Shanghai' },
    }, created.value.updatedAt);
    if (!updated.ok) throw new Error('update failed');
    expect(updated.value.rule).toEqual({ kind: 'weekly', time: '10:30', weekdays: [1, 3], timeZone: 'Asia/Shanghai' });
    expect(updated.value.timing).toEqual({ kind: 'cron', expression: '30 10 * * 1,3', timeZone: 'Asia/Shanghai' });
    void service.dispose();
  });
});

describe('ScheduleService：define 桥', () => {
  function bridged(clock: FakeClock) {
    const domain = new FakeDomain();
    const fake = createFakeScheduler(() => clock.now);
    const service = new ScheduleService({
      domain: domainOf(domain),
      now: () => clock.now,
      timers: clock.timersPort,
      scheduler: fake.service,
      randomId: (() => {
        let next = 0;
        return () => `id-${String(++next)}`;
      })(),
    });
    const handler = vi.fn(async (_input: ScheduleHandlerInput) => {});
    service.registerHandler('executor.tick', handler);
    return { service, domain, fake, handler };
  }

  it('启动后把任务 define 成 task: 条目', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service, fake } = bridged(clock);
    service.start();
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');
    expect(fake.defined.has(`task:${created.value.id}`)).toBe(true);
    await service.dispose();
  });

  it('due 的 run/onSettled 写 run 并推进 scheduledAt', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service, fake, handler } = bridged(clock);
    service.start();
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');
    const id = created.value.id;
    const spec = fake.defined.get(`task:${id}`);
    if (spec === undefined) throw new Error('not defined');
    const scheduledAt = Date.parse(created.value.scheduledAt);
    clock.advance(60_000);
    const outcome = await spec.run({ at: clock.now, scheduledAt, cause: 'due', signal: new AbortController().signal });
    await spec.onSettled?.({ at: clock.now, scheduledAt, cause: 'due', outcome });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]?.[0]).toMatchObject({ trigger: 'schedule' });
    expect(service.runsOf(id)?.runs[0]).toMatchObject({ trigger: 'schedule', ok: true });
    expect(service.view(id)?.scheduledAt).toBe('2026-11-29T00:02:00.000Z');
    await service.dispose();
  });

  it('runNow 走 manual，不推进 scheduledAt', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service, handler } = bridged(clock);
    service.start();
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');
    const id = created.value.id;
    const before = service.view(id)?.scheduledAt;
    clock.advance(30_000);
    const run = await service.runNow(id);
    expect(run.ok).toBe(true);
    expect(handler.mock.calls[0]?.[0]).toMatchObject({ trigger: 'manual' });
    expect(service.view(id)?.scheduledAt).toBe(before);
    await service.dispose();
  });

  it('pause/resume 写记录，移除会撤销 define', async () => {
    const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
    const { service, fake } = bridged(clock);
    service.start();
    const created = await service.create(input());
    if (!created.ok) throw new Error('create failed');
    const id = created.value.id;
    expect((await service.pause(id)).ok).toBe(true);
    expect(service.view(id)?.status).toBe('paused');
    expect((await service.resume(id)).ok).toBe(true);
    expect(service.view(id)?.status).toBe('active');
    await service.remove(id);
    expect(fake.defined.has(`task:${id}`)).toBe(false);
    await service.dispose();
  });
});
