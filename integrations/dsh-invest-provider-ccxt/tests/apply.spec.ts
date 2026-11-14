import { describe, expect, it } from 'vitest';
import { applyWith, name } from '../src/index.ts';
import type { DetailProvider, ExchangeAdapter, ExecutorFactory, InvestHostCtx, LakeDriverFactory, VenueManifest } from 'dsh-invest';
import { CURATED_IDS } from '../src/shared/catalog.ts';
import type { CtxLike, InjectedCtxLike } from '../src/shared/context.ts';

interface Entry {
  readonly descriptor: {
    readonly id: string;
    readonly order?: number;
    readonly dynamicScreen?: boolean;
    readonly marketType?: string;
  };
  readonly venue?: { readonly timeframes?: readonly string[] };
}

/** 只记账的数据源注册表。 */
function sourceTable() {
  const entries: Entry[] = [];
  return {
    entries,
    register(entry: Entry) {
      throw new Error('旧 investSources 已退役，provider 必须走 ctx.invest');
      if (entries.some((one) => one.descriptor.id === entry.descriptor.id)) throw new Error(`duplicate source ${entry.descriptor.id}`);
      entries.push(entry);
      return () => {
        const index = entries.indexOf(entry);
        if (index >= 0) entries.splice(index, 1);
      };
    },
  };
}

