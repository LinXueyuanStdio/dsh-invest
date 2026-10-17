/**
 * 注册/卸载:两半都只通过 `ctx.inject(['investEngines'])` 接入。
 *
 * 这里用结构替身而不是真 cordis:要证明的是「服务缺席/形状不符时不抛错、只告警」
 * 这些装配期的失败形态 —— 它们坏掉时界面不会报错,只会静默地没有 pine 引擎。
 */
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as host from '../src/index.ts';
import * as client from '../src/client/index.ts';
import type { EngineInfo, InvestEngine } from 'dsh-invest';

interface FakeRegistry {
  register(engine: InvestEngine): () => void;
  get(language: string): InvestEngine | undefined;
  list(): readonly EngineInfo[];
}

interface InjectedLike {
  get(name: string): unknown;
}

interface CtxOptions {
  serviceAtApply?: unknown;
  serviceAtInject?: unknown;
  withGet?: boolean;
  withInject?: boolean;
  withEffect?: boolean;
  /** true = 服务稍后到位,由 `deliver` 触发注入回调。 */
  defer?: boolean;
}

function createRegistry(): FakeRegistry {
  const engines = new Map<string, InvestEngine>();
  return {
    register(engine) {
      engines.set(engine.language, engine);
      return () => { engines.delete(engine.language); };
    },
    get: (language) => engines.get(language),
    list: () => [...engines.values()].map(({ language, side, capabilities }) => ({
      language,
      side,
      incremental: capabilities.incremental,
    })),
  };
}

function setup(options: CtxOptions = {}) {
  const registry = createRegistry();
  const serviceAtApply = 'serviceAtApply' in options ? options.serviceAtApply : registry;
  const serviceAtInject = 'serviceAtInject' in options ? options.serviceAtInject : registry;
  const effects: { dispose: () => void; label?: string }[] = [];
  let pending: ((injected: InjectedLike) => void) | undefined;

  const deliver = (service: unknown = serviceAtInject): void => {
    if (pending === undefined) throw new Error('inject 回调还没被登记');
    pending({ get: () => service });
  };

  const ctx: Record<string, unknown> = {};
  if (options.withGet !== false) {
    ctx.get = (name: string): unknown => (name === 'investEngines' ? serviceAtApply : undefined);
  }
  if (options.withInject !== false) {
    ctx.inject = (deps: readonly string[], fn: (injected: InjectedLike) => void): void => {
      expect(deps).toEqual(['investEngines']);
      if (options.defer === true) pending = fn;
      else fn({ get: () => serviceAtInject });
    };
  }
  if (options.withEffect !== false) {
    ctx.effect = (fn: () => () => void, label?: string): void => {
      effects.push({ dispose: fn(), label });
    };
  }

  return { ctx, registry, effects, deliver };
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe.each([
  ['host', host, 'host'],
  ['client', client, 'client'],
] as const)('%s 半', (_name, half, side) => {
  it('导出 name 与 apply', () => {
    expect(half.name).toBe('dsh-invest-pine');
    expect(typeof half.apply).toBe('function');
  });

  it('注册 pine 引擎,disposer 撤销注册', () => {
    const { ctx, registry, effects } = setup();
    half.apply(ctx as never);

    expect(registry.get('pine')).toMatchObject({
      language: 'pine',
      side,
      capabilities: { incremental: true, visibleRange: true, inputs: true },
    });
    expect(registry.list()).toEqual([{ language: 'pine', side, incremental: true }]);
    expect(effects).toHaveLength(1);
    expect(effects[0]?.label).toBe(`pine:${side}`);

    effects[0]?.dispose();
    expect(registry.get('pine')).toBeUndefined();
    // 没有服务缺席/形状不符的告警:这是一条干净路径。
    expect(warn).not.toHaveBeenCalled();
  });

  it('apply 时服务缺席只告警,不抛错;服务到位后再注册', () => {
    const { ctx, registry, deliver } = setup({
      serviceAtApply: undefined,
      serviceAtInject: undefined,
      defer: true,
    });

    expect(() => half.apply(ctx as never)).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('investEngines 服务尚未就绪');
    expect(registry.get('pine')).toBeUndefined();

    // 服务晚到:同一个注入回调拿到真注册表后才注册。
    deliver(registry);
    expect(registry.get('pine')).toBeDefined();
  });

  it('服务形状不认识时只告警,不抛错也不注册', () => {
    const { ctx, registry } = setup({ serviceAtInject: { register: 'not a function' } });

    expect(() => half.apply(ctx as never)).not.toThrow();
    expect(registry.get('pine')).toBeUndefined();
    expect(String(warn.mock.calls[0]?.[0])).toContain('形状');
  });

  it('ctx.inject 缺席时只告警,不抛错', () => {
    const { ctx, registry } = setup({ withInject: false });

    expect(() => half.apply(ctx as never)).not.toThrow();
    expect(registry.get('pine')).toBeUndefined();
    expect(String(warn.mock.calls[0]?.[0])).toContain('ctx.inject 不可用');
  });

  it('ctx.effect 缺席时仍注册(但没有生命周期可撤销),并告警', () => {
    const { ctx, registry } = setup({ withEffect: false });

    expect(() => half.apply(ctx as never)).not.toThrow();
    expect(registry.get('pine')).toBeDefined();
    expect(String(warn.mock.calls[0]?.[0])).toContain('ctx.effect 不可用');
  });

  it('ctx.get 缺席时不误报「服务尚未就绪」', () => {
    const { ctx } = setup({ withGet: false });

    expect(() => half.apply(ctx as never)).not.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('值层面的依赖边界', () => {
  const sources = [
    'src/index.ts',
    'src/client/index.ts',
    'src/client/engine.ts',
    'src/host/engine.ts',
    'src/shared/register.ts',
    'src/shared/run.ts',
  ];

  it('核心只以 `import type` 出现,没有值 import / 值 re-export', async () => {
    for (const source of sources) {
      const text = await readFile(new URL(`../${source}`, import.meta.url), 'utf8');
      expect(text, source).not.toMatch(/import\s+(?!type\b)[^;\n]*from\s+['"]dsh-invest['"]/);
      expect(text, source).not.toMatch(/export\s+(?!type\b)[^;\n]*from\s+['"]dsh-invest['"]/);
    }
  });
});
