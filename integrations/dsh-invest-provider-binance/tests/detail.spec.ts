import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { DetailLivePorts, DetailPorts, DetailProvider, DetailQuery } from 'dsh-invest';
import {
  BINANCE_DETAIL_ID,
  DETAIL_MIN_INTERVAL_MS,
  binanceDetailProvider,
  parseBinanceDepth,
  parseBinanceTicker,
  resetBinanceDetailState,
} from '../src/host/detail.ts';

const CLOSE_TIME = Date.UTC(2026, 10, 6, 0, 0, 0);

function depthBody(overrides: { bids?: unknown[]; asks?: unknown[] } = {}) {
  return {
    lastUpdateId: 1_027_024,
    bids: overrides.bids ?? [
      ['104000.00', '0.50000000'],
      ['103999.00', '1.20000000'],
      ['103998.00', '2.00000000'],
      ['103997.00', '0.10000000'],
      ['103996.00', '3.50000000'],
    ],
    asks: overrides.asks ?? [
      ['104001.00', '0.40000000'],
      ['104002.00', '0.90000000'],
      ['104003.00', '1.50000000'],
      ['104004.00', '2.20000000'],
      ['104005.00', '4.00000000'],
    ],
  };
}

function tickerBody(overrides: Record<string, unknown> = {}) {
  return {
    symbol: 'BTCUSDT',
    priceChange: '500.00000000',
    priceChangePercent: '0.483',
    prevClosePrice: '103500.00000000',
    lastPrice: '104000.00000000',
    openPrice: '103500.00000000',
    highPrice: '104500.00000000',
    lowPrice: '103000.00000000',
    volume: '1234.56000000',
    quoteVolume: '128000000.00000000',
    closeTime: CLOSE_TIME,
    ...overrides,
  };
}

interface Reply {
  readonly status: number;
  readonly body: unknown;
}

function query(overrides: Partial<DetailQuery> = {}): DetailQuery {
  return { venue: 'binance', ticker: 'BTCUSDT', locale: 'zh', ...overrides };
}

function depthOf(provider: DetailProvider): NonNullable<DetailProvider['depth']> {
  const method = provider.depth;
  if (method === undefined) throw new Error('provider 没有 depth');
  return method.bind(provider);
}

function fakePorts(
  reply: (url: string) => Reply,
  now: () => number = () => CLOSE_TIME,
): { ports: DetailPorts; calls: string[]; times: number[] } {
  const calls: string[] = [];
  const times: number[] = [];
  return {
    calls,
    times,
    ports: {
      fetchJson: async (url: string) => {
        calls.push(url);
        times.push(now());
        return reply(url);
      },
      now,
      warn: () => {},
    },
  };
}

/** 前五个成功的 fixture：depth 先、ticker 后。 */
function successReply(url: string): Reply {
  return url.includes('/depth')
    ? { status: 200, body: depthBody() }
    : { status: 200, body: tickerBody() };
}

beforeEach(() => { resetBinanceDetailState(); });

