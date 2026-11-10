import { describe, expect, it, vi } from 'vitest';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { InvestError } from '../../../src/shared/invest/errors.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';
import type { SourceRegistration } from '../../../src/host/sources/registry.ts';

function harness() {
  const registered: SourceRegistration[] = [];
  const targets = {
    register(source: SourceRegistration) {
      if (registered.some((one) => one.descriptor.id === source.descriptor.id)) throw new Error('duplicate');
      registered.push(source);
      return () => {
        const i = registered.findIndex((one) => one.descriptor.id === source.descriptor.id);
        if (i >= 0) registered.splice(i, 1);
      };
    },
  };
  const runtime = createInvestRuntime({ targets, warn: vi.fn() });
  return { runtime, registered };
}
const codeOf = (fn: () => unknown): string => {
  try { fn(); return '(no error)'; } catch (error) { return error instanceof InvestError ? error.code : '(wrong type)'; }
};

describe('provideVenue(s)', () => {
  it('注册后 venues() 有投影，dispose 后清空', () => {
    const { runtime, registered } = harness();
    const handle = runtime.provideVenue(sampleManifest());
    expect(registered.map((r) => r.descriptor.id)).toEqual(['sse']);
    expect(runtime.venues().map((v) => v.id)).toEqual(['sse']);
    expect(runtime.stats()).toEqual({ venues: 1, facets: { catalog: 1, history: 1 } });
    handle();
    expect(registered).toEqual([]);
    expect(runtime.venues()).toEqual([]);
  });
  it('批量中第二条非法 → 第一条也不留（事务性）', () => {
    const { runtime, registered } = harness();
    const bad = sampleManifest({ id: 'SSE' });
    expect(codeOf(() => runtime.provideVenues([sampleManifest(), bad]))).toBe('invalid-manifest');
    expect(registered).toEqual([]);
  });
  it('批量内部撞 id → duplicate-venue，且一条都不注册', () => {
    const { runtime, registered } = harness();
    expect(codeOf(() => runtime.provideVenues([sampleManifest(), sampleManifest()]))).toBe('duplicate-venue');
    expect(registered).toEqual([]);
  });
  it('replace 候选非法 → 旧注册原样', () => {
    const { runtime, registered } = harness();
    const handle = runtime.provideVenue(sampleManifest());
    expect(codeOf(() => handle.replace(sampleManifest({ id: 'SSE' })))).toBe('invalid-manifest');
    expect(registered.map((r) => r.descriptor.id)).toEqual(['sse']);
    expect(runtime.venues().map((v) => v.id)).toEqual(['sse']);
  });
  it('replace 成功 → 旧条目先撤、新条目在', () => {
    const { runtime, registered } = harness();
    const handle = runtime.provideVenue(sampleManifest());
    handle.replace(sampleManifest({ display: { zh: '新', en: 'new' } }));
    expect(registered).toHaveLength(1);
    expect(runtime.venues()[0]!.display).toEqual({ zh: '新', en: 'new' });
  });
  it('dispose 后 provide 抛 registration-disposed', () => {
    const { runtime } = harness();
    runtime.dispose();
    expect(codeOf(() => runtime.provideVenue(sampleManifest()))).toBe('registration-disposed');
  });
  it('features 是单调清单', () => {
    expect(harness().runtime.features).toEqual(['manifest', 'provideVenue', 'provideVenues', 'catalog', 'history']);
  });
});
