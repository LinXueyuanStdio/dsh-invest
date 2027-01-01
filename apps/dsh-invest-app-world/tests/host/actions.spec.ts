import { describe, expect, it } from 'vitest';
import type { ActionRegistry, InvestAction } from 'dsh-invest';
import { apply, name } from '../../src/index.ts';
import { registerWorldActions } from '../../src/host/actions.ts';
import { WORLD_ACTION_COMPARE, WORLD_ACTION_FOCUS, WORLD_PAGE_KIND } from '../../src/shared/world.ts';

function fakeRegistry(): { registry: ActionRegistry; actions: Map<string, InvestAction>; descriptions: Map<string, string>; releases: Array<() => void> } {
  const actions = new Map<string, InvestAction>();
  const descriptions = new Map<string, string>();
  const releases: Array<() => void> = [];
  const registry = {
    register(action: InvestAction) {
      if (actions.has(action.name)) throw new Error('duplicate');
      actions.set(action.name, action);
      const release = () => { actions.delete(action.name); };
      releases.push(release);
      return release;
    },
    describe(id: string, text: string) {
      descriptions.set(id, text);
      return () => { descriptions.delete(id); };
    },
  } as unknown as ActionRegistry;
  return { registry, actions, descriptions, releases };
}

describe('world.focus / world.compare', () => {
  it('注册两条 host display 动作，并带分组提示', () => {
    const { registry, actions, descriptions, releases } = fakeRegistry();
    const dispose = registerWorldActions(registry);
    expect([...actions.keys()].sort()).toEqual([WORLD_ACTION_COMPARE, WORLD_ACTION_FOCUS]);
    for (const action of actions.values()) {
      expect(action.side).toBe('host');
      expect(action.class).toBe('display');
      expect(action.idempotency).toBe('pure');
    }
    expect(descriptions.get('world')).toContain('world.focus');
    dispose();
    expect(actions.size).toBe(0);
    expect(releases).toHaveLength(2);
    expect(descriptions.size).toBe(0);
  });

  it('world.focus 收窄参数；reveal 让世界页在页面栈里定位', async () => {
    const { registry, actions } = fakeRegistry();
    const dispose = registerWorldActions(registry);
    const action = actions.get(WORLD_ACTION_FOCUS)!;
    const result = await action.run({
      country: 'China',
      indicatorCode: 'ny.gdp.pcap.cd',
      lens: 'growth',
      mode: 'change',
      year: '2022',
      compare: ['USA', 'IND'],
    });
    expect(result).toEqual({
      focus: {
        country: 'China',
        indicatorCode: 'ny.gdp.pcap.cd',
        lens: 'growth',
        mode: 'change',
        year: '2022',
        compare: ['USA', 'IND'],
      },
    });
    expect(action.reveal?.(result)).toEqual({
      kind: WORLD_PAGE_KIND,
      params: { country: 'China', lens: 'growth', indicator: 'ny.gdp.pcap.cd', mode: 'change', year: '2022', compare: ['USA', 'IND'] },
      title: '世界',
    });
    await expect(action.run({ year: 'latest' })).resolves.toEqual({ focus: { year: null } });
    await expect(action.run({ year: '24' })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ lens: 'wrong' })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ indicatorCode: 'A;B' })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ compare: ['a', 'b', 'c', 'd'] })).rejects.toMatchObject({ code: 'bad-args' });
    dispose();
  });

  it('world.compare 需要 2–3 个国家，并把第一个国家放在当前聚焦', async () => {
    const { registry, actions } = fakeRegistry();
    const dispose = registerWorldActions(registry);
    const action = actions.get(WORLD_ACTION_COMPARE)!;
    const result = await action.run({ countries: ['CHN', 'USA'], indicatorCode: 'SP.POP.TOTL', mode: 'level' });
    expect(result).toEqual({
      focus: {
        country: 'CHN',
        indicatorCode: 'SP.POP.TOTL',
        mode: 'level',
        compare: ['CHN', 'USA'],
      },
    });
    await expect(action.run({ countries: ['CHN'] })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ countries: ['CHN', 'USA', 'IND', 'BRA'] })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({})).rejects.toMatchObject({ code: 'bad-args' });
    dispose();
  });
});

describe('host apply', () => {
  it('装配世界页的场景及其来源，撤销注入时一并卸载', () => {
    const scenes = new Map<string, (data: unknown) => true | string>();
    const bindings = new Map<string, string>();
    const invest = {
      provideScene({ id, validate }: { id: string; validate: (data: unknown) => true | string }) {
        scenes.set(id, validate);
        return () => scenes.delete(id);
      },
      provideSceneBinding({ scene, source }: { scene: string; source: string }) {
        bindings.set(scene, source);
        return () => bindings.delete(scene);
      },
    };
    let cleanup: void | (() => void);
    apply({
      effect: () => undefined,
      inject(deps, attach) {
        if (deps[0] === 'invest') cleanup = attach({ get: () => invest });
      },
    });
    expect([...scenes.keys()]).toEqual([...bindings.keys()]);
    expect(Object.fromEntries(bindings)).toEqual({
      'world:countries': 'worldbank:countries', 'world:boundaries': 'natural-earth:countries',
      'world:sources': 'worldbank:sources', 'world:indicator': 'worldbank:indicator',
      'world:indicators': 'worldbank:indicators', 'world:snapshot': 'worldbank:snapshot', 'world:fx': 'chinamoney:ccpr',
    });
    expect(scenes.get('world:indicator')?.({ readings: [] })).toBe(true);
    expect(scenes.get('world:indicator')?.({ rows: [] })).toBeTypeOf('string');
    cleanup!();
    expect(bindings.size + scenes.size).toBe(0);
  });

  it('没有 investActions 时安静地什么都不做', () => {
    expect(name).toBe('dsh-invest-app-world');
    expect(() => apply({ effect: () => undefined })).not.toThrow();
  });

  it('有 investActions 时注册，并在注入撤销时拿走自己的动作', () => {
    const { registry, actions } = fakeRegistry();
    let cleanup: (() => void) | undefined;
    apply({
      effect: () => undefined,
      inject: (deps, fn) => {
        if (deps[0] !== 'investActions') return;
        const returned = fn({ get: (key) => key === 'investActions' ? registry : undefined });
        cleanup = typeof returned === 'function' ? returned : undefined;
        return { dispose() { cleanup?.(); } };
      },
    });
    expect(actions.size).toBe(2);
    cleanup?.();
    expect(actions.size).toBe(0);
  });
});