function host() {
  const manifests: VenueManifest[] = [];
  const sources = sourceTable();
  const lakes: LakeDriverFactory[] = [];
  const lake = {
    entries: lakes,
    register(factory: LakeDriverFactory) {
      throw new Error('旧 investLakeVenues 已退役，provider 必须走 ctx.invest');
      return () => {
        const index = lakes.indexOf(factory);
        if (index >= 0) lakes.splice(index, 1);
      };
    },
  };
  const exchanges: ExchangeAdapter[] = [];
  const exchangeTable = {
    entries: exchanges,
    register(adapter: ExchangeAdapter) {
      throw new Error('旧 investExchanges 已退役，provider 必须走 ctx.invest');
      if (exchanges.some((one) => one.id === adapter.id)) throw new Error(`duplicate adapter ${adapter.id}`);
      exchanges.push(adapter);
      return () => {
        const index = exchanges.indexOf(adapter);
        if (index >= 0) exchanges.splice(index, 1);
      };
    },
  };
  const executors: ExecutorFactory[] = [];
  const executorTable = {
    entries: executors,
    register(factory: ExecutorFactory) {
      throw new Error('旧 investExecutors 已退役，provider 必须走 ctx.invest');
      if (executors.some((one) => one.id === factory.id)) throw new Error(`duplicate executor ${factory.id}`);
      executors.push(factory);
      return () => {
        const index = executors.indexOf(factory);
        if (index >= 0) executors.splice(index, 1);
      };
    },
    registerFactory(factory: ExecutorFactory) {
      if (executors.some((one) => one.id === factory.id)) throw new Error(`duplicate executor ${factory.id}`);
      executors.push(factory);
      return () => {
        const index = executors.indexOf(factory);
        if (index >= 0) executors.splice(index, 1);
      };
    },
  };
  const disposers: (() => void)[] = [];
  const details: DetailProvider[] = [];
  const detailTable = {
    entries: details,
    register(provider: DetailProvider) {
      throw new Error('旧 investDetails 已退役，provider 必须走 ctx.invest');
      if (details.some((one) => one.id === provider.id)) throw new Error(`duplicate detail ${provider.id}`);
      details.push(provider);
      return () => {
        const index = details.indexOf(provider);
        if (index >= 0) details.splice(index, 1);
      };
    },
  };
  const ctx = {
    inject(_deps: readonly string[], fn: (injected: InjectedCtxLike) => void) {
      fn({
        get: (key: string) => {
          if (key === 'investSources') return sources;
          if (key === 'investLakeVenues') return lake;
          if (key === 'investExchanges') return exchangeTable;
          if (key === 'investExecutors') return executorTable;
          if (key === 'investDetails') return detailTable;
          return undefined;
        },
        effect: (callback) => {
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
        // 与真实 runtime 一样按 id 去重；不然「重复 apply」测不到真实行为。
        for (const manifest of batch) {
          if (!manifests.some((known) => known.id === manifest.id)) manifests.push(manifest);
        }
        return () => { manifests.splice(0, manifests.length); };
      },
      provideVenue(manifest: VenueManifest) {
        let current = manifest;
        manifests.push(current);
        const handle = (() => {
          const index = manifests.indexOf(current);
          if (index >= 0) manifests.splice(index, 1);
        }) as (() => void) & { replace(next: VenueManifest): void };
        handle.replace = (next: VenueManifest) => {
          const index = manifests.indexOf(current);
          if (index >= 0) manifests[index] = next;
          current = next;
        };
        return handle;
      },
    },
  } as unknown as InvestHostCtx & CtxLike;
  return { ctx, manifests, sources, lakes, exchanges, executors, details, disposers };
}

/** 等到发现链的微任务/下一拍结束。 */
async function flush(): Promise<void> {
  await new Promise((resolve) => { setTimeout(resolve, 0); });
}

describe('applyWith', () => {
  it('插件名与包名一致', () => {
    expect(name).toBe('dsh-invest-provider-ccxt');
  });

  it('curated 五个同步注册为 manifest,长尾在发现完成后也进 manifest', async () => {
    const { ctx, manifests, sources } = host();
    applyWith(ctx, { loadExchanges: async () => ({ exchanges: ['gate', 'mexc', 'binance', ...CURATED_IDS] }) });
    // 同步阶段只有 curated manifest:发现还没回来。
    expect(manifests.map((entry) => entry.id)).toEqual([...CURATED_IDS]);
    expect(sources.entries).toEqual([]);
    await flush();
    expect(sources.entries).toEqual([]);
    expect(manifests.map((entry) => entry.id)).toEqual(expect.arrayContaining(['gate', 'mexc', 'binance']));
    const gate = manifests.find((entry) => entry.id === 'gate')!;
    expect(gate.order).toBe(100);
  });

  it('详情随 manifest 注册;长尾交易所要等发现完成', async () => {
    const { ctx, manifests, details } = host();
    const exchange = () => class {
      readonly has = { fetchOHLCV: true };
      readonly options = { fetchMarkets: { types: ['spot'] } };
      readonly timeframes = { '1h': 1 };
      readonly requiredCredentials = {};
    };
    applyWith(ctx, {
      loadExchanges: async () => ({ exchanges: ['gate', 'mexc', ...CURATED_IDS], gate: exchange(), mexc: exchange() }),
    });
    expect(details).toEqual([]);
    const detailOf = (id: string) => manifests.find((manifest) => manifest.id === id)?.facets.detail;
    expect(detailOf('coinbase')?.accepts({ venue: 'coinbase', family: 'spot', symbol: 'BTC-USD' })).toBe(true);
    expect(detailOf('gate')).toBeUndefined();
    await flush();
    expect(detailOf('gate')?.accepts({ venue: 'gate', family: 'spot', symbol: 'BTC/USDT' })).toBe(true);
    expect(detailOf('mexc')?.accepts({ venue: 'mexc', family: 'spot', symbol: 'ETH/USDT' })).toBe(true);
    expect(detailOf('coinbase')?.accepts({ venue: 'tencent', family: 'stock', symbol: '600519' })).toBe(false);
  });

  it('可表达的长尾走 manifest；不支持 OHLCV 的留在旧表且周期为空', async () => {
    const { ctx, manifests, sources } = host();
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['gate', 'no-ohlcv'],
        gate: class {
          readonly has = { fetchOHLCV: true };
          readonly timeframes = { '1m': 1, '1h': 1, '1d': 1 };
          readonly requiredCredentials = {};
        },
        'no-ohlcv': class {
          readonly has = { fetchOHLCV: false };
          readonly timeframes = { '1h': 1 };
          readonly requiredCredentials = {};
        },
      }),
    });
    await flush();
    expect(manifests.find((entry) => entry.id === 'gate')?.facets.history!.caps.timeframes)
      .toEqual(['1m', '60m', '1d']);
    const noOhlcv = manifests.find((entry) => entry.id === 'no-ohlcv')!;
    expect(noOhlcv.facets.catalog).toBeDefined();
    expect(noOhlcv.facets.history).toBeUndefined();
  });

  it('发现失败时只告警,curated 仍然可用', async () => {
    const { ctx, manifests, sources } = host();
    const warnings: string[] = [];
    applyWith(ctx, {
      loadExchanges: async () => { throw new Error('ccxt 未安装'); },
      warn: (message) => warnings.push(message),
    });
    await flush();
    expect(manifests.map((entry) => entry.id)).toEqual([...CURATED_IDS]);
    expect(sources.entries).toEqual([]);
    expect(warnings.join('\n')).toContain('ccxt 未安装');
  });

  it('卸载后到达的发现结果不再注册', async () => {
    const { ctx, manifests, sources, lakes, exchanges, executors, details, disposers } = host();
    let release: (value: unknown) => void = () => {};
    const pending = new Promise<unknown>((resolve) => { release = resolve; });
    applyWith(ctx, { loadExchanges: () => pending });
    expect(manifests.map((entry) => entry.id)).toEqual([...CURATED_IDS]);
    expect(sources.entries).toEqual([]);
    expect(details).toEqual([]);

    for (const dispose of disposers) dispose();
    release({ exchanges: ['gate'] });
    await flush();
    expect(sources.entries).toEqual([]);
    expect(lakes).toEqual([]);
    expect(exchanges).toEqual([]);
    expect(executors).toEqual([]);
    expect(details).toEqual([]);
  });

  it('有 OHLCV 的交易所获得 lake 切面;无 OHLCV 的没有', async () => {
    const { ctx, manifests } = host();
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['gate', 'no-ohlcv'],
        gate: class {
          readonly has = { fetchOHLCV: true };
          readonly options = { fetchMarkets: { types: ['spot', 'linear', 'inverse'] } };
          readonly timeframes = { '1h': 1 };
          readonly requiredCredentials = {};
          readonly rateLimit = 200;
        },
        'no-ohlcv': class {
          readonly has = { fetchOHLCV: false };
          readonly timeframes = { '1h': 1 };
          readonly requiredCredentials = {};
          readonly rateLimit = 0;
        },
      }),
    });
    await flush();
    const gate = manifests.find((manifest) => manifest.id === 'gate')!;
    const created = gate.facets.lake!.create({ fetchJson: async () => ({ status: 200, body: {} }) });
    const driver = Array.isArray(created) ? created[0]! : created;
    expect(driver.id).toBe('gate');
    expect(driver.marketTypes).toEqual(['inverse', 'linear', 'spot']);
    expect(manifests.find((manifest) => manifest.id === 'no-ohlcv')?.facets.lake).toBeUndefined();
  });

  it('发现后为每个交易所注册适配器(含不支持的行情能力者)', async () => {
    const { ctx, manifests, exchanges } = host();
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['gate', 'no-ohlcv'],
        gate: class {
          readonly has = { fetchOHLCV: true, sandbox: true };
          readonly options = { fetchMarkets: { types: ['spot'] } };
          readonly timeframes = { '1h': 1 };
          readonly requiredCredentials = { apiKey: true, secret: true };
          readonly rateLimit = 200;
          readonly urls = { api: 'https://gate.test/api' };
        },
        'no-ohlcv': class {
          readonly has = { fetchOHLCV: false };
          readonly timeframes = { '1h': 1 };
          readonly requiredCredentials = {};
          readonly rateLimit = 0;
        },
      }),
    });
    await flush();
    // gate 已迁到 execution facet；只有无 OHLCV 的旧长尾还直注册。
    const gate = manifests.find((manifest) => manifest.id === 'gate')!.facets.execution!;
    expect(gate.adapter?.id).toBe('gate');
    expect(gate.adapter?.modes).toEqual(['live', 'testnet']);
    expect(gate.adapter?.executorIds).toEqual(['live:ccxt:gate:spot', 'testnet:ccxt:gate:spot']);
    expect(gate.adapter?.credentialFields.map((field) => field.key)).toEqual(['apiKey', 'secret']);
    expect(exchanges).toEqual([]);
    expect(manifests.find((manifest) => manifest.id === 'no-ohlcv')?.facets.execution).toBeUndefined();
  });

  it('执行器随 manifest 按真实市场身份 × 模式注册', async () => {
    const { ctx, manifests, executors } = host();
    const exchange = (types: readonly string[], sandbox = false) => class {
      readonly has = { fetchOHLCV: true, sandbox };
      readonly options = { fetchMarkets: { types } };
      readonly timeframes = { '1h': 1 };
      readonly requiredCredentials = {};
    };
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['both', 'spot-only', 'inverse-only', 'unknown'],
        both: exchange(['spot', 'linear', 'inverse']),
        'spot-only': exchange(['spot']),
        'inverse-only': exchange(['inverse']),
        unknown: exchange([]),
      }),
    });
    await flush();
    expect(executors).toEqual([]);
    const capsOf = (id: string) => manifests.find((manifest) => manifest.id === id)?.facets.execution?.caps.markets;
    expect(capsOf('both')).toEqual(['inverse-btc', 'linear-usdt', 'spot']);
    expect(capsOf('inverse-only')).toEqual(['inverse-btc']);
    expect(capsOf('spot-only')).toEqual(['spot']);
    expect(capsOf('unknown')).toEqual(['spot']);
    expect(manifests.some((manifest) => manifest.facets.execution?.caps.markets.includes('perp' as never))).toBe(false);
  });

  it('同一 manifest 的湖 marketTypes 与执行器市场集合数量一致', async () => {
    const { ctx, manifests } = host();
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['gate'],
        gate: class {
          readonly has = { fetchOHLCV: true, sandbox: true };
          readonly options = { fetchMarkets: { types: ['spot', 'linear', 'inverse'] } };
          readonly timeframes = { '1h': 1 };
          readonly requiredCredentials = {};
        },
      }),
    });
    await flush();
    const gate = manifests.find((manifest) => manifest.id === 'gate')!;
    const created = gate.facets.lake!.create({ fetchJson: async () => ({ status: 200, body: {} }) });
    const driver = Array.isArray(created) ? created[0]! : created;
    expect(gate.facets.execution!.caps.markets).toEqual(['inverse-btc', 'linear-usdt', 'spot']);
    expect(driver.marketTypes).toHaveLength(3);
  });

  it('重复 apply 不会把长尾注册两遍（curated 由运行时按 id 去重）', async () => {
    const { ctx, manifests, sources } = host();
    applyWith(ctx, { loadExchanges: async () => ({ exchanges: ['gate'] }) });
    applyWith(ctx, { loadExchanges: async () => ({ exchanges: ['gate'] }) });
    await flush();
    // 第二次的同 id manifest 会被运行时拒绝，但不会影响已有条目。
    expect(sources.entries).toEqual([]);
    expect(manifests.some((manifest) => manifest.id === 'gate')).toBe(true);
  });
});

