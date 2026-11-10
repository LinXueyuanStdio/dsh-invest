/**
 * 数据链的接缝：ctx.invest 是权威，investSources 读穿它的投影。
 *
 * 这里不经过 provider，也不经过 apply —— 只钉住「一次 provideVenue 之后，
 * 老的 /data/* 与设置页到底看不看得到」这条链路。
 * @module tests/host/invest/adapter
 */
import { describe, expect, it } from 'vitest';
import { createSourceRegistry } from '../../../src/host/sources/registry.ts';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';

/** 按 core 的接线顺序装配一遍。 */
function wire() {
  const registry = createSourceRegistry();
  const runtime = createInvestRuntime({ taken: () => registry.directEntries() });
  registry.attach({
    sources: () => runtime.legacySources(),
    ids: () => runtime.ids(),
    revision: () => runtime.revision(),
  });
  return { registry, runtime };
}

describe('investSources ← ctx.invest', () => {
  it('manifest 注册后旧表立刻可见；撤销后消失，签名跟着变', () => {
    const { registry, runtime } = wire();
    const before = registry.signature();
    const handle = runtime.provideVenue(sampleManifest());

    expect(registry.list().map((one) => one.id)).toEqual(['sse']);
    expect(registry.venues().map((one) => one.id)).toEqual(['sse']);
    expect(registry.venues()[0]!.timeframes).toEqual(['D', 'W', 'M']);
    expect(registry.venues()[0]!.accepts!('510050')).toBe(true);
    // 投影源没有 stream 切面，元数据不能声称能推。
    expect(registry.list()[0]!.venue?.capabilities?.stream).toBe(false);
    expect(registry.signature()).not.toBe(before);

    const afterProvide = registry.signature();
    handle();
    expect(registry.list()).toEqual([]);
    expect(registry.venues()).toEqual([]);
    expect(registry.signature()).not.toBe(afterProvide);
  });

  it('manifest 的 stream 切面让旧元数据报 capabilities.stream=true', () => {
    const { registry, runtime } = wire();
    const base = sampleManifest();
    runtime.provideVenue(sampleManifest({
      facets: {
        ...base.facets,
        stream: {
          caps: { channels: ['bars'], connKey: () => 'sse#public' },
          connect: async () => ({
            ready: Promise.resolve(),
            subscribe: () => {},
            frames: (async function* () {})(),
            close: async () => {},
          }),
        },
      },
    }));
    expect(registry.list()[0]!.venue?.capabilities?.stream).toBe(true);
  });

  it('replace 与 dispose 都推进签名，dispose 后旧表清空', () => {
    const { registry, runtime } = wire();
    const handle = runtime.provideVenue(sampleManifest());
    const afterProvide = registry.signature();
    handle.replace(sampleManifest({ display: { zh: '新', en: 'new' } }));
    const afterReplace = registry.signature();
    expect(afterReplace).not.toBe(afterProvide);
    runtime.dispose();
    expect(registry.signature()).not.toBe(afterReplace);
    expect(registry.list()).toEqual([]);
  });

  it('带空格的 id 与直接注册的 sse 互相撞车（trim 后是同一个 id）', () => {
    const { registry, runtime } = wire();
    runtime.provideVenue(sampleManifest({ id: ' sse ' }));
    expect(() => registry.register({
      descriptor: { id: 'sse', label: { zh: 'x', en: 'x' } },
    })).toThrow(/已经注册/);

    const other = wire();
    other.registry.register({ descriptor: { id: 'sse', label: { zh: 'x', en: 'x' } } });
    expect(() => other.runtime.provideVenue(sampleManifest({ id: ' sse ' }))).toThrow(/已经注册/);
  });

  it('replace 只换一条投影：旧表看到新 label，不出现第二行', () => {
    const { registry, runtime } = wire();
    const handle = runtime.provideVenue(sampleManifest());
    handle.replace(sampleManifest({ display: { zh: '新', en: 'new' } }));
    expect(registry.list()).toHaveLength(1);
    expect(registry.list()[0]!.label).toEqual({ zh: '新', en: 'new' });
  });

  it('两条路同时占用一个 id → 后来者被拒（不静默去重）', () => {
    const { registry, runtime } = wire();
    runtime.provideVenue(sampleManifest());
    expect(() => registry.register({
      descriptor: { id: 'sse', label: { zh: '旧', en: 'old' } },
    })).toThrow(/已经注册/);

    const other = wire();
    other.registry.register({
      descriptor: { id: 'tencent', label: { zh: '腾讯', en: 'Tencent' } },
    });
    expect(() => other.runtime.provideVenue(sampleManifest({ id: 'tencent' }))).toThrow(/已经注册/);
  });
});
