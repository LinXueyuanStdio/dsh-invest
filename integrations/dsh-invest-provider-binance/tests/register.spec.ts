import { describe, expect, it } from 'vitest';
import type { ExecutorScope, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, name } from '../src/index.ts';

type InjectedCtxLike = {
  get(name: string): unknown;
  effect?(fn: () => (() => void) | void): unknown;
};

/**
 * 一张**已退役**的注册表：只保留 `entries` 供断言，任何写操作都抛。
 * provider 若退回旧五张表，这里会立刻炸，而不是让测试继续绿。
 */
function table<T>() {
  const entries: T[] = [];
  const retired = (): never => { throw new Error('旧注册表已退役，provider 必须走 ctx.invest'); };
  return { entries, register: retired, registerFactory: retired };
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

/** 执行器工厂只用到 `now` 与按需解析的 `egress`。 */
const scope = {
  root: '/tmp/ws',
  now: () => 1_700_000_000_000,
  egress: async () => async () => ({ ok: true, status: 200, json: async () => ({}) }),
} as unknown as ExecutorScope;

describe('apply', () => {
  it('插件名与宿主 loader 的诊断名一致', () => {
    expect(name).toBe('dsh-invest-provider-binance');
  });

  it('只注册两份 manifest，七个面都随 manifest 走', () => {
    const { ctx, manifests, executors, exchanges, lake, details } = host();
    apply(ctx);

    expect(manifests.map((one) => one.id)).toEqual(['binance', 'binance-testnet']);
    const main = manifests.find((one) => one.id === 'binance')!;
    for (const facet of ['catalog', 'history', 'snapshot', 'stream', 'detail', 'lake', 'execution'] as const) {
      expect(main.facets[facet], facet).toBeDefined();
    }
    const testnet = manifests.find((one) => one.id === 'binance-testnet')!;
    expect(testnet.facets.execution).toBeUndefined();
    expect(testnet.facets.lake).toBeUndefined();

    // 执行器、adapter、湖、详情全部随 manifest；旧表不再有直注册。
    expect(executors.entries).toEqual([]);
    expect(exchanges.entries).toEqual([]);
    expect(lake.entries).toEqual([]);
    expect(details.entries).toEqual([]);
    expect(manifests.find((one) => one.id === 'binance')!.facets.detail!.caps.sections)
      .toEqual(['depth', 'news', 'profile']);
  });

  it('单份执行切面：按市场分派，adapter 声明会创建的每一条 id', () => {
    const { ctx, manifests } = host();
    apply(ctx);
    const execution = manifests.find((one) => one.id === 'binance')!.facets.execution!;

    expect(execution.perMarket).toBe(true);
    expect(execution.caps).toMatchObject({
      markets: ['spot', 'linear-usdt', 'inverse-btc'],
      modes: ['paper', 'testnet', 'live'],
      methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions'],
    });
    expect(execution.executorId!('paper', 'spot')).toBe('paper:binance:spot');
    expect(execution.executorId!('testnet', 'linear-usdt')).toBe('testnet:binance:usdm');
    expect(execution.executorId!('live', 'inverse-btc')).toBe('live:binance:coinm');
    expect(execution.modesFor!('spot')).toEqual(['paper', 'testnet', 'live']);
    expect(execution.modesFor!('linear-usdt')).toEqual(['paper', 'testnet', 'live']);
    expect(execution.modesFor!('inverse-btc')).toEqual(['testnet', 'live']);

    const adapter = execution.adapter!;
    expect(adapter.id).toBe('binance');
    expect(execution.credential).toEqual(adapter.credentialFields);
    expect(adapter.executorIds).toEqual([
      'paper:binance:spot', 'paper:binance:usdm',
      'testnet:binance:spot', 'testnet:binance:usdm', 'testnet:binance:coinm',
      'live:binance:spot', 'live:binance:usdm', 'live:binance:coinm',
    ]);
    // 投影出来的每一条（按 modesFor 收窄，不是 caps.modes × caps.markets 的笛卡尔积）
    // 都必须在 adapter 里声明。
    for (const market of execution.caps.markets) {
      for (const mode of execution.modesFor!(market)) {
        expect(adapter.executorIds).toContain(execution.executorId!(mode, market));
      }
    }
    expect(adapter.executorIds).not.toContain('paper:binance:coinm');
  });

  it('createIn 分派到现货 / USDⓈ-M / COIN-M；coinm 没有 paper', () => {
    const { ctx, manifests } = host();
    apply(ctx);
    const execution = manifests.find((one) => one.id === 'binance')!.facets.execution!;

    const paperSpot = execution.createIn!('paper', 'spot', scope);
    expect(paperSpot.id).toBe('paper:binance:spot');
    expect(paperSpot.mode).toBe('paper');
    expect(paperSpot.market).toBe('spot');
    expect(paperSpot.venue).toBe('binance');

    const paperPerp = execution.createIn!('paper', 'linear-usdt', scope);
    expect(paperPerp.id).toBe('paper:binance:usdm');
    expect(paperPerp.mode).toBe('paper');
    expect(paperPerp.market).toBe('perp');
    expect(paperPerp.snapshot).toBeTypeOf('function');

    const spot = execution.createIn!('testnet', 'spot', scope);
    expect(spot.id).toBe('testnet:binance:spot');
    expect(spot.venue).toBe('binance');
    const futures = execution.createIn!('testnet', 'linear-usdt', scope);
    expect(futures.id).toBe('testnet:binance:usdm');
    expect(futures.venue).toBe('binance');
    const coinm = execution.createIn!('testnet', 'inverse-btc', scope);
    expect(coinm.id).toBe('testnet:binance:coinm');
    expect(coinm.mode).toBe('testnet');
    expect(coinm.modes).toEqual(['testnet']);
    expect(coinm.venue).toBe('binance');
    expect(coinm.market).toBe('perp');
    const liveCoinm = execution.createIn!('live', 'inverse-btc', scope);
    expect(liveCoinm.id).toBe('live:binance:coinm');
    expect(liveCoinm.mode).toBe('live');

    expect(() => execution.createIn!('paper', 'inverse-btc', scope)).toThrow(/COIN-M/);
  });

  it('湖切面一个 create 返回 spot / usdm / coinm 三个驱动', () => {
    const { ctx, manifests } = host();
    apply(ctx);
    const lake = manifests.find((one) => one.id === 'binance')!.facets.lake!;
    expect(lake.caps).toMatchObject({
      markets: ['spot', 'linear-usdt', 'inverse-btc'],
      kinds: ['trade'],
      backfillOnlyMarkets: ['inverse-btc'],
    });
    const created = lake.create({ fetchJson: async () => ({ status: 200, body: { symbols: [] } }) });
    const drivers = Array.isArray(created) ? created : [created];
    expect(drivers.map((driver) => driver.marketTypes)).toEqual([['spot'], ['usdm'], ['coinm']]);
    expect(drivers.every((driver) => driver.id === 'binance')).toBe(true);
  });

  it('卸载时 manifest 的注册被撤销', () => {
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