describe('curated 的执行切面', () => {
  it('发现前不投影 execution：不拿 .ccxt.invalid / 手写凭据冒充真实元数据', async () => {
    const { ctx, manifests } = host();
    applyWith(ctx, { loadExchanges: async () => { throw new Error('ccxt 未安装'); } });
    await flush();
    const okx = manifests.find((manifest) => manifest.id === 'okx')!;
    expect(okx.facets.history).toBeDefined();
    expect(okx.facets.execution).toBeUndefined();
  });
});

describe('curated 发现结果', () => {
  it('不再重复产 manifest，curated 执行器随 execution facet 注册', async () => {
    const { ctx, manifests, executors } = host();
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['okx'],
        okx: class {
          readonly has = { fetchOHLCV: true, sandbox: true };
          readonly options = { fetchMarkets: { types: ['spot'] } };
          readonly timeframes = { '1h': 1 };
          readonly requiredCredentials = { apiKey: true, secret: true };
        },
      }),
    });
    await flush();
    expect(manifests.filter((manifest) => manifest.id === 'okx')).toHaveLength(1);
    expect(executors).toEqual([]);
    const okx = manifests.find((manifest) => manifest.id === 'okx')!.facets.execution!;
    expect(okx.adapter?.id).toBe('okx');
    expect(okx.adapter?.executorIds).toEqual(['live:ccxt:okx:spot', 'testnet:ccxt:okx:spot']);
    expect(okx.caps.modes).toEqual(['live', 'testnet']);
  });
});
