import { describe, expect, it } from 'vitest';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { InvestError } from '../../../src/shared/invest/errors.ts';

import { sampleManifest } from '../../shared/invest/helpers.ts';

/** 一条最小运行时；`taken` 模拟旧注册表里已经直接注册的源。 */
function harness(taken: string[] = []) {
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
  it('批量中第二条投影失败 → 一条不留、revision 不变（事务性）', () => {
    const runtime = harness();
    const before = runtime.revision();
    const base = sampleManifest();
    // 两市场能过 validateManifest，只在 projectSource 里被拒 —— 真正走投影阶段。
    const bad = sampleManifest({
      id: 'x',
      markets: [base.markets[0]!, { ...base.markets[0]!, family: 'stock' }],
    });
    expect(codeOf(() => runtime.provideVenues([sampleManifest(), bad]))).toBe('unsupported-feature');
    expect(runtime.legacySources()).toEqual([]);
    expect(runtime.revision()).toBe(before);
  });
  it('批量 disposer 只撤自己那批，不碰先前的单条注册', () => {
    const runtime = harness();
    const single = runtime.provideVenue(sampleManifest());
    const disposeBatch = runtime.provideVenues([sampleManifest({ id: 'b', display: { zh: 'B', en: 'B' } })]);
    disposeBatch();
    expect(runtime.ids()).toEqual(['sse']);
    single();
    expect(runtime.ids()).toEqual([]);
  });
  it('批量内部撞 id → duplicate-venue，且一条都不注册', () => {
    const runtime = harness();
    expect(codeOf(() => runtime.provideVenues([sampleManifest(), sampleManifest()]))).toBe('duplicate-venue');
    expect(runtime.legacySources()).toEqual([]);
  });
  it('旧注册表已直接注册同 id → duplicate-venue', () => {
    const runtime = harness(['sse']);
    expect(codeOf(() => runtime.provideVenue(sampleManifest()))).toBe('duplicate-venue');
    expect(runtime.legacySources()).toEqual([]);
  });
  it('replace 候选投影失败 → 旧投影原样，revision 不变', () => {
    const runtime = harness();
    const handle = runtime.provideVenue(sampleManifest());
    const after = runtime.revision();
    const base = sampleManifest();
    const bad = sampleManifest({
      markets: [base.markets[0]!, { ...base.markets[0]!, family: 'stock' }],
    });
    expect(codeOf(() => handle.replace(bad))).toBe('unsupported-feature');
    expect(runtime.legacySources()[0]!.descriptor.label).toEqual({ zh: '上交所 ETF', en: 'SSE ETFs' });
    expect(runtime.revision()).toBe(after);
  });
  it('用带空格 id 注册后，replace 同一个带空格 id 不被误判为改 id', () => {
    const runtime = harness();
    const handle = runtime.provideVenue(sampleManifest({ id: ' sse ' }));
    handle.replace(sampleManifest({ id: ' sse ', display: { zh: '新', en: 'new' } }));
    expect(runtime.venues()[0]!.display).toEqual({ zh: '新', en: 'new' });
  });
  it('注册后改原 manifest 不影响 venues/legacySources（注册时快照）', () => {
    const runtime = harness();
    const m = sampleManifest();
    const handle = runtime.provideVenue(m);
    (m.display as { zh: string }).zh = '被改';
    (m.markets[0]!.display as { zh: string }).zh = '市场被改';
    (m.facets.history!.caps.timeframes as unknown as string[]).push('1h');
    expect(runtime.venues()[0]!.display.zh).toBe('上交所 ETF');
    expect(runtime.venues()[0]!.markets[0]!.display.zh).toBe('沪市 ETF');
    expect(runtime.legacySources()[0]!.venue!.timeframes).toEqual(['D', 'W', 'M']);
    handle();
  });
  it('replace 成功推进 revision', () => {
    const runtime = harness();
    const handle = runtime.provideVenue(sampleManifest());
    const after = runtime.revision();
    handle.replace(sampleManifest({ display: { zh: '新', en: 'new' } }));
    expect(runtime.revision()).toBeGreaterThan(after);
  });
  it('replace 成功 → 同一 id 的新投影替换旧投影', () => {
    const runtime = harness();
    const handle = runtime.provideVenue(sampleManifest());
    handle.replace(sampleManifest({ display: { zh: '新', en: 'new' } }));
    expect(runtime.legacySources()).toHaveLength(1);
    expect(runtime.legacySources()[0]!.descriptor.label).toEqual({ zh: '新', en: 'new' });
    expect(runtime.venues()[0]!.display).toEqual({ zh: '新', en: 'new' });
  });
  it('dispose 后 provide/provideVenues 抛 registration-disposed，legacySources 清空，重复 dispose 幂等', () => {
    const runtime = harness();
    runtime.provideVenue(sampleManifest());
    runtime.dispose();
    const after = runtime.revision();
    runtime.dispose();
    expect(runtime.revision()).toBe(after);
    expect(runtime.legacySources()).toEqual([]);
    expect(codeOf(() => runtime.provideVenue(sampleManifest()))).toBe('registration-disposed');
    expect(codeOf(() => runtime.provideVenues([sampleManifest()]))).toBe('registration-disposed');
  });
  it('stream 切面：可查询、计入 streamIds，旧投影带 streamCapable', () => {
    const runtime = harness();
    const base = sampleManifest();
    const withStream = sampleManifest({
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
    });
    const handle = runtime.provideVenue(withStream);
    expect(runtime.streamIds()).toEqual(['sse']);
    expect(runtime.streamOf('sse')?.caps.channels).toEqual(['bars']);
    expect(runtime.streamOf('nope')).toBeUndefined();
    expect(runtime.legacySources()[0]!.streamCapable).toBe(true);
    handle();
    expect(runtime.streamIds()).toEqual([]);
  });

  it('带空格的 id 落库时已经是 trim 后的值', () => {
    const runtime = harness(['sse']);
    expect(codeOf(() => runtime.provideVenue(sampleManifest({ id: ' sse ' })))).toBe('duplicate-venue');
    const other = harness();
    const handle = other.provideVenue(sampleManifest({ id: ' sse ' }));
    expect(other.ids()).toEqual(['sse']);
    expect(other.legacySources()[0]!.descriptor.id).toBe('sse');
    handle();
  });
  it('features 是单调清单', () => {
    expect(harness().features).toEqual(['manifest', 'provideVenue', 'provideVenues', 'catalog', 'history']);
  });
});
