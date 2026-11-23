/**
 * CCXT 盘口 provider 的字段映射与失败分类。
 *
 * 全部用注入的假 ccxt 客户端(`load`)与固定对象:不 import 真 ccxt,不碰网络。
 * 端点形状是 ccxt unified `fetchOrderBook` 的 `{ bids, asks, timestamp }`。
 *
 * @module tests/detail
 */

import { describe, expect, it, vi } from 'vitest';
import type { DepthSnapshot, DetailLivePorts, DetailPorts, DetailQuery, DetailResult } from 'dsh-invest';
import { ccxtDetailProvider, parseCcxtOrderBook } from '../src/host/detail.ts';
import type { CcxtExchangeLike } from '../src/host/venue.ts';

/** 一个固定的成功盘口。 */
const BOOK = {
  symbol: 'BTC/USDT',
  timestamp: 1_700_000_000_000,
  datetime: '2023-11-14T22:13:20.000Z',
  nonce: 7,
  bids: [['59900', '1.5'], [59800, 2], [0, 1], ['bad', 3], [59700, 0]],
  asks: [['60100', '0.5'], [60200, 1]],
};

/** 只做出站面记录。 */
function ports(now = 1_700_000_123_456): DetailPorts {
  return {
    fetchJson: async () => ({ status: 200, body: {} }),
    now: () => now,
    warn: () => { /* 测试里不需要诊断出口 */ },
  };
}

/** 一次查询。 */
function query(venue = 'gate', ticker = 'BTC/USDT'): DetailQuery {
  return { venue, ticker, locale: 'zh' };
}

/** 一个最小 ccxt 客户端,只实现 fetchOrderBook(fetchOHLCV 是契约里的必需项)。 */
function exchangeOf(
  fetchOrderBook: CcxtExchangeLike['fetchOrderBook'],
  overrides: Partial<CcxtExchangeLike> = {},
): CcxtExchangeLike {
  return {
    async fetchOHLCV() { return []; },
    ...(fetchOrderBook === undefined ? {} : { fetchOrderBook }),
    ...overrides,
  };
}

/** 抛一个带类名的 ccxt 风格异常。 */
function ccxtError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/** 一个认 gate 的 provider；REST 与 Pro 用同一个假客户端。 */
function providerOf(exchange: CcxtExchangeLike, loadCalls?: { count: number }) {
  const load = async () => {
    if (loadCalls !== undefined) loadCalls.count += 1;
    return exchange;
  };
  return ccxtDetailProvider({
    exchanges: () => ['gate'],
    load,
    loadPro: load,
  });
}

describe('ccxtDetailProvider / accepts', () => {
  it('只认已发现交易所的 ccxt unified symbol', () => {
    const provider = ccxtDetailProvider({ exchanges: () => ['gate', 'coinbase', 'hyperliquid'] });
    expect(provider.id).toBe('ccxt:depth');
    expect(provider.accepts({ venue: 'gate', ticker: 'BTC/USDT' })).toBe(true);
    expect(provider.accepts({ venue: 'GATE', ticker: 'ETH/USDT:USDT' })).toBe(true);
    // 非 ccxt venue:A 股不能落到这里,否则会拿交易所接口去查 600519。
    expect(provider.accepts({ venue: 'tencent', ticker: '600519' })).toBe(false);
    // venue 是 ccxt 交易所,但 ticker 不是 unified symbol(没有 /)。
    expect(provider.accepts({ venue: 'gate', ticker: 'BTCUSDT' })).toBe(false);
    expect(provider.accepts({ venue: 'gate', ticker: '   ' })).toBe(false);
    // 未发现的交易所:发现完成前长尾必须保持 not-covered。
    expect(provider.accepts({ venue: 'mexc', ticker: 'BTC/USDT' })).toBe(false);
  });

  it('缺省只认 curated 源(命名空间里的 venue id)', () => {
    const provider = ccxtDetailProvider();
    expect(provider.accepts({ venue: 'ccxt.coinbase', ticker: 'BTC-USD' })).toBe(true);
    expect(provider.accepts({ venue: 'ccxt.hyperliquid', ticker: 'BTC' })).toBe(true);
    expect(provider.accepts({ venue: 'ccxt.okx', ticker: 'BTC/USDT' })).toBe(true);
    expect(provider.accepts({ venue: 'ccxt.gate', ticker: 'BTC/USDT' })).toBe(false);
    // 裸交易所 id 不是公共身份:预测市场的 venue `polymarket` 也不能落到 ccxt 上。
    expect(provider.accepts({ venue: 'coinbase', ticker: 'BTC-USD' })).toBe(false);
    expect(provider.accepts({ venue: 'polymarket', ticker: 'BTC/USD:PUSD' })).toBe(false);
  });

  it('venue 命名空间反解析成交易所 id 取数', async () => {
    const seen: string[] = [];
    const provider = ccxtDetailProvider({
      exchanges: () => ['ccxt.polymarket'],
      load: async (exchange) => {
        seen.push(exchange);
        return exchangeOf(async () => ({ ...BOOK, symbol: 'SP500/USD:PUSD' }));
      },
    });
    expect(provider.accepts({ venue: 'ccxt.polymarket', ticker: 'SP500/USD:PUSD' })).toBe(true);
    expect(provider.accepts({ venue: 'polymarket', ticker: 'BTC/USDT' })).toBe(false);
    const result = await provider.depth!({ venue: 'ccxt.polymarket', ticker: 'SP500/USD:PUSD', locale: 'zh' }, ports());
    expect(result.ok).toBe(true);
    expect(seen).toEqual(['polymarket']);
  });

  it('只实现 depth,不伪造 news / profile', () => {
    const provider = ccxtDetailProvider();
    expect(provider.depth).toBeTypeOf('function');
    expect(provider.news).toBeUndefined();
    expect(provider.profile).toBeUndefined();
  });
});

