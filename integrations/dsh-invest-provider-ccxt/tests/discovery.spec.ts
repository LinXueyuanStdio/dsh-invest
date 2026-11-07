import { describe, expect, it } from 'vitest';
import { discoverExchangeIds, discoverExchanges, type ExchangeListLoader } from '../src/host/discovery.ts';

/** 用一个固定返回值冒充 ccxt 模块;注入 loader 让测试不依赖真的 ccxt。 */
function loaderOf(module: unknown): ExchangeListLoader {
  return async () => module;
}

describe('discoverExchangeIds', () => {
  it('CJS 互操作形状 { default: { exchanges } }:归一化并去重', async () => {
    const load = loaderOf({ default: { exchanges: ['Gate', ' gate ', 'MEXC'] } });
    await expect(discoverExchangeIds(load)).resolves.toEqual(['gate', 'mexc']);
  });

  it('命名空间形状 { exchanges }:原样读出', async () => {
    const load = loaderOf({ exchanges: ['kraken'] });
    await expect(discoverExchangeIds(load)).resolves.toEqual(['kraken']);
  });

  it('元素里的 null / 42 / 空串被忽略,不影响其余 id', async () => {
    const load = loaderOf({ exchanges: [null, 42, '', ' bybit '] });
    await expect(discoverExchangeIds(load)).resolves.toEqual(['bybit']);
  });

  it('形状不认时抛可读错误', async () => {
    await expect(discoverExchangeIds(loaderOf({}))).rejects.toThrow(/exchanges/);
    await expect(discoverExchangeIds(loaderOf({ exchanges: 'nope' }))).rejects.toThrow(/exchanges/);
  });

  it('清单为空时抛错,而不是静默注册零个交易所', async () => {
    await expect(discoverExchangeIds(loaderOf({ exchanges: [] }))).rejects.toThrow(/exchanges/);
  });

  it('注入的加载器抛错时原样冒泡', async () => {
    const boom = new Error('没装 ccxt');
    const load: ExchangeListLoader = async () => { throw boom; };
    await expect(discoverExchangeIds(load)).rejects.toBe(boom);
  });
});

describe('discoverExchanges', () => {
  /** 一个够用的假交易所类:构造函数只填静态元数据,不联网。 */
  function fakeExchange(config: {
    fetchOHLCV?: boolean | 'emulated';
    sandbox?: boolean;
    spot?: boolean;
    swap?: boolean;
    future?: boolean;
    timeframes?: Record<string, number>;
    requiredCredentials?: Record<string, boolean>;
    rateLimit?: number;
    urls?: unknown;
  }) {
    return class Fake {
      readonly has = {
        fetchOHLCV: config.fetchOHLCV ?? true,
        sandbox: config.sandbox ?? false,
        spot: config.spot,
        swap: config.swap,
        future: config.future,
      };
      readonly timeframes = config.timeframes ?? {};
      readonly requiredCredentials = config.requiredCredentials ?? {};
      readonly rateLimit = config.rateLimit ?? 0;
      readonly urls = config.urls;
    };
  }

  it('读出每个交易所的静态能力;构造失败也不丢 id', async () => {
    const load = loaderOf({
      exchanges: ['alpha', 'beta', 'gamma'],
      alpha: fakeExchange({
        timeframes: { '1m': 1, '1h': 1, '1d': 1 },
        sandbox: true,
        spot: true,
        requiredCredentials: { apiKey: true, secret: true, password: false },
        rateLimit: 200,
        urls: { api: { public: 'https://alpha.test/api' } },
      }),
      beta: fakeExchange({ fetchOHLCV: false, spot: false, swap: true }),
      gamma: class { constructor() { throw new Error('boom'); } },
    });
    await expect(discoverExchanges(load)).resolves.toEqual([
      {
        id: 'alpha',
        timeframes: ['1m', '1h', '1d'],
        hasFetchOHLCV: true,
        sandbox: true,
        spot: true,
        perp: false,
        requiredCredentials: ['apiKey', 'secret'],
        rateLimitMs: 200,
        apiUrl: 'https://alpha.test/api',
      },
      {
        id: 'beta',
        timeframes: [],
        hasFetchOHLCV: false,
        sandbox: false,
        spot: false,
        perp: true,
        requiredCredentials: [],
        rateLimitMs: 0,
        apiUrl: 'https://beta.ccxt.invalid',
      },
      {
        id: 'gamma',
        timeframes: [],
        hasFetchOHLCV: true,
        sandbox: false,
        spot: false,
        perp: false,
        requiredCredentials: [],
        rateLimitMs: 0,
        apiUrl: 'https://gamma.ccxt.invalid',
      },
    ]);
  });

  it('has 旗标缺失时交易能力保守为 false', async () => {
    const load = loaderOf({
      exchanges: ['no-capability'],
      'no-capability': class {
        readonly has = { fetchOHLCV: true };
        readonly timeframes = { '1h': 1 };
        readonly requiredCredentials = {};
      },
    });
    await expect(discoverExchanges(load)).resolves.toMatchObject([
      { id: 'no-capability', spot: false, perp: false },
    ]);
  });

  it("'emulated' 也算支持 fetchOHLCV;缺构造函数的 id 用保守默认", async () => {
    const load = loaderOf({
      default: {
        exchanges: ['alpha', 'missing'],
        alpha: fakeExchange({ fetchOHLCV: 'emulated' }),
      },
    });
    const infos = await discoverExchanges(load);
    expect(infos[0]?.hasFetchOHLCV).toBe(true);
    expect(infos[1]).toEqual({
      id: 'missing',
      timeframes: [],
      hasFetchOHLCV: true,
      sandbox: false,
      spot: false,
      perp: false,
      requiredCredentials: [],
      rateLimitMs: 0,
      apiUrl: 'https://missing.ccxt.invalid',
    });
  });

  it('形状不认 / 空清单时抛与 id 版相同的错误', async () => {
    await expect(discoverExchanges(loaderOf({}))).rejects.toThrow(/exchanges/);
    await expect(discoverExchanges(loaderOf({ exchanges: [] }))).rejects.toThrow(/exchanges/);
  });
});
