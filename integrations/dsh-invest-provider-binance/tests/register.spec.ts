import { describe, expect, it } from 'vitest';
import type { InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, name } from '../src/index.ts';

type InjectedCtxLike = {
  get(name: string): unknown;
  effect?(fn: () => (() => void) | void): unknown;
};

/** 一张只记账的注册表。 */
function table<T>() {
  const entries: T[] = [];
  return {
    entries,
    register(entry: T) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
    registerFactory(entry: T) {
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

/** 造一个替身宿主:五个服务都在,effect 立即执行并记住 disposer。 */
function host() {
  const manifests: VenueManifest[] = [];
  const sources = table<Record<string, unknown>>();
  const executors = table<Record<string, unknown>>();
  const exchanges = table<Record<string, unknown>>();
  const lake = table<Record<string, unknown>>();
  const details = table<Record<string, unknown>>();
  const registries = new Map<string, unknown>([
    ['investSources', sources],
    ['investExecutors', executors],
    ['investExchanges', exchanges],
    ['investLakeVenues', lake],
    ['investDetails', details],
  ]);
  const disposers: (() => void)[] = [];
  const deps: string[][] = [];
  const ctx = {
    inject(_deps: readonly string[], fn: (injected: InjectedCtxLike) => void) {
      deps.push([..._deps]);
      fn({
        get: (key: string) => registries.get(key),
        effect: (callback: () => (() => void) | void) => {
          const dispose = callback();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      });
    },
    effect: (callback: () => (() => void) | void) => {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        manifests.push(...batch);
        return () => { manifests.splice(0, manifests.length); };
      },
    },
  } as unknown as InvestHostCtx;
  return { ctx, manifests, sources, executors, exchanges, lake, details, deps, disposers };
}

describe('apply', () => {
  it('插件名与宿主 loader 的诊断名一致', () => {
    expect(name).toBe('dsh-invest-provider-binance');
  });

  it('三条行情源以 manifest 注册，其余四个面仍注册', () => {
    const { ctx, manifests, executors, exchanges, lake, details, deps } = host();
    apply(ctx);

    expect(manifests.map((one) => one.id)).toEqual(['binance', 'binancefutures', 'binancecoinm', 'binance-testnet']);
    for (const manifest of manifests.filter((one) => one.id !== 'binancecoinm')) {
      expect(manifest.facets.catalog).toBeDefined();
      expect(manifest.facets.history).toBeDefined();
      expect(manifest.facets.stream).toBeDefined();
    }

    // 执行器、adapter、湖、详情全部随 manifest；旧表不再有直注册。
    expect(executors.entries).toEqual([]);
    expect(exchanges.entries).toEqual([]);
    expect(lake.entries).toEqual([]);
    const spotManifest = manifests.find((one) => one.id === 'binance')!;
    expect(spotManifest.facets.execution!.caps.modes).toEqual(['paper', 'testnet', 'live']);
    expect(spotManifest.facets.execution!.credential).toEqual(spotManifest.facets.execution!.adapter!.credentialFields);
    expect(spotManifest.facets.execution!.adapter?.id).toBe('binance');
    expect(spotManifest.facets.execution!.adapter?.executorIds).toEqual([
      'paper:binance:spot', 'paper:binance:usdm',
      'testnet:binance:spot', 'testnet:binance:usdm', 'testnet:binance:coinm',
      'live:binance:spot', 'live:binance:usdm', 'live:binance:coinm',
    ]);
    // adapter 与 manifest 不能再漂移：每个切面声明的 mode 都必须有一条 executorId。
    for (const manifest of manifests) {
      const execution = manifest.facets.execution;
      if (execution === undefined || execution.adapter === undefined) continue;
      for (const mode of execution.caps.modes) {
        const expected = execution.executorId?.(mode, execution.caps.markets[0]!) ?? `${mode}:${manifest.id}:${execution.caps.markets[0]}`;
        expect(execution.adapter.executorIds).toContain(expected);
      }
    }

    expect(spotManifest.facets.lake!.caps).toMatchObject({ markets: ['spot'], kinds: ['trade'] });
    const futuresManifest = manifests.find((one) => one.id === 'binancefutures')!;
    expect(futuresManifest.facets.lake!.caps).toMatchObject({ markets: ['linear-usdt'], kinds: ['trade'] });
    const coinmManifest = manifests.find((one) => one.id === 'binancecoinm')!;
    expect(coinmManifest.facets.lake!.caps).toMatchObject({ markets: ['inverse-btc'], kinds: ['trade'] });
    expect(coinmManifest.facets.execution!.caps.markets).toEqual(['inverse-btc']);

    // 详情随 manifest 注册；旧 details 表不再有直注册。
    expect(deps).not.toContainEqual(['investDetails']);
    expect(details.entries).toEqual([]);
    const spotFacet = manifests.find((one) => one.id === 'binance')!.facets.detail!;
    expect(spotFacet.caps.sections).toEqual(['depth', 'news', 'profile']);
    expect(spotFacet.depth).toBeTypeOf('function');
    expect(spotFacet.live).toBeTypeOf('function');
  });

  it('工厂真的能造出执行器与湖驱动(出站面按调用点解析)', async () => {
    const { ctx, manifests, executors, lake } = host();
    apply(ctx);

    const scope = {
      root: '/tmp/ws',
      now: () => 1_700_000_000_000,
      egress: async () => async () => ({ ok: true, status: 200, json: async () => ({}) }),
    };
    const spotFacet = manifests.find((one) => one.id === 'binance')!.facets.execution!;
    const futuresFacet = manifests.find((one) => one.id === 'binancefutures')!.facets.execution!;
    const paperSpot = spotFacet.create!('paper', scope as never);
    expect(paperSpot.id).toBe('paper:binance:spot');
    expect(paperSpot.mode).toBe('paper');
    expect(paperSpot.market).toBe('spot');
    const paperPerp = futuresFacet.create!('paper', scope as never);
    expect(paperPerp.id).toBe('paper:binance:usdm');
    expect(paperPerp.mode).toBe('paper');
    expect(paperPerp.market).toBe('perp');
    expect(paperPerp.snapshot).toBeTypeOf('function');

    const spot = spotFacet.create!('testnet', scope as never);
    expect(spot.id).toBe('testnet:binance:spot');
    const futures = futuresFacet.create!('testnet', scope as never);
    expect(futures.id).toBe('testnet:binance:usdm');
    const coinmFacet = manifests.find((one) => one.id === 'binancecoinm')!.facets.execution!;
    const coinm = coinmFacet.create!('testnet', scope as never);
    expect(coinm.id).toBe('testnet:binance:coinm');
    expect(coinm.mode).toBe('testnet');
    expect(coinm.modes).toEqual(['testnet']);
    expect(coinm.venue).toBe('binancecoinm');
    expect(coinm.market).toBe('perp');
    const liveCoinm = coinmFacet.create!('live', scope as never);
    expect(liveCoinm.id).toBe('live:binance:coinm');
    expect(liveCoinm.mode).toBe('live');
    expect(liveCoinm.modes).toEqual(['live']);

    const coinmCreated = coinmFacet.caps.markets.length > 0
      ? manifests.find((one) => one.id === 'binancecoinm')!.facets.lake!.create({ fetchJson: async () => ({ status: 200, body: { symbols: [] } }) })
      : undefined;
    const coinmDriver = Array.isArray(coinmCreated) ? coinmCreated[0]! : coinmCreated!;
    expect(coinmDriver.id).toBe('binance');
    expect(coinmDriver.marketTypes).toEqual(['coinm']);
    const futuresManifest = manifests.find((one) => one.id === 'binancefutures')!;
    const created = futuresManifest.facets.lake!.create({ fetchJson: async () => ({ status: 200, body: { symbols: [] } }) });
    const usdm = Array.isArray(created) ? created[0]! : created;
    expect(usdm.marketTypes).toEqual(['usdm']);
  });

  it('卸载时 manifest 与其余四个面的注册都被撤销', () => {
    const { ctx, manifests, sources, executors, exchanges, lake, details, disposers } = host();
    apply(ctx);
    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
    expect(sources.entries).toEqual([]);
    expect(executors.entries).toEqual([]);
    expect(exchanges.entries).toEqual([]);
    expect(lake.entries).toEqual([]);
    expect(details.entries).toEqual([]);
  });

  it('其余服务缺席时只告警,不抛', () => {
    const ctx = {
      inject: (_deps: readonly string[], fn: (injected: InjectedCtxLike) => void) => fn({ get: () => undefined }),
      effect: () => {},
      invest: { provideVenues: () => () => {} },
    } as unknown as InvestHostCtx;
    expect(() => apply(ctx)).not.toThrow();
  });
});
