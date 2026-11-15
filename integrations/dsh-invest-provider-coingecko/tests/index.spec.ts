/**
 * 插件入口:通过 `provideVenue` 注册一份 detail-only manifest;日志不泄漏 Key、
 * 服务缺席/注册失败也不抛。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DetailFacet, VenueManifest } from 'dsh-invest';
import { apply, name } from '../src/index.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个只记录 `provideVenue` 的 ctx(连同它的撤销器)。 */
function fakeCtx(): {
  ctx: unknown;
  manifests: VenueManifest[];
  disposers: Array<() => void>;
} {
  const manifests: VenueManifest[] = [];
  const disposers: Array<() => void> = [];
  const ctx = {
    get: () => undefined,
    invest: {
      provideVenue: (manifest: VenueManifest) => {
        manifests.push(manifest);
        const dispose = () => {
          const index = manifests.indexOf(manifest);
          if (index >= 0) manifests.splice(index, 1);
        };
        return dispose;
      },
    },
    effect: (fn: () => (() => void) | void) => {
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
  };
  return { ctx, manifests, disposers };
}

/** 取出唯一那份 manifest 的详情切面。 */
function facetOf(manifests: readonly VenueManifest[]): DetailFacet {
  const facet = manifests[0]?.facets.detail;
  if (facet === undefined) throw new Error('expected a detail facet');
  return facet;
}

describe('apply', () => {
  it('插件名是包名', () => {
    expect(name).toBe('dsh-invest-provider-coingecko');
  });

  it('注册 coingecko 这份 detail-only manifest(markets 为空)', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, manifests } = fakeCtx();
    expect(() => apply(ctx as never, { apiKeyEnv: 'MY_COINGECKO_KEY' })).not.toThrow();

    expect(manifests).toHaveLength(1);
    const manifest = manifests[0]!;
    expect(manifest.id).toBe('coingecko');
    expect(manifest.id).not.toContain(':');
    expect(manifest.markets).toEqual([]);
    expect(Object.keys(manifest.facets)).toEqual(['detail']);

    const detail = facetOf(manifests);
    expect(detail.caps.sections).toEqual(['profile']);
    expect(detail.priority).toBe(40);
    expect(typeof detail.profile).toBe('function');
    expect(detail.news).toBeUndefined();
    expect(detail.depth).toBeUndefined();

    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('coingecko:detail'));
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('MY_COINGECKO_KEY'));
  });

  it('切面的 accepts 收到的是目标标的 { venue, symbol }', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx, manifests } = fakeCtx();
    apply(ctx as never);
    const detail = facetOf(manifests);
    expect(detail.accepts({ venue: 'binance', symbol: 'BTCUSDT' })).toBe(true);
    expect(detail.accepts({ venue: 'binance', symbol: 'BTC/USDT' })).toBe(true);
    expect(detail.accepts({ venue: 'fmp', symbol: 'AAPL' })).toBe(false);
    expect(detail.accepts({ venue: 'tencent', symbol: '600519' })).toBe(false);
  });

  it('配了明文 Key 时日志只说来源,不回显值', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx } = fakeCtx();
    apply(ctx as never, { apiKey: 'super-secret-value' });
    const logged = info.mock.calls.map((one) => String(one[0])).join('\n');
    expect(logged).toContain('配置明文 apiKey');
    expect(logged).not.toContain('super-secret-value');
  });

  it('注册失败只告警,不抛', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = {
      get: () => undefined,
      invest: { provideVenue: () => { throw new Error('duplicate venue'); } },
      effect: (fn: () => void) => { fn(); },
    };
    expect(() => apply(ctx as never)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('duplicate venue'));
  });

  it('卸载时撤销注册', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx, manifests, disposers } = fakeCtx();
    apply(ctx as never);
    expect(manifests).toHaveLength(1);
    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
  });
});


describe('effect 失败回滚', () => {
  it('effect 在回调之后抛错时，注册被显式撤销', () => {
    let disposed = 0;
    const dispose = (): void => { disposed += 1; };
    const ctx = {
      effect(callback: () => (() => void) | void) {
        callback();
        throw new Error('effect failed');
      },
      invest: {
        provideVenue: () => dispose,
        provideVenues: () => dispose,
      },
    };
    try {
      apply(ctx as never);
    } catch {
      // 有的包让 effect 错误冒泡，有的折成告警；两种都必须先撤销注册。
    }
    expect(disposed).toBe(1);
  });
});