describe('parseCcxtOrderBook', () => {
  it('映射档位、时间与计价货币;坏档/零档不补', () => {
    const parsed = parseCcxtOrderBook(BOOK, 999, 'BTC/USDT');
    expect(parsed?.asOf).toBe(1_700_000_000_000);
    expect(parsed?.snapshot.bids).toEqual([
      { price: 59_900, volume: 1.5 },
      { price: 59_800, volume: 2 },
    ]);
    expect(parsed?.snapshot.asks).toEqual([
      { price: 60_100, volume: 0.5 },
      { price: 60_200, volume: 1 },
    ]);
    expect(parsed?.snapshot.timezone).toBe('UTC');
    expect(parsed?.snapshot.currency).toBe('USDT');
  });

  it('timestamp 缺失时 asOf 退回 now,不编一个时间', () => {
    const parsed = parseCcxtOrderBook({ bids: [], asks: [] }, 1_700_000_555_000, 'ETH/USD');
    expect(parsed?.asOf).toBe(1_700_000_555_000);
    expect(parsed?.snapshot.currency).toBe('USD');
  });

  it('形状不认识返回 undefined(调用方折成 upstream-error)', () => {
    expect(parseCcxtOrderBook(undefined, 1)).toBeUndefined();
    expect(parseCcxtOrderBook({ bids: 'nope', asks: [] }, 1)).toBeUndefined();
    expect(parseCcxtOrderBook({ bids: [], asks: {} }, 1)).toBeUndefined();
  });
});