describe('binance depth provider', () => {
  test('id 是 binance:market；depth / news / profile 都有实现', () => {
    const provider = binanceDetailProvider();
    expect(provider.id).toBe(BINANCE_DETAIL_ID);
    expect(provider.news).toBeTypeOf('function');
    expect(provider.profile).toBeTypeOf('function');
    expect(provider.depth).toBeTypeOf('function');
    expect(provider.label.zh).not.toBe('');
    expect(provider.label.en).not.toBe('');
  });

  test('accepts 只认 Binance 交易对：venue + 报价后缀；.P 指认 USDⓈ-M', () => {
    const provider = binanceDetailProvider();
    expect(provider.accepts({ venue: 'binance', ticker: 'BTCUSDT' })).toBe(true);
    expect(provider.accepts({ venue: 'binance', ticker: 'btcusdt' })).toBe(true);
    expect(provider.accepts({ venue: 'binance', ticker: 'BTCUSDT.P' })).toBe(true);
    expect(provider.accepts({ venue: 'binance-testnet', ticker: 'BTCUSDT' })).toBe(true);
    expect(provider.accepts({ venue: 'binance', ticker: 'ETHBTC' })).toBe(true);
    // 旧 venue id 不再是身份；存盘字符串由 core 的 legacyVenues 迁移，迁移前不再认。
    expect(provider.accepts({ venue: 'binancefutures', ticker: 'ETHUSDT' })).toBe(false);
    // COIN-M 的详情面（dapi depth）本 provider 没有实现。
    expect(provider.accepts({ venue: 'binance', ticker: 'BTCUSD_PERP' })).toBe(false);
    expect(provider.accepts({ venue: 'binance-testnet', ticker: 'BTCUSDT.P' })).toBe(false);
    expect(provider.accepts({ venue: 'binance', ticker: 'AAPL' })).toBe(false);
    expect(provider.accepts({ venue: 'binance', ticker: '600519' })).toBe(false);
    expect(provider.accepts({ venue: 'binance', ticker: 'BTC/USDT' })).toBe(false);
    expect(provider.accepts({ venue: 'tencent', ticker: 'BTCUSDT' })).toBe(false);
    expect(provider.accepts({ venue: 'binance', ticker: 'USDT' })).toBe(false);
  });

  test('五档、24h 快照、UTC 时区；asOf 取 closeTime', async () => {
    const { ports, calls } = fakePorts(successReply);
    const result = await depthOf(binanceDetailProvider())(query(), ports);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.timezone).toBe('UTC');
    expect(result.data.currency).toBe('USDT');
    expect(result.data.last).toBe(104_000);
    expect(result.data.prevClose).toBe(103_500);
    expect(result.data.open).toBe(103_500);
    expect(result.data.high).toBe(104_500);
    expect(result.data.low).toBe(103_000);
    expect(result.data.change).toBe(500);
    expect(result.data.changePct).toBeCloseTo(0.483);
    expect(result.data.volume).toBeCloseTo(1234.56);
    expect(result.data.turnover).toBe(128_000_000);
    expect(result.data.bids).toEqual([
      { price: 104_000, volume: 0.5 },
      { price: 103_999, volume: 1.2 },
      { price: 103_998, volume: 2 },
      { price: 103_997, volume: 0.1 },
      { price: 103_996, volume: 3.5 },
    ]);
    expect(result.data.asks[0]).toEqual({ price: 104_001, volume: 0.4 });
    expect(result.asOf).toBe(CLOSE_TIME);
    expect(calls[0]).toContain('/api/v3/depth?symbol=BTCUSDT&limit=5');
    expect(calls[1]).toContain('/api/v3/ticker/24hr?symbol=BTCUSDT');
    expect(calls).toHaveLength(2);
  });

  test('空盘口仍是 ok:true，空数组不补 0；快照统计照常给', async () => {
    const { ports } = fakePorts((url) => url.includes('/depth')
      ? { status: 200, body: depthBody({ bids: [], asks: [] }) }
      : { status: 200, body: tickerBody() });
    const result = await depthOf(binanceDetailProvider())(query(), ports);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.bids).toEqual([]);
    expect(result.data.asks).toEqual([]);
    expect(result.data.last).toBe(104_000);
  });

  test('没有盘口也没有快照 → not-covered（不编造空快照）', async () => {
    const { ports } = fakePorts((url) => url.includes('/depth')
      ? { status: 200, body: depthBody({ bids: [], asks: [] }) }
      : { status: 500, body: {} });
    const result = await depthOf(binanceDetailProvider())(query(), ports);
    expect(result).toMatchObject({ ok: false, code: 'not-covered' });
  });

  test('400 + -1121 Invalid symbol → not-covered', async () => {
    const { ports } = fakePorts(() => ({ status: 400, body: { code: -1121, msg: 'Invalid symbol.' } }));
    const result = await depthOf(binanceDetailProvider())(query(), ports);
    expect(result).toMatchObject({ ok: false, code: 'not-covered' });
  });

  test('429 → rate-limited；冷却期内不再打上游', async () => {
    const { ports, calls } = fakePorts(() => ({
      status: 429,
      body: { code: -1003, msg: 'Too many requests.' },
    }));
    const provider = binanceDetailProvider();
    const first = await depthOf(provider)(query(), ports);
    expect(first).toMatchObject({ ok: false, code: 'rate-limited', retryable: true });
    expect(calls).toHaveLength(1);

    const second = await depthOf(provider)(query(), ports);
    expect(second).toMatchObject({ ok: false, code: 'rate-limited', retryable: true });
    expect(calls).toHaveLength(1);
  });

  test('5xx → upstream-error, retryable', async () => {
    const { ports } = fakePorts(() => ({ status: 503, body: {} }));
    const result = await depthOf(binanceDetailProvider())(query(), ports);
    expect(result).toMatchObject({ ok: false, code: 'upstream-error', retryable: true });
  });

  test('不认识的响应 → upstream-error', async () => {
    const { ports } = fakePorts((url) => url.includes('/depth')
      ? { status: 200, body: { lastUpdateId: 1 } }
      : { status: 200, body: tickerBody() });
    const result = await depthOf(binanceDetailProvider())(query(), ports);
    expect(result).toMatchObject({ ok: false, code: 'upstream-error', retryable: true });
  });

  test('USDⓈ-M（.P）走 fapi 端点', async () => {
    const { ports, calls } = fakePorts(successReply);
    const result = await depthOf(binanceDetailProvider())(
      query({ venue: 'binance', ticker: 'BTCUSDT.P' }),
      ports,
    );
    expect(result.ok).toBe(true);
    expect(calls[0]).toContain('/fapi/v1/depth?symbol=BTCUSDT&limit=5');
    expect(calls[1]).toContain('/fapi/v1/ticker/24hr?symbol=BTCUSDT');
  });

  test('串行限速：两次调用之间至少隔 DETAIL_MIN_INTERVAL_MS', async () => {
    vi.useFakeTimers();
    try {
      const { ports, calls, times } = fakePorts(successReply, () => Date.now());
      const provider = binanceDetailProvider();
      const first = depthOf(provider)(query(), ports);
      const second = depthOf(provider)(query(), ports);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(DETAIL_MIN_INTERVAL_MS * 8);
      const results = await Promise.all([first, second]);
      expect(results.every((one) => one.ok)).toBe(true);
      expect(calls).toHaveLength(4);
      for (let index = 1; index < times.length; index += 1) {
        expect((times[index] as number) - (times[index - 1] as number))
          .toBeGreaterThanOrEqual(DETAIL_MIN_INTERVAL_MS);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('parseBinanceDepth', () => {
  test('坏档被跳过，不补 0', () => {
    const parsed = parseBinanceDepth({
      bids: [
        ['10.00', '1.00'],
        ['bad', '1.00'],
        ['9.00', ''],
        ['8.00', '0'],
        ['7.00', '-1'],
        ['6.00', '2.00'],
      ],
      asks: [],
    });
    expect(parsed?.bids).toEqual([{ price: 10, volume: 1 }, { price: 6, volume: 2 }]);
    expect(parsed?.asks).toEqual([]);
  });

  test('缺 bids / asks 或不是对象时返回 undefined', () => {
    expect(parseBinanceDepth({ bids: [] })).toBeUndefined();
    expect(parseBinanceDepth({ asks: [] })).toBeUndefined();
    expect(parseBinanceDepth(null)).toBeUndefined();
  });
});

describe('parseBinanceTicker', () => {
  test('字段缺失时只返回能读到的部分', () => {
    const parsed = parseBinanceTicker({ lastPrice: '1.5' });
    expect(parsed).toMatchObject({ last: 1.5 });
    expect(parsed?.prevClose).toBeUndefined();
    expect(parsed?.asOf).toBeUndefined();
  });

  test('没有最新价与昨收时返回 undefined', () => {
    expect(parseBinanceTicker({ symbol: 'BTCUSDT' })).toBeUndefined();
    expect(parseBinanceTicker([])).toBeUndefined();
  });
});


/** Binance 资产目录 fixture：只留本面板需要的字段。 */
const ASSET_ROWS = [{
  assetCode: 'BTC',
  assetName: 'Bitcoin',
  chineseName: '比特币',
  tags: ['Payments', 'mining-zone'],
  enLink: 'https://www.binance.com/en/support/announcement/detail/bitcoin',
  cnLink: 'https://www.binance.com/zh-CN/support/announcement/detail/bitcoin',
  createTime: Date.UTC(2017, 7, 17),
  trading: true,
  delisted: false,
  assetDigit: 8,
}];

const NEWS_BODY = {
  code: '000000',
  success: true,
  data: {
    catalogs: [
      {
        catalogName: 'Latest Binance News',
        articles: [
          { id: 101, code: 'btc-news', title: 'Binance Lists New Bitcoin Pair', releaseDate: Date.UTC(2026, 10, 5) },
          { id: 102, code: 'eth-news', title: 'Ethereum Upgrade Update', releaseDate: Date.UTC(2026, 10, 4) },
        ],
      },
      {
        catalogName: 'New Cryptocurrency Listing',
        articles: [
          { id: 103, code: 'btc-listing', title: 'Binance Will List Bitcoin (BTC)', releaseDate: Date.UTC(2026, 10, 3) },
        ],
      },
    ],
  },
};

function infoReply(url: string): Reply {
  if (url.includes('get-all-asset')) return { status: 200, body: { code: '000000', success: true, data: ASSET_ROWS } };
  if (url.includes('cms/article/list/query')) return { status: 200, body: NEWS_BODY };
  if (url.includes('/ticker/24hr')) return { status: 200, body: tickerBody() };
  return { status: 404, body: {} };
}

describe('binance info provider', () => {
  test('profile：币种资料 + 标签 + 24h 行情 + 币安文章链接', async () => {
    const { ports } = fakePorts(infoReply);
    const result = await binanceDetailProvider().profile!(query(), ports);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.title).toBe('Bitcoin');
    expect(result.data.subtitle).toContain('BTCUSDT');
    const overview = result.data.sections.find((one) => one.id === 'asset-overview');
    expect(overview?.kind).toBe('facts');
    if (overview?.kind === 'facts') {
      expect(overview.facts.find((one) => one.label === '资产代码')?.value).toBe('BTC');
      expect(overview.facts.find((one) => one.label === '中文名')?.value).toBe('比特币');
      expect(overview.facts.find((one) => one.label === '交易状态')?.value).toBe('交易中');
    }
    const tags = result.data.sections.find((one) => one.id === 'asset-tags');
    expect(tags?.kind === 'facts' ? tags.facts[0]?.value : undefined).toBe('Payments、mining-zone');
    const market = result.data.sections.find((one) => one.id === 'asset-market');
    if (market?.kind === 'facts') {
      expect(market.facts.find((one) => one.label === '最新价')?.value).toBe('104000.00');
      expect(market.facts.find((one) => one.label === '24h涨跌')?.value).toBe('0.48%');
    }
    const links = result.data.sections.find((one) => one.id === 'asset-links');
    expect(links?.kind === 'facts' ? links.facts[0]?.value : undefined).toContain('binance.com');
    expect(result.asOf).toBe(CLOSE_TIME);
  });

  test('profile：资产目录 200 但没有数据 → upstream-error，不画假简况', async () => {
    const { ports } = fakePorts((url) => url.includes('get-all-asset')
      ? { status: 200, body: { code: '000000', success: true, data: [] } }
      : infoReply(url));
    const result = await binanceDetailProvider().profile!(query(), ports);
    expect(result).toMatchObject({ ok: false, code: 'upstream-error', retryable: true });
  });

  test('news：只留标题含 BTC 的 Binance 公告，按时间倒序', async () => {
    const { ports, calls } = fakePorts(infoReply);
    const result = await binanceDetailProvider().news!(query(), ports);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items.map((one) => one.id)).toEqual(['101', '103']);
    expect(result.data.items[0]?.source).toBe('Binance 公告');
    expect(result.data.items[0]?.url).toContain('btc-news');
    expect(result.data.items[0]?.summary).toBe('Latest Binance News');
    expect(calls.some((url) => url.includes('cms/article/list/query'))).toBe(true);
  });

  test('news：cursor 是 Binance 页码；没有匹配时 ok + 空 items', async () => {
    const { ports, calls } = fakePorts((url) => url.includes('cms/article/list/query')
      ? { status: 200, body: { code: '000000', success: true, data: { catalogs: [{ catalogName: 'x', articles: [
        { id: 1, code: 'a', title: 'Something Else', releaseDate: Date.UTC(2026, 10, 1) },
      ] }] } } }
      : infoReply(url));
    const result = await binanceDetailProvider().news!(query({ ticker: 'BTCUSDT', limit: 2, cursor: '3' }), ports);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items).toEqual([]);
    expect(calls.some((url) => url.includes('pageNo=3') && url.includes('pageSize=2'))).toBe(true);
  });
});


describe('binance depth live', () => {
  test('订阅 depth5 流并推五档；close 后不再推', async () => {
    let onMessage: ((data: unknown) => void) | undefined;
    let onClose: (() => void) | undefined;
    const socket = {
      send: vi.fn(),
      close: vi.fn(() => { onClose?.(); }),
      onMessage: (listener: (data: unknown) => void) => { onMessage = listener; },
      onClose: (listener: () => void) => { onClose = listener; },
      onError: vi.fn(),
    };
    const connect = vi.fn(async (url: string) => { void url; return socket; });
    const ports: DetailLivePorts = {
      ...fakePorts((url) => url.includes('/ticker/24hr') ? { status: 200, body: tickerBody() } : { status: 200, body: {} }).ports,
      connect,
    };
    const onResult = vi.fn();
    const handle = await binanceDetailProvider().live!('depth', query(), ports, onResult);
    expect(handle).toBeDefined();
    expect(connect).toHaveBeenCalledWith('wss://stream.binance.com:9443/ws/btcusdt@depth5@1000ms');
    await Promise.resolve(); await Promise.resolve();
    onMessage?.(JSON.stringify({
      E: CLOSE_TIME,
      b: [['104000.00', '0.5']],
      a: [['104001.00', '0.4']],
    }));
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({
      ok: true,
      data: expect.objectContaining({
        bids: [{ price: 104000, volume: 0.5 }],
        asks: [{ price: 104001, volume: 0.4 }],
      }),
    }));
    handle?.close();
    expect(socket.close).toHaveBeenCalled();
  });
});
