import { afterEach, describe, expect, test, vi } from 'vitest';
import { apply } from '../../../src/index.ts';
import { createScriptEngineRegistry } from '../../../src/shared/indicator/registry.ts';
import type { ScriptEngine } from '../../../src/shared/indicator/engine.ts';

const disposers: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  vi.restoreAllMocks();
});

/** 一个最小指标引擎;注册表只关心它的元数据。 */
function engine(
  language = 'pine',
  side: ScriptEngine['side'] = 'host',
  capabilities: ScriptEngine['capabilities'] = { props: true, streaming: false, visibleRange: false, inputs: false },
): ScriptEngine {
  return {
    language,
    side,
    capabilities,
    prepare: vi.fn(), execute: vi.fn(),
  };
}

describe('指标引擎注册表', () => {
  test('按语言注册与读取', () => {
    const registry = createScriptEngineRegistry();
    const pine = engine();
    registry.register(pine);
    expect(registry.get('pine')).toBe(pine);
    expect(registry.get('none')).toBeUndefined();
  });

  test('list 只给元数据:id 是语言,并带上 side 与 incremental', () => {
    const registry = createScriptEngineRegistry();
    registry.register(engine('pine', 'host', { props: true, streaming: true, visibleRange: true, inputs: false }));
    expect(registry.list()).toEqual([{ language: 'pine', side: 'host', incremental: true }]);
    // 执行体不该出现在清单里(它不可序列化,也不该穿过服务面)。
    expect(Object.keys(registry.list()[0] ?? {})).toEqual(['language', 'side', 'incremental']);
  });

  test('同一语言重复注册抛错(不静默覆盖)', () => {
    const registry = createScriptEngineRegistry();
    registry.register(engine('pine'));
    expect(() => registry.register(engine('pine'))).toThrow(/已经注册过/);
    // 先注册的那个仍然在,不会被顶掉。
    expect(registry.list()).toHaveLength(1);
  });

  test('disposer 幂等,注销后 list/get 都看不见', () => {
    const registry = createScriptEngineRegistry();
    const off = registry.register(engine());
    off();
    expect(registry.get('pine')).toBeUndefined();
    expect(registry.list()).toEqual([]);
    expect(() => off()).not.toThrow();
  });

  test('注销后再注册同一个语言是允许的(新实例,不是复活旧实例)', () => {
    const registry = createScriptEngineRegistry();
    const off = registry.register(engine());
    off();
    const next = engine();
    registry.register(next);
    expect(registry.get('pine')).toBe(next);
    // 旧 disposer 不能删掉新注册项。
    off();
    expect(registry.get('pine')).toBe(next);
  });

  test('subscribe 收到注册与注销,退订后不再收到', () => {
    const registry = createScriptEngineRegistry();
    let calls = 0;
    const off = registry.subscribe(() => { calls += 1; });
    const dispose = registry.register(engine());
    expect(calls).toBe(1);
    dispose();
    expect(calls).toBe(2);
    off();
    registry.register(engine('other'));
    expect(calls).toBe(2);
  });

  test('订阅者抛错被隔离,并走 warn 出口', () => {
    const seen: string[] = [];
    const registry = createScriptEngineRegistry((message) => { seen.push(message); });
    registry.subscribe(() => { throw new Error('订阅者炸了'); });
    expect(() => registry.register(engine())).not.toThrow();
    expect(seen[0]).toContain('订阅者炸了');
  });

  test('不传 warn 时订阅者抛错也不会冒出来', () => {
    const registry = createScriptEngineRegistry();
    registry.subscribe(() => { throw new Error('没人接'); });
    expect(() => registry.register(engine())).not.toThrow();
  });
});

describe('apply 提供的 investScriptEngines 服务', () => {
  /** 一个只够 apply 走完接线的替身 ctx;`deps` 里的服务一个都不在场。 */
  function makeCtx(options: { withProvide?: boolean; withInject?: boolean } = {}): {
    ctx: Parameters<typeof apply>[0];
    provided: Array<{ name: string; value: unknown }>;
  } {
    const provided: Array<{ name: string; value: unknown }> = [];
    const ctx: Parameters<typeof apply>[0] = { effect(fn) { const off = fn(); if (typeof off === 'function') disposers.push(off); } };
    if (options.withInject !== false) {
      ctx.inject = () => ({ dispose() { /* 单条撤销 */ } });
    }
    if (options.withProvide !== false) {
      ctx.provide = (name, value) => { provided.push({ name, value }); };
    }
    return { ctx, provided };
  }

  test('apply 用 ctx.provide 提供注册表', () => {
    const { ctx, provided } = makeCtx();
    apply(ctx);
    const service = provided.find((one) => one.name === 'investScriptEngines');
    expect(service).toBeDefined();
    const registry = service?.value as ReturnType<typeof createScriptEngineRegistry>;
    expect(typeof registry.register).toBe('function');
    expect(registry.list()).toEqual([]);
  });

  test('ctx.provide 不可用:不抛错,路由照常注册', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const routes: unknown[] = [];
    const ctx: Parameters<typeof apply>[0] = {
      effect(fn) { const off = fn(); if (typeof off === 'function') disposers.push(off); },
      inject(deps, fn) {
        if (deps.includes('webServer')) {
          fn({
            get: () => ({
              register(route: unknown) { routes.push(route); return () => { /* 撤销 */ }; },
            }),
          });
        }
        return { dispose() { /* 单条撤销 */ } };
      },
    };
    expect(() => apply(ctx)).not.toThrow();
    expect(routes).toHaveLength(1);
  });

  test('provide 抛错(已被别的实例提供)时不冒出去', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx } = makeCtx();
    ctx.provide = () => { throw new Error('service "investScriptEngines" has been registered'); };
    expect(() => apply(ctx)).not.toThrow();
  });

  test('宿主指标引擎真的进了 broker 的清单(工具侧看得见)', async () => {
    // 提供出去的注册表就是 broker 读的那一个:注册进它之后,list_actions 立刻报出来。
    const provided: Array<{ name: string; value: unknown }> = [];
    const tools: Array<{ name: string; execute(args: unknown): Promise<unknown> }> = [];
    const ctx: Parameters<typeof apply>[0] = {
      effect(fn) { const off = fn(); if (typeof off === 'function') disposers.push(off); },
      provide(name, value) { provided.push({ name, value }); },
      inject(deps, fn) {
        if (deps.includes('tools')) {
          fn({
            get: () => ({
              register(tool: { name: string; execute(args: unknown): Promise<unknown> }) {
                tools.push(tool);
                return () => { /* 撤销 */ };
              },
            }),
          });
        }
        return { dispose() { /* 单条撤销 */ } };
      },
    };
    apply(ctx);
    const registry = provided.find((one) => one.name === 'investScriptEngines')
      ?.value as ReturnType<typeof createScriptEngineRegistry>;
    registry.register(engine('pine', 'host', { props: true, streaming: true, visibleRange: true, inputs: true }));
    const result = await tools[0]!.execute({ name: 'list_actions' }) as {
      ok: boolean;
      result: { scriptEngines: unknown[] };
    };
    expect(result.ok).toBe(true);
    expect(result.result.scriptEngines).toEqual([{ language: 'pine', side: 'host', incremental: true }]);
  });
});