describe('ccxtDetailProvider / depth', () => {
  it('五档、UTC、asOf 用交易所时间', async () => {
    const calls: unknown[][] = [];
    const provider = providerOf(exchangeOf(async (...args) => {
      calls.push(args);
      return BOOK;
    }));
    const result = await provider.depth!(query(), ports());
    expect(result).toMatchObject({
      ok: true,
      asOf: 1_700_000_000_000,
      data: {
        timezone: 'UTC',
        currency: 'USDT',
        bids: [{ price: 59_900, volume: 1.5 }, { price: 59_800, volume: 2 }],
        asks: [{ price: 60_100, volume: 0.5 }, { price: 60_200, volume: 1 }],
      },
    });
    // 只取五档:交易所给更多也不画。
    expect(calls).toEqual([['BTC/USDT', 5]]);
  });

  it('curated 的旧 ticker 写法先映射成 ccxt symbol', async () => {
    const seen: string[] = [];
    const make = (id: string) => {
      const provider = ccxtDetailProvider({
        exchanges: () => [id],
        load: async () => exchangeOf(async (symbol) => {
          seen.push(String(symbol));
          return BOOK;
        }),
      });
      return provider;
    };
    await make('coinbase').depth!(query('coinbase', 'BTC-USD'), ports());
    await make('hyperliquid').depth!(query('hyperliquid', 'BTC'), ports());
    expect(seen).toEqual(['BTC/USD', 'BTC/USDC:USDC']);
  });

  it('空盘口是成功结果 + note,不是错误、不编档位', async () => {
    const provider = providerOf(exchangeOf(async () => ({ bids: [], asks: [] })));
    const result = await provider.depth!(query(), ports());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.bids).toEqual([]);
    expect(result.data.asks).toEqual([]);
    expect(result.data.timezone).toBe('UTC');
    expect(result.data.note).toBeTruthy();
  });

  it('上游 429 → rate-limited,可重试', async () => {
    const provider = providerOf(exchangeOf(async () => {
      throw ccxtError('RateLimitExceeded', 'gate 429 Too Many Requests');
    }));
    const result = await provider.depth!(query(), ports());
    expect(result).toMatchObject({ ok: false, code: 'rate-limited', retryable: true });
  });

  it('上游 5xx → upstream-error,可重试', async () => {
    const provider = providerOf(exchangeOf(async () => {
      throw ccxtError('ExchangeNotAvailable', 'gate 503 Service Unavailable');
    }));
    const result = await provider.depth!(query(), ports());
    expect(result).toMatchObject({ ok: false, code: 'upstream-error', retryable: true });
  });

  it('交易所没有这个 symbol → not-covered,不重试', async () => {
    const provider = providerOf(exchangeOf(async () => {
      throw ccxtError('BadSymbol', 'gate does not have market symbol BTC/XXX');
    }));
    const result = await provider.depth!(query(), ports());
    expect(result).toMatchObject({ ok: false, code: 'not-covered' });
    expect(result.ok === false && result.retryable).not.toBe(true);
  });

  it('交易所根本不提供 fetchOrderBook → not-covered', async () => {
    const provider = providerOf(exchangeOf(undefined, { has: { fetchOrderBook: false } }));
    const result = await provider.depth!(query(), ports());
    expect(result).toMatchObject({ ok: false, code: 'not-covered' });
  });

  it('live 用 watchOrderBook 原生推送，close 退订', async () => {
    let resolveBook: ((value: unknown) => void) | undefined;
    let rejectBook: ((error: unknown) => void) | undefined;
    const unwatch = vi.fn(async () => { rejectBook?.(new Error('unwatched')); });
    const exchange = exchangeOf(async () => BOOK, {
      has: { watchOrderBook: true },
      watchOrderBook: vi.fn(() => new Promise<unknown>((resolve, reject) => {
        resolveBook = resolve;
        rejectBook = reject;
      })),
      unwatchOrderBook: unwatch,
    });
    const provider = providerOf(exchange);
    const seen: DetailResult<unknown>[] = [];
    const livePorts = { ...ports(), connect: async () => { throw new Error('unused'); } } as unknown as DetailLivePorts;
    const pending = provider.live!('depth', query(), livePorts, (result) => seen.push(result));
    await vi.waitFor(() => expect(resolveBook).toBeDefined());
    resolveBook!(BOOK);
    const handle = await pending;
    expect(handle).toBeDefined();
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    const first = seen[0]!;
    expect(first.ok).toBe(true);
    if (first.ok) {
      const book = first.data as DepthSnapshot;
      expect(book.bids[0]).toEqual({ price: 59900, volume: 1.5 });
      expect(book.asks[0]).toEqual({ price: 60100, volume: 0.5 });
    }
    handle!.close();
    expect(unwatch).toHaveBeenCalledWith('BTC/USDT');
  });

  it('live 把宿主的 proxyUrl 作为 wsProxy 传给 ccxt', async () => {
    const exchange = exchangeOf(async () => BOOK, {
      has: { watchOrderBook: true },
      watchOrderBook: async () => BOOK,
      unwatchOrderBook: async () => {},
    });
    const loadPro = vi.fn(async (_exchange: string, _fetch: unknown, _config?: Readonly<Record<string, unknown>>) => exchange);
    const provider = ccxtDetailProvider({
      exchanges: () => ['gate'],
      load: async () => exchange,
      loadPro,
    });
    const livePorts = {
      ...ports(),
      proxyUrl: 'http://127.0.0.1:7890',
      connect: async () => { throw new Error('unused'); },
    } as unknown as DetailLivePorts;
    const handle = await provider.live!('depth', query(), livePorts, () => {});
    expect(loadPro).toHaveBeenCalledWith('gate', expect.any(Function), { wsProxy: 'http://127.0.0.1:7890' });
    handle?.close();
  });

  it('首帧 watchOrderBook 失败时 live 返回 undefined，让调用方回退轮询', async () => {
    const exchange = exchangeOf(async () => BOOK, {
      has: { watchOrderBook: true },
      watchOrderBook: async () => { throw new Error('watch not supported'); },
    });
    const provider = providerOf(exchange);
    const livePorts = { ...ports(), connect: async () => { throw new Error('unused'); } } as unknown as DetailLivePorts;
    const handle = await provider.live!('depth', query(), livePorts, () => {});
    expect(handle).toBeUndefined();
  });

  it('ccxt 加载失败 → unavailable,不抛', async () => {
    const provider = ccxtDetailProvider({
      exchanges: () => ['gate'],
      load: async () => { throw new Error('ccxt 没有交易所 gate(是否已安装 ccxt?)'); },
    });
    const result = await provider.depth!(query(), ports());
    expect(result).toMatchObject({ ok: false, code: 'unavailable', retryable: true });
  });

  it('加载失败不缓存:下一次可以重试', async () => {
    let attempt = 0;
    const calls = { count: 0 };
    const provider = ccxtDetailProvider({
      exchanges: () => ['gate'],
      load: async () => {
        calls.count += 1;
        attempt += 1;
        if (attempt === 1) throw new Error('临时构造失败');
        return exchangeOf(async () => BOOK);
      },
    });
    const first = await provider.depth!(query(), ports());
    const second = await provider.depth!(query(), ports());
    expect(first).toMatchObject({ ok: false, code: 'unavailable' });
    expect(second.ok).toBe(true);
    expect(calls.count).toBe(2);
  });

  it('未发现的 venue 直接 not-covered,连客户端都不构造', async () => {
    const loadCalls = { count: 0 };
    const provider = ccxtDetailProvider({
      exchanges: () => ['gate'],
      load: async () => {
        loadCalls.count += 1;
        return exchangeOf(async () => BOOK);
      },
    });
    const result = await provider.depth!(query('tencent', '600519'), ports());
    expect(result).toMatchObject({ ok: false, code: 'not-covered' });
    expect(loadCalls.count).toBe(0);
  });

  it('两个出站面各用各的客户端:盘口请求不会串到另一个工作区的代理', async () => {
    const seen: string[] = [];
    const portOf = (label: string): DetailPorts['fetchJson'] => async (url) => {
      seen.push(`${label}:${url}`);
      return { status: 200, body: {} };
    };
    const loadCalls: string[] = [];
    const provider = ccxtDetailProvider({
      exchanges: () => ['gate'],
      load: async (_exchange, fetchImpl) => {
        loadCalls.push('load');
        return exchangeOf(async () => {
          // 真实 ccxt 的每个请求都经过它自己的 fetch;这里显式走一遍端口。
          await fetchImpl('https://gate.test/orderbook');
          return BOOK;
        });
      },
    });
    const portsWith = (fetchJson: DetailPorts['fetchJson']): DetailPorts => ({
      fetchJson,
      now: () => 1_700_000_123_456,
      warn: () => { /* 测试里不需要诊断出口 */ },
    });

    const portA = portOf('A');
    await provider.depth!(query(), portsWith(portA));
    await provider.depth!(query(), portsWith(portOf('B')));

    expect(seen).toEqual(['A:https://gate.test/orderbook', 'B:https://gate.test/orderbook']);
    expect(loadCalls).toHaveLength(2);

    // 同一端口再来一次仍复用已加载的客户端。
    await provider.depth!(query(), portsWith(portA));
    expect(loadCalls).toHaveLength(2);
  });

  it('响应形状不认识 → upstream-error,不把空对象当空盘口', async () => {
    const provider = providerOf(exchangeOf(async () => ({ bids: 'nope' })));
    const result = await provider.depth!(query(), ports());
    expect(result).toMatchObject({ ok: false, code: 'upstream-error', retryable: true });
  });
});
