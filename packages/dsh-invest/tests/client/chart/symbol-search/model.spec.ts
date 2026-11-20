import { describe, expect, it } from 'vitest';
import {
  TOP_TICKERS, avatarColor, baseOf, dedupeSymbols, filterSymbols, parseQuery, rowsOfTab, symbolKey, venueOf,
} from '../../../../src/client/chart/symbol-search/model.ts';

const crypto = [
  { ticker: 'BTCUSDT', provider: 'binance', description: 'BTC / USDT' },
  { ticker: 'ETHUSDT', provider: 'binance', description: 'ETH / USDT' },
  { ticker: 'WBTCUSDT', provider: 'binance' },
  { ticker: 'BTCUSDT', provider: 'bybit' },
];

describe('作用域查询', () => {
  it('三种写法都作用域到唯一前缀命中的场馆', () => {
    const venues = ['binance', 'bybit'];
    expect(parseQuery('binance:BTC', venues)).toEqual({ scope: 'binance', term: 'BTC' });
    expect(parseQuery('binance BTC', venues)).toEqual({ scope: 'binance', term: 'BTC' });
    expect(parseQuery('bina BTC', venues)).toEqual({ scope: 'binance', term: 'BTC' });
  });
  it('歧义前缀不是作用域，未知 token 不是作用域', () => {
    expect(parseQuery('b BTC', ['binance', 'bybit'])).toEqual({ scope: null, term: 'b BTC' });
    expect(parseQuery('BTC USD', ['binance'])).toEqual({ scope: null, term: 'BTC USD' });
    expect(parseQuery('BTC', ['binance'])).toEqual({ scope: null, term: 'BTC' });
  });
  it('只给场馆名时按字母序浏览该场馆，limit 生效', () => {
    const rows = [...crypto, { ticker: 'ADAUSDT', provider: 'binance' }];
    expect(filterSymbols(rows, 'binance:', 2).map((r) => r.ticker)).toEqual(['ADAUSDT', 'BTCUSDT']);
  });
});

describe('排序档位', () => {
  const rows = [
    { ticker: 'ETHBTC' },
    { ticker: 'WBTCUSDT' },
    { ticker: 'BTCUSDT' },
    { ticker: 'XYZ', description: 'BTC / USDT' },
    { ticker: 'QQQ', provider: 'btc-venue' },
  ];
  it('前缀 > 子串 > 描述 > 场馆名，同档保持池内顺序', () => {
    expect(filterSymbols(rows, 'BTC').map((r) => r.ticker)).toEqual(['BTCUSDT', 'ETHBTC', 'WBTCUSDT', 'XYZ', 'QQQ']);
  });
  it('空查询先钉主流币（池里没有的跳过），再补其余', () => {
    const pool = [{ ticker: 'SOLUSDT' }, { ticker: 'BTCUSDT' }, { ticker: 'AAA' }];
    expect(filterSymbols(pool, '').map((r) => r.ticker)).toEqual(['BTCUSDT', 'SOLUSDT', 'AAA']);
    expect(TOP_TICKERS).toContain('BTCUSDT');
  });
  it('top=false 完全信任池内顺序（注册了 ranking 时走这条）', () => {
    const pool = [{ ticker: 'SOLUSDT' }, { ticker: 'BTCUSDT' }];
    expect(filterSymbols(pool, '', 100, false).map((r) => r.ticker)).toEqual(['SOLUSDT', 'BTCUSDT']);
  });
  it('大小写不敏感；作用域内不再走场馆名档', () => {
    // WBTCUSDT 含 BTCUSDT 子串,所以它排在两个前缀命中之后。
    expect(filterSymbols(crypto, 'btcusdt').map((r) => r.ticker)).toEqual(['BTCUSDT', 'BTCUSDT', 'WBTCUSDT']);
    const scoped = filterSymbols(crypto, 'binance:bybit');
    expect(scoped).toEqual([]);
  });
});

describe('行身份与去重', () => {
  it('provider 优先、prefix 兜底；key 是场馆+大写 ticker', () => {
    expect(venueOf({ ticker: 'AAPL', prefix: 'NASDAQ', provider: 'fmp' })).toBe('NASDAQ');
    expect(symbolKey({ ticker: 'btc', provider: 'binance' })).toBe('binance:BTC');
  });
  it('去重保留第一次出现（ranking 注入的行保住位置与数据）', () => {
    const injected = { ticker: 'BTCUSDT', provider: 'binance', description: 'injected' };
    expect(dedupeSymbols([injected, ...crypto])).toHaveLength(4);
    expect(dedupeSymbols([injected, ...crypto])[0]).toBe(injected);
  });
  it('crypto 页签收 futures，stocks 只认 stock，all 不筛', () => {
    const rows = [{ ticker: 'A', type: 'stock' }, { ticker: 'B', type: 'etf' }, { ticker: 'C', type: 'futures' }];
    expect(rowsOfTab(rows, 'crypto').map((r) => r.ticker)).toEqual(['C']);
    expect(rowsOfTab(rows, 'stocks').map((r) => r.ticker)).toEqual(['A']);
    expect(rowsOfTab(rows, 'all')).toBe(rows);
  });
});

describe('首字母兜底', () => {
  it('描述的第一段优先，去掉 Perpetual', () => {
    expect(baseOf({ ticker: 'BTCUSDT', description: 'BTC / USDT' })).toBe('BTC');
    expect(baseOf({ ticker: 'BTCUSD_PERP', description: 'BTC / USD Perpetual' })).toBe('BTC');
  });
  it('没有描述时剥计价后缀；剥完为空退回 ticker', () => {
    expect(baseOf({ ticker: 'BTCUSDT' })).toBe('BTC');
    expect(baseOf({ ticker: 'USDT' })).toBe('USDT');
  });
  it('头像色确定且随 ticker 变化', () => {
    expect(avatarColor('BTCUSDT')).toBe(avatarColor('BTCUSDT'));
    expect(avatarColor('BTCUSDT')).toMatch(/^hsl\(\d+, 42%, 38%\)$/);
    expect(avatarColor('BTCUSDT')).not.toBe(avatarColor('ETHUSDT'));
  });
});
