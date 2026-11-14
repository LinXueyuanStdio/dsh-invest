import { describe, expect, it } from 'vitest';
import {
  binanceFuturesVenue,
  binanceTestnetVenue,
  binanceVenue,
} from '../src/host/venue.ts';

const BINANCE = binanceVenue('https://data-api.binance.vision');
const BINANCE_FUTURES = binanceFuturesVenue('https://fapi.binance.com');

/** 一行 6 列 K 线(现货形状)。 */
function kline(time: number, close = '1.5'): unknown[] {
  return [time, '1', '2', '0.5', close, '100'];
}

describe('Binance venue 元数据', () => {
  it('现货与 USDⓈ-M 共用 binance 身份,测试网是独立一份', () => {
    expect(BINANCE.id).toBe('binance');
    expect(BINANCE.provider).toBe('binance');
    // 上游不同,但合并后是同一个 venue;区别只在端点与 marketType。
    expect(BINANCE_FUTURES.id).toBe('binance');
    expect(BINANCE_FUTURES.provider).toBe('binance');
    expect(BINANCE_FUTURES.lake?.marketType).toBe('usdm');
    expect(binanceTestnetVenue('https://testnet.binance.vision').id).toBe('binance-testnet');
  });

  it('timeframes 是 Vela 的规范字符串', () => {
    expect(BINANCE.timeframes).toContain('60');
    expect(BINANCE.timeframes).toContain('D');
  });

  it('声明加密标的图标模板', () => {
    const icon = 'https://crypto-icons.ledger.com/{base}.png';
    expect(BINANCE.symbolIcon).toBe(icon);
    expect(BINANCE_FUTURES.symbolIcon).toBe(icon);
    expect(binanceTestnetVenue('https://testnet.binance.vision').symbolIcon).toBe(icon);
  });
});

describe('Binance venue 请求构造', () => {
  it('把 Vela 周期映射成 interval,并带上 startTime/endTime', () => {
    const request = BINANCE.request!({
      ticker: 'BTCUSDT',
      timeframe: '240',
      from: 1_600_000_000_000,
      to: 1_600_100_000_000,
      limit: 200,
    });
    const url = new URL(request.url);
    expect(url.origin).toBe('https://data-api.binance.vision');
    expect(url.pathname).toBe('/api/v3/klines');
    expect(url.searchParams.get('symbol')).toBe('BTCUSDT');
    expect(url.searchParams.get('interval')).toBe('4h');
    expect(url.searchParams.get('limit')).toBe('200');
    expect(url.searchParams.get('startTime')).toBe('1600000000000');
    expect(url.searchParams.get('endTime')).toBe('1600100000000');
    expect(request.init).toBeUndefined();
  });
});

describe('Binance venue 解析', () => {
  it('字符串数字转成 number,时间戳原样(毫秒)', () => {
    expect(BINANCE.parse!([kline(1_600_000_000_000, '1.5')])).toEqual([{
      time: 1_600_000_000_000,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 100,
    }]);
  });

  it('有第 8 列时读出真实计价成交额', () => {
    const row = [...kline(1_600_000_000_000), 1_600_000_059_999, '1234.5', 7, '600', '700', '0'];
    expect(BINANCE.parse!([row])[0]?.quoteVolume).toBe(1_234.5);
  });

  it('响应不是数组 / 行不是数组 / 字段不是数字都抛错', () => {
    expect(() => BINANCE.parse!({})).toThrow();
    expect(() => BINANCE.parse!([1])).toThrow();
    expect(() => BINANCE.parse!([['not-a-number', 1, 2, 0.5, 1.5, 100]])).toThrow();
  });

  it('null / 空串 / 布尔 / 数组字段抛错,不把 0 当价格', () => {
    for (const bad of [null, '', false, []]) {
      expect(() => BINANCE.parse!([[1, bad, '2', '0.5', '1.5', '100']]), String(bad)).toThrow();
    }
  });
});

