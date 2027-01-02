/**
 * 宿主入口:名字、注入的服务名、注册的 detail-only manifest。
 *
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatasetProvider, DetailFacet, SceneBinding, VenueManifest } from 'dsh-invest';
import { apply, name } from '../src/index.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个只记录 `provideVenue` 的 ctx(连同它的撤销器)。 */
function fakeCtx(): {
  ctx: unknown;
  manifests: VenueManifest[];
  datasets: DatasetProvider[];
  bindings: SceneBinding[];
  disposers: Array<() => void>;
} {
  const manifests: VenueManifest[] = [];
  const disposers: Array<() => void> = [];
  const datasets: DatasetProvider[] = [];
  const bindings: SceneBinding[] = [];
  const ctx = {
    invest: {
      provideDataset(dataset: DatasetProvider) {
        datasets.push(dataset);
        return () => { datasets.pop(); };
      },
      provideSceneBinding(binding: SceneBinding) {
        bindings.push(binding);
        return () => { bindings.pop(); };
      },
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
  return { ctx, manifests, disposers, datasets, bindings };
}

/** 取出唯一那份 manifest 的详情切面。 */
function facetOf(manifests: readonly VenueManifest[]): DetailFacet {
  const facet = manifests[0]?.facets.detail;
  if (facet === undefined) throw new Error('expected a detail facet');
  return facet;
}

describe('apply', () => {
  it('名字是包名', () => {
    expect(name).toBe('dsh-invest-provider-coindesk');
  });

  it('把 coindesk 这份 detail-only manifest 注册进 invest.provideVenue', () => {
    const { ctx, manifests, disposers } = fakeCtx();

    apply(ctx as never);

    expect(manifests).toHaveLength(1);
    const manifest = manifests[0]!;
    expect(manifest.id).toBe('coindesk');
    expect(manifest.id).not.toContain(':');
    expect(manifest.display).toEqual({ zh: 'CoinDesk', en: 'CoinDesk' });
    expect(manifest.markets).toEqual([]);
    expect(Object.keys(manifest.facets)).toEqual(['detail']);

    const detail = facetOf(manifests);
    expect(detail.caps.sections).toEqual(['news']);
    expect(detail.priority).toBe(40);
    expect(typeof detail.news).toBe('function');
    expect(detail.profile).toBeUndefined();

    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
  });

  it('切面的 accepts 收到的是目标标的 { venue, symbol }', () => {
    const { ctx, manifests } = fakeCtx();
    apply(ctx as never);
    const detail = facetOf(manifests);
    expect(detail.accepts({ venue: 'binance', symbol: 'BTCUSDT' })).toBe(true);
    expect(detail.accepts({ venue: 'gate', symbol: 'BTC/USDT' })).toBe(true);
    expect(detail.accepts({ venue: 'tencent', symbol: '600519' })).toBe(false);
    expect(detail.accepts({ venue: 'fmp', symbol: 'AAPL' })).toBe(false);
  });

  it('核心给了 assetClass 时不再看 venue 白名单', () => {
    const { ctx, manifests } = fakeCtx();
    apply(ctx as never);
    const detail = facetOf(manifests);
    // longbridge 在 NON_CRYPTO 名单里；结构说它是加密，就以结构为准。
    expect(detail.accepts({ venue: 'longbridge', symbol: 'BTCUSDT', assetClass: 'crypto' })).toBe(true);
    expect(detail.accepts({ venue: 'longbridge', symbol: 'BTCUSDT' })).toBe(false);
    expect(detail.accepts({ venue: 'binance', symbol: 'BTCUSDT', assetClass: 'equity' })).toBe(false);
  });

  it('首页绑定全站 RSS，保留不含币种的标题并拒绝无效响应', async () => {
    const { ctx, datasets, bindings, disposers } = fakeCtx();
    apply(ctx as never);
    const dataset = datasets[0]!;
    expect(bindings).toMatchObject([{ scene: 'home:crypto-news:coindesk', sceneVersion: 1, source: dataset.id }]);
    const read = (body: string, status = 200) => dataset.read({
      port: { fetchJson: async () => ({ status, body }) }, signal: new AbortController().signal, params: {},
    });
    const xml = '<rss><channel><item><title>Policy update</title><description>Summary</description>'
      + '<pubDate>2026-12-01T00:00:00Z</pubDate><link>https://example.org/story</link></item></channel></rss>';
    expect(await read(xml)).toEqual({ rows: [{
      name: 'Policy update', code: 'CoinDesk', note: 'Summary',
      published: Date.UTC(2026, 11, 1), url: 'https://example.org/story',
    }] });
    await expect(read('<html/>')).rejects.toThrow();
    await expect(read('<rss><channel/></rss>')).resolves.toEqual({ rows: [] });
    await expect(read('<rss><channel><item>')).rejects.toThrow();
    await expect(read('<rss><channel><item><guid>1</guid></item></channel></rss>')).rejects.toThrow();
    const minimal = await read('<rss><channel><item><title>Headline</title></item></channel></rss>');
    expect(minimal).toStrictEqual(JSON.parse(JSON.stringify(minimal)));
    expect(minimal).toMatchObject({ rows: [{ name: 'Headline' }] });
    await expect(read(xml, 429)).rejects.toMatchObject({ code: 'rate-limited' });
    for (const dispose of disposers.reverse()) dispose();
    expect([datasets, bindings]).toEqual([[], []]);
  });

  it('注册失败时不抛', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = {
      invest: { provideVenue: () => { throw new Error('duplicate venue'); } },
      effect: (fn: () => void) => { fn(); },
    };
    expect(() => apply(ctx as never)).not.toThrow();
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
