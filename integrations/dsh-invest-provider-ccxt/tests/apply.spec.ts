import { describe, expect, it } from 'vitest';
import { applyWith, name } from '../src/index.ts';
import type { DetailProvider, ExchangeAdapter, ExecutorFactory, LakeDriverFactory } from 'dsh-invest';
import { CURATED_IDS } from '../src/shared/catalog.ts';
import type { CtxLike, InjectedCtxLike } from '../src/shared/register.ts';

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
  const sources = sourceTable();
  const lakes: LakeDriverFactory[] = [];
  const lake = {
    entries: lakes,
    register(factory: LakeDriverFactory) {
      lakes.push(factory);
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
      if (details.some((one) => one.id === provider.id)) throw new Error(`duplicate detail ${provider.id}`);
      details.push(provider);
      return () => {
        const index = details.indexOf(provider);
        if (index >= 0) details.splice(index, 1);
      };
    },
  };
  const ctx: CtxLike = {
    inject(_deps, fn: (injected: InjectedCtxLike) => void) {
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
    effect: (callback) => {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
  };
  return { ctx, sources, lakes, exchanges, executors, details, disposers };
}

/** 等到发现链的微任务/下一拍结束。 */
async function flush(): Promise<void> {
  await new Promise((resolve) => { setTimeout(resolve, 0); });
}

describe('applyWith', () => {
  it('插件名与包名一致', () => {
    expect(name).toBe('dsh-invest-provider-ccxt');
  });

  it('curated 五个同步注册,长尾在发现完成后补注册', async () => {
    const { ctx, sources } = host();
    applyWith(ctx, { loadExchanges: async () => ({ exchanges: ['gate', 'mexc', 'binance', ...CURATED_IDS] }) });
    // 同步阶段只有 curated:发现还没回来。
    expect(sources.entries.map((entry) => entry.descriptor.id)).toEqual([...CURATED_IDS]);
    await flush();
    expect(sources.entries.map((entry) => entry.descriptor.id)).toEqual([
      ...CURATED_IDS, 'gate', 'mexc', 'binance',
    ]);
    const gate = sources.entries.find((entry) => entry.descriptor.id === 'gate')!;
    expect(gate.descriptor.order).toBe(100);
    expect(gate.descriptor.dynamicScreen).toBeUndefined();
  });

  it('详情 provider 同步注册;长尾交易所要等发现完成才 accepts', async () => {
    const { ctx, details } = host();
    applyWith(ctx, { loadExchanges: async () => ({ exchanges: ['gate', 'mexc', ...CURATED_IDS] }) });
    expect(details.map((one) => one.id)).toEqual(['ccxt:depth']);
    const provider = details[0]!;
    // curated 的 venue 同步注册,所以详情立即可用。
    expect(provider.accepts({ venue: 'coinbase', ticker: 'BTC-USD' })).toBe(true);
    // 长尾在发现回来之前必须保持 not-covered,不能拿交易所 id 去猜。
    expect(provider.accepts({ venue: 'gate', ticker: 'BTC/USDT' })).toBe(false);
    await flush();
    expect(provider.accepts({ venue: 'gate', ticker: 'BTC/USDT' })).toBe(true);
    expect(provider.accepts({ venue: 'mexc', ticker: 'ETH/USDT' })).toBe(true);
    // 非 ccxt venue 永远不认。
    expect(provider.accepts({ venue: 'tencent', ticker: '600519' })).toBe(false);
  });

  it('长尾源带上 ccxt 的能力周期;不支持的交易所周期表为空', async () => {
    const { ctx, sources } = host();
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
    expect(sources.entries.find((entry) => entry.descriptor.id === 'gate')?.venue?.timeframes)
      .toEqual(['1', '60', 'D']);
    expect(sources.entries.find((entry) => entry.descriptor.id === 'no-ohlcv')?.venue?.timeframes)
      .toEqual([]);
  });

  it('发现失败时只告警,curated 仍然可用', async () => {
    const { ctx, sources } = host();
    const warnings: string[] = [];
    applyWith(ctx, {
      loadExchanges: async () => { throw new Error('ccxt 未安装'); },
      warn: (message) => warnings.push(message),
    });
    await flush();
    expect(sources.entries.map((entry) => entry.descriptor.id)).toEqual([...CURATED_IDS]);
    expect(warnings.join('\n')).toContain('ccxt 未安装');
  });

  it('卸载后到达的发现结果不再注册', async () => {
    const { ctx, sources, lakes, exchanges, executors, details, disposers } = host();
    let release: (value: unknown) => void = () => {};
    const pending = new Promise<unknown>((resolve) => { release = resolve; });
    applyWith(ctx, { loadExchanges: () => pending });
    expect(sources.entries.map((entry) => entry.descriptor.id)).toEqual([...CURATED_IDS]);
    expect(details.map((one) => one.id)).toEqual(['ccxt:depth']);

    for (const dispose of disposers) dispose();
    release({ exchanges: ['gate'] });
    await flush();
    expect(sources.entries).toEqual([]);
    expect(lakes).toEqual([]);
    expect(exchanges).toEqual([]);
    expect(executors).toEqual([]);
    expect(details).toEqual([]);
  });

  it('发现后每个交易所注册一条湖驱动(服务 spot/perp);无 OHLCV 的跳过', async () => {
    const { ctx, lakes } = host();
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['gate', 'no-ohlcv'],
        gate: class {
          readonly has = { fetchOHLCV: true };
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
    expect(lakes).toHaveLength(1);
    const drivers = lakes.map((factory) => factory(async () => ({ status: 200, body: {} })));
    expect(drivers.map((driver) => [driver.id, driver.marketTypes]))
      .toEqual([['gate', ['spot', 'perp']]]);
    expect(drivers[0]?.kinds).toEqual(['trade']);
    expect(drivers[0]?.limits.weightPerMinute).toBe(300);
  });

  it('发现后为每个交易所注册适配器(含不支持的行情能力者)', async () => {
    const { ctx, exchanges } = host();
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['gate', 'no-ohlcv'],
        gate: class {
          readonly has = { fetchOHLCV: true, sandbox: true };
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
    expect(exchanges.map((adapter) => adapter.id)).toEqual(['gate', 'no-ohlcv']);
    expect(exchanges[0]?.modes).toEqual(['live', 'testnet']);
    expect(exchanges[0]?.executorIds).toEqual(['ccxt:gate:spot', 'ccxt:gate:perp']);
    expect(exchanges[0]?.credentialFields.map((field) => field.key)).toEqual(['apiKey', 'secret']);
  });

  it('执行器工厂只按 ccxt 真实市场能力注册', async () => {
    const { ctx, executors } = host();
    /** 只改 ccxt 的静态能力旗标;其余字段足够走完发现。 */
    const exchange = (has: Record<string, boolean>) => class {
      readonly has = has;
      readonly timeframes = { '1h': 1 };
      readonly requiredCredentials = {};
    };
    applyWith(ctx, {
      loadExchanges: async () => ({
        exchanges: ['both', 'spot-only', 'perp-only', 'unknown'],
        both: exchange({ fetchOHLCV: true, spot: true, swap: true }),
        'spot-only': exchange({ fetchOHLCV: true, spot: true }),
        'perp-only': exchange({ fetchOHLCV: true, swap: true }),
        // 没有 spot/swap/future 旗标:能力未知,不能猜成「两个都支持」。
        unknown: exchange({ fetchOHLCV: true }),
      }),
    });
    await flush();
    expect(executors.map((factory) => [factory.id, factory.venue])).toEqual([
      ['ccxt:both:spot', 'both'],
      ['ccxt:both:perp', 'both'],
      ['ccxt:spot-only:spot', 'spot-only'],
      ['ccxt:perp-only:perp', 'perp-only'],
    ]);
  });

  it('重复 apply 不会把 curated 注册两遍', async () => {
    const { ctx, sources } = host();
    applyWith(ctx, { loadExchanges: async () => ({ exchanges: ['gate'] }) });
    applyWith(ctx, { loadExchanges: async () => ({ exchanges: ['gate'] }) });
    await flush();
    // 第二次的每一条都会被注册表按 id 拒绝,但不会影响已有条目;
    // 第一次发现到的 gate 仍然在表里。
    expect(sources.entries.map((entry) => entry.descriptor.id)).toEqual([...CURATED_IDS, 'gate']);
  });
});
