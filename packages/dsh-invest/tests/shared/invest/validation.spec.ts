import { describe, expect, it } from 'vitest';
import { InvestError } from '../../../src/shared/invest/errors.ts';
import { validateManifest } from '../../../src/shared/invest/validation.ts';
import type { HistoryCaps, VenueManifest } from '../../../src/shared/invest/manifest.ts';
import { sampleManifest } from './helpers.ts';

const codeOf = (fn: () => unknown): string => {
  try { fn(); return '(no error)'; } catch (error) { return error instanceof InvestError ? error.code : '(wrong type)'; }
};

describe('validateManifest', () => {
  it('合法 manifest 返回市场键', () => {
    const manifest = sampleManifest();
    expect(validateManifest(manifest)).toEqual({ manifest, marketKeys: ['etf'] });
  });
  it('id 的 trim 是规范化：返回值、查重都用 trim 后的 id', () => {
    expect(validateManifest(sampleManifest({ id: ' sse ' })).manifest.id).toBe('sse');
    expect(codeOf(() => validateManifest(sampleManifest({ id: ' sse ' }), [{ id: 'sse', markets: ['etf'] }])))
      .toBe('duplicate-venue');
  });
  it('没有切面的 manifest 拒绝（否则会投影出一行幽灵源）', () => {
    expect(codeOf(() => validateManifest(sampleManifest({ facets: {} })))).toBe('invalid-manifest');
  });
  it('id 形状：空、大写、连字符开头都拒绝', () => {
    expect(codeOf(() => validateManifest(sampleManifest({ id: ' ' })))).toBe('invalid-manifest');
    expect(codeOf(() => validateManifest(sampleManifest({ id: 'SSE' })))).toBe('invalid-manifest');
    expect(codeOf(() => validateManifest(sampleManifest({ id: '-sse' })))).toBe('invalid-manifest');
  });
  it('label 必须双语且非空', () => {
    expect(codeOf(() => validateManifest(sampleManifest({ display: { zh: 'x', en: '' } })))).toBe('invalid-manifest');
  });
  it('markets 不能为空，marketKey 不能重复', () => {
    expect(codeOf(() => validateManifest(sampleManifest({ markets: [] })))).toBe('invalid-manifest');
    const dup = sampleManifest().markets[0]!;
    expect(codeOf(() => validateManifest(sampleManifest({ markets: [dup, dup] })))).toBe('invalid-manifest');
  });
  const withHistoryCaps = (caps: Partial<HistoryCaps>): VenueManifest => {
    const base = sampleManifest();
    return sampleManifest({ facets: { ...base.facets, history: { ...base.facets.history!, caps: { ...base.facets.history!.caps, ...caps } } } });
  };
  it('caps.markets 必须是 markets 的子集', () => {
    expect(codeOf(() => validateManifest(withHistoryCaps({ markets: ['spot'] })))).toBe('capability-conflict');
  });
  it('history 周期必须非空且都能翻成 Vela', () => {
    expect(codeOf(() => validateManifest(withHistoryCaps({ timeframes: [] })))).toBe('capability-conflict');
    expect(codeOf(() => validateManifest(withHistoryCaps({ timeframes: ['1q'] as never })))).toBe('capability-conflict');
  });
  it('pageSize 必须是正整数', () => {
    expect(codeOf(() => validateManifest(withHistoryCaps({ pageSize: 0 })))).toBe('invalid-manifest');
  });
  it('detail 切面：sections 必须与实现一致；detail-only manifest 合法', () => {
    const profile = async () => ({ ok: false as const, code: 'not-covered' as const, message: 'x' });
    const detail = (sections: readonly string[], methods: Record<string, unknown>) => ({
      caps: { sections },
      accepts: () => true,
      ...methods,
    });
    const ok = sampleManifest({ facets: { detail: detail(['profile'], { profile }) as never } });
    expect(validateManifest(ok).marketKeys).toEqual(['etf']);
    // 声明了没实现
    expect(codeOf(() => validateManifest(sampleManifest({ facets: { detail: detail(['news'], { profile }) as never } }))))
      .toBe('capability-conflict');
    // 实现了没声明
    expect(codeOf(() => validateManifest(sampleManifest({ facets: { detail: detail(['profile'], { profile, news: profile }) as never } }))))
      .toBe('capability-conflict');
    // 空 sections
    expect(codeOf(() => validateManifest(sampleManifest({ facets: { detail: detail([], {}) as never } }))))
      .toBe('invalid-manifest');
  });

  it('lake 切面：caps 必须自洽；lake-only manifest 合法', () => {
    const create = () => ({ id: 'sse', marketTypes: ['etf'], kinds: ['trade'], bars: {} }) as never;
    const lake = (caps: Record<string, unknown>) => ({ caps, create });
    const ok = sampleManifest({
      facets: { lake: lake({ markets: ['etf'], kinds: ['trade'], weightPerMinute: 60 }) as never },
    });
    expect(validateManifest(ok).marketKeys).toEqual(['etf']);
    expect(codeOf(() => validateManifest(sampleManifest({
      facets: { lake: lake({ markets: ['etf'], kinds: [], weightPerMinute: 60 }) as never },
    })))).toBe('capability-conflict');
    expect(codeOf(() => validateManifest(sampleManifest({
      facets: { lake: lake({ markets: ['etf'], kinds: ['trade'], weightPerMinute: 0 }) as never },
    })))).toBe('invalid-manifest');
    expect(codeOf(() => validateManifest(sampleManifest({
      facets: { lake: lake({ markets: ['etf'], kinds: ['trade'], weightPerMinute: 60, calendars: { spot: {} } }) as never },
    })))).toBe('capability-conflict');
  });

  it('execution 切面：modes/methods 非空、markets 子集、credential 数组', () => {
    const create = () => ({ id: 'sse:live:etf', modes: ['live'] }) as never;
    const exec = (caps: Record<string, unknown>, credential: unknown = []) => ({ caps, credential, create });
    const ok = sampleManifest({
      facets: { execution: exec({ modes: ['live'], markets: ['etf'], methods: ['createOrder'] }) as never },
    });
    expect(validateManifest(ok).marketKeys).toEqual(['etf']);
    expect(codeOf(() => validateManifest(sampleManifest({
      facets: { execution: exec({ modes: [], markets: ['etf'], methods: ['createOrder'] }) as never },
    })))).toBe('capability-conflict');
    expect(codeOf(() => validateManifest(sampleManifest({
      facets: { execution: exec({ modes: ['live'], markets: ['etf'], methods: [] }) as never },
    })))).toBe('capability-conflict');
    expect(codeOf(() => validateManifest(sampleManifest({
      facets: { execution: exec({ modes: ['live'], markets: ['spot'], methods: ['createOrder'] }) as never },
    })))).toBe('capability-conflict');
    expect(codeOf(() => validateManifest(sampleManifest({
      facets: { execution: exec({ modes: ['live'], markets: ['etf'], methods: ['createOrder'] }, null) as never },
    })))).toBe('invalid-manifest');
  });

  it('stream 切面被接受；空 channels 或空 connKey → capability-conflict', () => {
    const base = sampleManifest();
    const probe = (spec: { series: { symbol: string } }) => `sse#${spec.series.symbol}`;
    const connect = async () => ({
      ready: Promise.resolve(),
      subscribe: () => {},
      frames: (async function* () {})(),
      close: async () => {},
    });
    const ok = sampleManifest({
      facets: { ...base.facets, stream: { caps: { channels: ['bars'], connKey: probe }, connect } },
    });
    expect(validateManifest(ok).manifest.facets.stream).toBeDefined();

    const empty = sampleManifest({
      facets: { ...base.facets, stream: { caps: { channels: [], connKey: probe }, connect } as never },
    });
    expect(codeOf(() => validateManifest(empty))).toBe('capability-conflict');

    const badKey = sampleManifest({
      facets: { ...base.facets, stream: { caps: { channels: ['bars'], connKey: () => '  ' }, connect } },
    });
    expect(codeOf(() => validateManifest(badKey))).toBe('capability-conflict');
  });
  it('未知切面键 → unsupported-feature（不静默忽略）', () => {
    const bad = sampleManifest({ facets: { ...sampleManifest().facets, orders: {} } as never });
    expect(codeOf(() => validateManifest(bad))).toBe('unsupported-feature');
  });
  it('与已注册的 venue 撞 id → duplicate-venue', () => {
    expect(codeOf(() => validateManifest(sampleManifest(), [{ id: 'sse', markets: ['etf'] }]))).toBe('duplicate-venue');
  });
});
