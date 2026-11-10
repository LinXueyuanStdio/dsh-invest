import { describe, expect, it } from 'vitest';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { InvestError } from '../../../src/shared/invest/errors.ts';
import type { ExistingVenue } from '../../../src/shared/invest/validation.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';

/** 一条最小运行时；`taken` 模拟旧注册表里已经直接注册的源。 */
function harness(taken: ExistingVenue[] = []) {
  return createInvestRuntime({ taken: () => taken });
}

const codeOf = (fn: () => unknown): string => {
  try { fn(); return '(no error)'; } catch (error) { return error instanceof InvestError ? error.code : '(wrong type)'; }
};

describe('provideVenue(s)', () => {
  it('注册后 venues/legacySources/ids 都有投影，撤销后清空并推进 revision', () => {
    const runtime = harness();
    const before = runtime.revision();
    const handle = runtime.provideVenue(sampleManifest());

    expect(runtime.venues().map((v) => v.id)).toEqual(['sse']);
    expect(runtime.ids()).toEqual(['sse']);
    expect(runtime.legacySources()).toHaveLength(1);
    expect(runtime.legacySources()[0]!.descriptor.id).toBe('sse');
    expect(runtime.legacySources()[0]!.venue?.timeframes).toEqual(['D', 'W', 'M']);
    expect(runtime.legacySources()[0]!.venue?.accepts?.('510050')).toBe(true);
    expect(runtime.stats()).toEqual({ venues: 1, facets: { catalog: 1, history: 1 } });
    expect(runtime.revision()).toBeGreaterThan(before);

    handle();
    expect(runtime.legacySources()).toEqual([]);
    expect(runtime.venues()).toEqual([]);
    expect(runtime.ids()).toEqual([]);
    expect(runtime.revision()).toBeGreaterThan(before + 1);
  });
  it('批量中第二条非法 → 一条不留、revision 不变（事务性）', () => {
    const runtime = harness();
    const before = runtime.revision();
    expect(codeOf(() => runtime.provideVenues([sampleManifest(), sampleManifest({ id: 'SSE' })]))).toBe('invalid-manifest');
    expect(runtime.legacySources()).toEqual([]);
    expect(runtime.revision()).toBe(before);
  });
  it('批量内部撞 id → duplicate-venue，且一条都不注册', () => {
    const runtime = harness();
    expect(codeOf(() => runtime.provideVenues([sampleManifest(), sampleManifest()]))).toBe('duplicate-venue');
    expect(runtime.legacySources()).toEqual([]);
  });
  it('旧注册表已直接注册同 id → duplicate-venue', () => {
    const runtime = harness([{ id: 'sse', markets: ['etf'] }]);
    expect(codeOf(() => runtime.provideVenue(sampleManifest()))).toBe('duplicate-venue');
    expect(runtime.legacySources()).toEqual([]);
  });
  it('replace 候选非法 → 旧投影原样，revision 不变', () => {
    const runtime = harness();
    const handle = runtime.provideVenue(sampleManifest());
    const after = runtime.revision();
    expect(codeOf(() => handle.replace(sampleManifest({ id: 'SSE' })))).toBe('invalid-manifest');
    expect(runtime.legacySources()[0]!.descriptor.label).toEqual({ zh: '上交所 ETF', en: 'SSE ETFs' });
    expect(runtime.revision()).toBe(after);
  });
  it('replace 成功 → 同一 id 的新投影替换旧投影', () => {
    const runtime = harness();
    const handle = runtime.provideVenue(sampleManifest());
    handle.replace(sampleManifest({ display: { zh: '新', en: 'new' } }));
    expect(runtime.legacySources()).toHaveLength(1);
    expect(runtime.legacySources()[0]!.descriptor.label).toEqual({ zh: '新', en: 'new' });
    expect(runtime.venues()[0]!.display).toEqual({ zh: '新', en: 'new' });
  });
  it('dispose 后 provide 抛 registration-disposed，legacySources 清空', () => {
    const runtime = harness();
    runtime.provideVenue(sampleManifest());
    runtime.dispose();
    expect(runtime.legacySources()).toEqual([]);
    expect(codeOf(() => runtime.provideVenue(sampleManifest()))).toBe('registration-disposed');
  });
  it('features 是单调清单', () => {
    expect(harness().features).toEqual(['manifest', 'provideVenue', 'provideVenues', 'catalog', 'history']);
  });
});
