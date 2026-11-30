import { describe, expect, it, vi } from 'vitest';
import type { ActionRegistry, InvestAction } from 'dsh-invest';
import { apply, type HostCtx } from '../../src/index.ts';
import { FakeClock, flush } from './fake-clock.ts';
import { FakeDomain } from './fake-domain.ts';

interface Host {
  readonly ctx: HostCtx;
  readonly provided: Map<string, unknown>;
  readonly injections: Array<{ deps: readonly string[]; run: (injected: { get(name: string): unknown }) => (() => void) | void }>;
  readonly effects: Array<() => void>;
  readonly routes: Array<{ path: string; dispose?: () => void }>;
  readonly actions: string[];
  readonly clock: FakeClock;
  readonly domain: FakeDomain;
}

function makeHost(): Host {
  const provided = new Map<string, unknown>();
  const injections: Host['injections'] = [];
  const effects: Array<() => void> = [];
  const routes: Host['routes'] = [];
  const actions: string[] = [];
  const clock = new FakeClock(Date.parse('2026-11-29T00:00:00Z'));
  const domain = new FakeDomain();
  const storageFace = { open: async () => domain };
  const registry: ActionRegistry = {
    register(action: InvestAction) {
      actions.push(action.name);
      return () => {
        const at = actions.indexOf(action.name);
        if (at >= 0) actions.splice(at, 1);
      };
    },
    get: () => undefined,
    list: () => [],
    subscribe: () => () => {},
  };
  const webServer = {
    register(route: { path: string }) {
      const entry: { path: string; dispose?: () => void } = { path: route.path };
      routes.push(entry);
      return () => {
        const at = routes.indexOf(entry);
        if (at >= 0) routes.splice(at, 1);
      };
    },
  };
  const ctx: HostCtx = {
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') effects.push(dispose);
    },
    logger: { warn: vi.fn(), info: vi.fn() },
    get(name) {
      if (name === 'storageDomain') return storageFace;
      if (name === 'workspaceRegistry') return { list: () => [{ id: 'w1', path: '/tmp/ws' }] };
      return undefined;
    },
    inject(deps, fn) {
      injections.push({ deps, run: fn as Host['injections'][number]['run'] });
    },
    on() {},
    emit() {},
    provide(name, value) {
      provided.set(name, value);
    },
  };
  return { ctx, provided, injections, effects, routes, actions, clock, domain };
}

function runInjection(host: Host, dep: string, value: unknown): (() => void) | void {
  const injection = host.injections.find((one) => one.deps.includes(dep));
  return injection?.run({ get: (name: string) => (name === dep ? value : undefined) }) ?? undefined;
}

describe('host apply', () => {
  it('打开 domain、注册路由/动作，并提供 investSchedule', async () => {
    const host = makeHost();
    apply(host.ctx);
    const seam = host.provided.get('investSchedule') as { ready: boolean } | undefined;
    expect(seam).toBeDefined();
    expect(seam?.ready).toBe(false);

    runInjection(host, 'storageDomain', { open: async () => host.domain });
    await flush();

    expect((host.provided.get('investSchedule') as { ready: boolean }).ready).toBe(true);
    runInjection(host, 'webServer', {
      register(route: { path: string }) {
        host.routes.push({ path: route.path });
        return () => undefined;
      },
    });
    expect(host.routes.map((one) => one.path)).toContain('/dsh-invest-schedule');

    runInjection(host, 'investActions', {
      register(action: InvestAction) { host.actions.push(action.name); return () => undefined; },
      get: () => undefined,
      list: () => [],
      subscribe: () => () => {},
    });
    expect(host.actions).toEqual(expect.arrayContaining(['schedule.list', 'schedule.pause', 'schedule.resume', 'schedule.run', 'schedule.lastResult']));

    for (const dispose of host.effects.splice(0).reverse()) dispose();
    await flush();
  });

  it('investSchedule.declare 不依赖存储是否就绪', async () => {
    const host = makeHost();
    apply(host.ctx);
    const seam = host.provided.get('investSchedule') as {
      declare(declaration: unknown): () => void;
    };
    const dispose = seam.declare({
      id: 'core:catalog:refresh',
      owner: 'dsh-invest',
      title: { zh: '目录自动更新', en: 'Catalog refresh' },
      cadence: { zh: '每小时', en: 'Every hour' },
      status: () => 'active',
      nextAt: () => undefined,
    });
    expect(typeof dispose).toBe('function');
    expect(() => seam.declare({
      id: 'core:catalog:refresh',
      owner: 'dsh-invest',
      title: { zh: '目录自动更新', en: 'Catalog refresh' },
      cadence: { zh: '每小时', en: 'Every hour' },
      status: () => 'active',
      nextAt: () => undefined,
    })).toThrow(/已经注册/);
    dispose();
    for (const effect of host.effects.splice(0).reverse()) effect();
    await flush();
  });

  it('investSchedule 暴露 pause/resume/remove/runs/subscribe', async () => {
    const host = makeHost();
    apply(host.ctx);
    runInjection(host, 'storageDomain', { open: async () => host.domain });
    await flush();
    const seam = host.provided.get('investSchedule') as {
      create(input: unknown): Promise<{ ok: boolean; value?: { id: string } }>;
      pause(id: string): Promise<{ ok: boolean; value?: { status: string } }>;
      resume(id: string): Promise<{ ok: boolean; value?: { status: string } }>;
      runs(id: string): { runs: unknown[] } | undefined;
      remove(id: string): Promise<{ ok: boolean }>;
      subscribe(listener: () => void): () => void;
    };
    let changes = 0;
    const unsubscribe = seam.subscribe(() => { changes += 1; });
    const created = await seam.create({
      title: '可暂停',
      handler: 'executor.tick',
      workspace: '/tmp/ws',
      timing: { kind: 'cron', expression: '* * * * *', timeZone: 'UTC' },
    });
    if (!created.ok || created.value === undefined) throw new Error('create failed');
    expect(changes).toBeGreaterThan(0);

    const paused = await seam.pause(created.value.id);
    expect(paused.value?.status).toBe('paused');
    const resumed = await seam.resume(created.value.id);
    expect(resumed.value?.status).toBe('active');
    expect(seam.runs(created.value.id)?.runs).toEqual([]);
    await seam.remove(created.value.id);
    unsubscribe();

    for (const dispose of host.effects.splice(0).reverse()) dispose();
    await flush();
  });

  it('storageDomain 缺席时只降级，不抛', async () => {
    const host = makeHost();
    apply(host.ctx);
    runInjection(host, 'storageDomain', undefined);
    await flush();
    expect((host.provided.get('investSchedule') as { ready: boolean }).ready).toBe(false);
  });
});