describe('Binance venue 标的枚举', () => {
  it('现货:只留 TRADING,description 是 BASE / QUOTE', () => {
    expect(BINANCE.symbolsRequest?.().url).toBe('https://data-api.binance.vision/api/v3/exchangeInfo');
    expect(BINANCE.parseSymbols?.({
      symbols: [
        { symbol: 'BTCUSDT', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT' },
        { symbol: 'OLDUSDT', status: 'BREAK', baseAsset: 'OLD', quoteAsset: 'USDT' },
      ],
    })).toEqual([{ ticker: 'BTCUSDT', description: 'BTC / USDT', type: 'crypto' }]);
  });

  it('永续:走 fapi,只留 PERPETUAL/TRADING,type=futures', () => {
    expect(BINANCE_FUTURES.symbolsRequest?.().url).toBe('https://fapi.binance.com/fapi/v1/exchangeInfo');
    expect(BINANCE_FUTURES.parseSymbols?.({
      symbols: [
        { symbol: 'BTCUSDT', contractType: 'PERPETUAL', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT' },
        { symbol: 'BTCUSDT_240628', contractType: 'CURRENT_QUARTER', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT' },
        { symbol: 'ETHUSDT', contractType: 'PERPETUAL', status: 'SETTLING', baseAsset: 'ETH', quoteAsset: 'USDT' },
        { symbol: 'AAPLUSDT', contractType: 'TRADIFI_PERPETUAL', status: 'TRADING', baseAsset: 'AAPL', quoteAsset: 'USDT' },
      ],
    })).toEqual([
      { ticker: 'BTCUSDT', description: 'BTC / USDT Perpetual', type: 'futures' },
      { ticker: 'AAPLUSDT', description: 'AAPL / USDT Perpetual', type: 'futures' },
    ]);
  });

  it('最小价格变动读 PRICE_FILTER.tickSize', () => {
    const binance = BINANCE.parseSymbols?.({
      symbols: [{
        symbol: 'BTCUSDT',
        status: 'TRADING',
        baseAsset: 'BTC',
        quoteAsset: 'USDT',
        filters: [
          { filterType: 'LOT_SIZE', stepSize: '0.0001' },
          { filterType: 'PRICE_FILTER', tickSize: '0.01000000' },
        ],
      }],
    });
    expect(binance?.[0]?.mintick).toBe(0.01);
  });

  it('tick 读不出来只是缺席,不该毁掉整份列表', () => {
    const parsed = BINANCE.parseSymbols?.({
      symbols: [{
        symbol: 'ETHUSDT',
        status: 'TRADING',
        baseAsset: 'ETH',
        quoteAsset: 'USDT',
        filters: [{ filterType: 'PRICE_FILTER', tickSize: 'not-a-number' }],
      }],
    });
    expect(parsed).toEqual([{ ticker: 'ETHUSDT', description: 'ETH / USDT', type: 'crypto' }]);
  });

  it('形状不对/缺字段 → 整份列表作废', () => {
    expect(() => BINANCE.parseSymbols?.({})).toThrow();
    expect(() => BINANCE.parseSymbols?.({ symbols: [{ status: 'TRADING' }] })).toThrow();
  });
});

describe('24 小时快照', () => {
  it('现货与永续各用自己的端点,解析同一份形状', () => {
    const row = { symbol: 'BTCUSDT', lastPrice: '100.5', priceChangePercent: '1.25', quoteVolume: '9999' };
    for (const [venue, url] of [
      [binanceVenue('https://data-api.binance.vision'), 'https://data-api.binance.vision/api/v3/ticker/24hr'],
      [binanceFuturesVenue('https://fapi.binance.com'), 'https://fapi.binance.com/fapi/v1/ticker/24hr'],
    ] as const) {
      expect(venue.tickers?.request().url).toBe(url);
      expect(venue.tickers?.parse([row])).toEqual([
        { ticker: 'BTCUSDT', price: 100.5, changePct: 1.25, quoteVolume: 9999 },
      ]);
    }
  });

  it('坏行丢掉,不让一行毁掉整份', () => {
    const venue = binanceVenue('https://data-api.binance.vision');
    expect(venue.tickers?.parse([
      { symbol: 'BTCUSDT', lastPrice: '1' },
      { symbol: '', lastPrice: '1' },
      { lastPrice: '1' },
      { symbol: 'ETHUSDT', lastPrice: 'not-a-number' },
      null,
      'x',
    ])).toEqual([{ ticker: 'BTCUSDT', price: 1 }]);
  });

  it('测试网的快照打测试网端点,不会串到线上', () => {
    const venue = binanceTestnetVenue('https://testnet.binance.vision');
    expect(venue.tickers?.request().url).toBe('https://testnet.binance.vision/api/v3/ticker/24hr');
    // 湖是线上行情:测试网必须摘掉,快照则用自己那个 base。
    expect(venue.lake).toBeUndefined();
  });
});
