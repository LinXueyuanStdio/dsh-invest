/**
 * 宿主入口:投资源走静态 `invest`，湖/详情仍走动态注入且各自可缺席。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatasetProvider, InvestHostCtx, VenueManifest } from 'dsh-invest';
import type { HomeCardRegistration } from 'dsh-invest-home';
import { apply, inject, name } from '../src/index.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个替身宿主：只有 `ctx.invest` 与 `ctx.effect`（注册面已收敛到 manifest）。 */
function host() {
  const manifests: VenueManifest[] = [];
  const datasets: DatasetProvider[] = [];
  const bindings: Array<{ scene: string; sceneVersion: number; source: string }> = [];
  const disposers: Array<() => void> = [];
  const ctx = {
    effect(callback: () => (() => void) | void) {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        manifests.push(...batch);
        return () => { manifests.splice(0, manifests.length); };
      },
      provideDatasets(batch: readonly DatasetProvider[]) {
        datasets.push(...batch);
        return () => { datasets.splice(0, datasets.length); };
      },
      provideSceneBinding(binding: { scene: string; sceneVersion: number; source: string }) {
        bindings.push(binding);
        return () => {};
      },
    },
  } as unknown as InvestHostCtx;
  return { ctx, manifests, datasets, bindings, disposers };
}

describe('apply', () => {
  it('名字是包名，静态注入 invest', () => {
    expect(name).toBe('dsh-invest-provider-tencent-finance');
    expect(inject).toEqual(['invest']);
  });

  it('注册 tencent 的 manifest（湖与详情都是切面）', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, manifests, datasets, disposers } = host();
    apply(ctx);

    expect(manifests).toHaveLength(8); // tencent + .sh/.sz/.bj/.hk + tencent-1d + 指数 + 全球指数
    expect(datasets.map((one) => one.id)).toEqual([
      'tencent:index-quotes', 'tencent:size-style', 'tencent:ticks', 'tencent:turnover', 'tencent:global', 'tencent:quotes',
      'tencent:hk-snapshot', 'tencent:us-snapshot',
    ]);
    expect(manifests[0]!.id).toBe('tencent');
    // 客户端的前缀解析只认 /sources 的 id/aliases；`SSE:600519` 这类导入靠这段别名。
    expect(manifests[0]!.aliases).toEqual(['SSE', 'SZSE', 'BSE']);
    expect(Object.keys(manifests[0]!.facets).sort()).toEqual(['catalog', 'execution', 'history', 'lake', 'quote', 'stream']);
    expect(manifests[0]!.facets.lake).toBeDefined();

    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
    expect(datasets).toEqual([]);
  });

  it('自荐行情页与首页指数场景绑定', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, bindings } = host();
    apply(ctx);
    expect(bindings.map((one) => one.scene)).toEqual([
      'market:a-share-indices',
      'market:a-share-size',
      'home:turnover',
      'market:turnover',
      'instrument:constituent-quotes',
      'market:global',
      'market:hk-quotes',
      'market:us-quotes',
      'home:ranking:eastmoney.index-quotes',
    ]);
    expect(bindings.find((one) => one.scene === 'home:ranking:eastmoney.index-quotes')?.source)
      .toBe('tencent:index-quotes');
  });

  it('lake 切面造出 tencent/stock 驱动，caps 带交易日历', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, manifests } = host();
    apply(ctx);
    const facet = manifests[0]!.facets.lake!;
    expect(facet.caps).toMatchObject({ markets: ['stock'], kinds: ['trade'], weightPerMinute: 60 });
    expect(facet.caps.calendars?.stock).toBeDefined();
    const created = facet.create({ fetchJson: async () => ({ status: 200, body: {} }) });
    const driver = Array.isArray(created) ? created[0]! : created;
    expect(driver.id).toBe('tencent');
    expect(driver.marketTypes).toEqual(['stock']);
    expect(driver.kinds).toEqual(['trade']);
    // `create()` 返回的对象是核心读市场元数据的那一层。
    expect((driver as { readonly timeframes?: readonly string[] }).timeframes).toEqual(['1d']);
  });

  it('最小 ctx 下 apply 不抛，盘口随 market stream 注册', () => {
    const manifests: VenueManifest[] = [];
    const ctx = {
      effect(callback: () => (() => void) | void) { callback(); },
      invest: {
        provideVenues(batch: readonly VenueManifest[]) {
          manifests.push(...batch);
          return () => {};
        },
      },
    } as unknown as InvestHostCtx;
    expect(() => apply(ctx)).not.toThrow();
    expect(manifests).toHaveLength(8); // tencent + .sh/.sz/.bj/.hk + tencent-1d + 指数 + 全球指数
    expect(manifests[0]!.facets.stream?.caps.channels).toEqual(['bars', 'ticker', 'orderbook', 'trades']);
  });
});


describe('首页卡片', () => {
  it('通过动态注入注册「成交趋势」卡的宿主元数据；撤销回滚注册', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const registered: HomeCardRegistration[] = [];
    const disposers: Array<() => void> = [];
    const depsSeen: string[][] = [];
    const ctx = {
      effect(callback: () => (() => void) | void) {
        const dispose = callback();
        if (typeof dispose === 'function') disposers.push(dispose);
      },
      invest: {
        provideVenues: () => () => {},
        provideDatasets: () => () => {},
      },
      inject(deps: readonly string[], callback: (injected: { get(name: string): unknown }) => (() => void) | void) {
        depsSeen.push([...deps]);
        callback({
          get: (service: string) => (service === 'investHomeCards'
            ? {
              register(_ctx: unknown, card: HomeCardRegistration) {
                registered.push(card);
                return () => {
                  const index = registered.indexOf(card);
                  if (index >= 0) registered.splice(index, 1);
                };
              },
            }
            : undefined),
        });
      },
    };
    apply(ctx as never);

    expect(depsSeen).toEqual([['investHomeCards']]);
    expect(registered).toEqual([
      {
        local: 'turnover',
        name: { zh: '成交趋势', en: 'Turnover trend' },
        description: { zh: '两市成交额趋势', en: 'Market turnover trend' },
        defaultSpan: 1,
        dataset: { id: 'tencent:turnover', scene: 'home:turnover', params: { limit: 30 } },
        target: { kind: 'detail' },
      },
      {
        local: 'global',
        name: { zh: '全球机会', en: 'Global opportunities' },
        description: { zh: '全球市场与跨境机会', en: 'Global markets and cross-border opportunities' },
        defaultSpan: 1,
        dataset: { id: 'sina:global', scene: 'market:global' },
        target: { kind: 'detail' },
      },
    ]);
    for (const dispose of disposers) dispose();
    expect(registered).toEqual([]);
  });

  it('卡片注册失败只记诊断，apply 不抛；出站 logger 收到 warn', () => {
    const warn = vi.fn();
    const ctx = {
      logger: { warn },
      effect(callback: () => (() => void) | void) { callback(); },
      invest: {
        provideVenues: () => () => {},
        provideDatasets: () => () => {},
      },
      inject(_deps: readonly string[], callback: (injected: { get(name: string): unknown }) => (() => void) | void) {
        callback({
          get: () => ({
            register() {
              throw new Error('duplicate card id');
            },
          }),
        });
      },
    };
    expect(() => apply(ctx as never)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tencent:cards'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('duplicate card id'));
  });

  it('没有注入面 / 卡片服务缺席时 apply 仍不抛', () => {
    const ctx = {
      effect(callback: () => (() => void) | void) { callback(); },
      invest: {
        provideVenues: () => () => {},
        provideDatasets: () => () => {},
      },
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
