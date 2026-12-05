import { describe, expect, it } from 'vitest';
import type { ActionRegistry, InvestAction } from 'dsh-invest';
import type { Domain } from '@deepseek-ai/dsh-storage-domain';
import { scheduleDomain, type ScheduleDomain } from '../../src/host/domain.ts';
import { ScheduleService } from '../../src/host/service.ts';
import { registerScheduleActions } from '../../src/host/actions.ts';
import { FakeDomain } from './fake-domain.ts';

const CRON = { kind: 'cron', expression: '* * * * *', timeZone: 'UTC' } as const;

function setup() {
  const domain = new FakeDomain();
  const service = new ScheduleService({
    domain: domain as unknown as Domain<ScheduleDomain>,
    now: () => Date.parse('2026-11-29T00:00:00Z'),
    randomId: (() => {
      let next = 0;
      return () => `id-${String(++next)}`;
    })(),
  });
  const actions = new Map<string, InvestAction>();
  const registry = {
    register(action: InvestAction) {
      actions.set(action.name, action);
      return () => { actions.delete(action.name); };
    },
  } as unknown as ActionRegistry;
  service.registerHandler('event-alert', () => {});
  const dispose = registerScheduleActions(registry, service);
  return { service, actions, dispose };
}

describe('me.schedule.* 动作', () => {
  it('注册七个动作', () => {
    const { service, actions, dispose } = setup();
    expect([...actions.keys()]).toEqual(expect.arrayContaining([
      'me.schedule.list', 'me.schedule.create', 'me.schedule.update',
      'me.schedule.pause', 'me.schedule.resume', 'me.schedule.run', 'me.schedule.lastResult',
    ]));
    dispose();
    void service.dispose();
  });

  it('create 记录动作上下文的 sessionId，workspace 可省', async () => {
    const { service, actions, dispose } = setup();
    const created = await actions.get('me.schedule.create')?.run(
      { title: '全局', handler: 'event-alert', timing: CRON },
      { sessionId: 'sess-1' },
    ) as { id: string; sessionId?: string; workspace?: string };
    expect(created.sessionId).toBe('sess-1');
    expect(created.workspace).toBeUndefined();
    const updated = await actions.get('me.schedule.update')?.run({ id: created.id, workspace: null }) as { workspace?: string };
    expect(updated.workspace).toBeUndefined();
    dispose();
    await service.dispose();
  });

  it('未注册 handler 被拒，错误码是 bad-args', async () => {
    const { service, actions, dispose } = setup();
    await expect(actions.get('me.schedule.create')?.run(
      { title: 'x', handler: 'nope', timing: CRON },
      {},
    )).rejects.toMatchObject({ code: 'bad-args' });
    dispose();
    await service.dispose();
  });
});
