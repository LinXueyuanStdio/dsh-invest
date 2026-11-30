import { describe, expect, it } from 'vitest';
import {
  TOP_TICKERS, availableTabs, avatarColor, baseOf, dedupeSymbols, filterSymbols, parseQuery, rowsOfTab, symbolKey, venueOf,
  defaultMemberOf, foldGroups, groupKeyOf, groupMembers, isGroupRow,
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
  it('精确 base > 前缀 > 子串 > 描述/场馆，同档保持池内顺序', () => {
    expect(filterSymbols(rows, 'BTC').map((r) => r.ticker)).toEqual(['BTCUSDT', 'XYZ', 'ETHBTC', 'WBTCUSDT', 'QQQ']);
  });
  it('exact ticker > exact base > prefix ticker', () => {
    const pool = [
      { ticker: 'ETHFI', provider: 'p' },
      { ticker: 'ETHUSDT', provider: 'p' },
      { ticker: 'ETH', provider: 'p' },
    ];
    expect(filterSymbols(pool, 'ETH').map((r) => r.ticker)).toEqual(['ETH', 'ETHUSDT', 'ETHFI']);
  });
  it('分隔符归一:BTCUSDT / BTC-USDT / BTC USDT 都能命中 BTC/USDT', () => {
    const pool = [
      { ticker: 'ETH/USDT', provider: 'p' },
      { ticker: 'BTC/USDT', provider: 'p' },
    ];
    for (const query of ['BTCUSDT', 'BTC-USDT', 'BTC USDT', 'btc/usdt']) {
      expect(filterSymbols(pool, query).map((r) => r.ticker)).toEqual(['BTC/USDT']);
    }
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

describe('预测市场', () => {
  const rows = [
    { ticker: '3215005', type: 'prediction', provider: 'polymarket', eventTitle: 'Fed Decision in December?', description: 'Fed decrease 50+ bps? · Yes', price: 0.68 },
    { ticker: '3215005.1', type: 'prediction', provider: 'polymarket', eventTitle: 'Fed Decision in December?', description: 'Fed decrease 50+ bps? · No', price: 0.32 },
  ];
  it('事件标题也参与搜索（描述里没有事件标题）', () => {
    expect(filterSymbols(rows, 'fed decision').map((row) => row.ticker)).toEqual(['3215005', '3215005.1']);
  });
  it('头像基础资产优先事件标题，其次问题，最后 ticker', () => {
    expect(baseOf(rows[0]!)).toBe('Fed Decision in December?');
    expect(baseOf({ ticker: '1', type: 'prediction', description: 'Who wins? · Yes' })).toBe('Who wins?');
    expect(baseOf({ ticker: '1', type: 'prediction' })).toBe('1');
  });
});

describe('行身份与去重', () => {
  it('provider 优先、prefix 兜底；key 是场馆+大写 ticker', () => {
    expect(venueOf({ prefix: 'NASDAQ', provider: 'fmp' })).toBe('NASDAQ');
    expect(symbolKey({ ticker: 'btc', provider: 'binance' })).toBe('binance:BTC');
  });
  it('去重保留第一次出现（ranking 注入的行保住位置与数据）', () => {
    const injected = { ticker: 'BTCUSDT', provider: 'binance', description: 'injected' };
    expect(dedupeSymbols([injected, ...crypto])).toHaveLength(4);
    expect(dedupeSymbols([injected, ...crypto])[0]).toBe(injected);
  });
  it('crypto 只认 crypto/perp，传统 futures 不混进加密货币', () => {
    const rows = [
      { ticker: 'A', type: 'stock' },
      { ticker: 'B', type: 'etf' },
      { ticker: 'C', type: 'futures' },
      { ticker: 'D', type: 'prediction' },
      { ticker: 'BTCUSDT', type: 'crypto' },
      { ticker: 'ETHUSDC', type: 'perp' },
    ];
    expect(rowsOfTab(rows, 'crypto').map((r) => r.ticker)).toEqual(['BTCUSDT', 'ETHUSDC']);
    expect(rowsOfTab(rows, 'futures').map((r) => r.ticker)).toEqual(['C']);
    expect(rowsOfTab(rows, 'stocks').map((r) => r.ticker)).toEqual(['A']);
    expect(rowsOfTab(rows, 'predictions').map((r) => r.ticker)).toEqual(['D']);
    expect(rowsOfTab(rows, 'all')).toBe(rows);
  });
  it('A50 这类传统期货不会出现在加密货币页签', () => {
    const rows = [{ ticker: 'a50', type: 'futures', description: '富时中国 A50 期货' }];
    expect(rowsOfTab(rows, 'crypto')).toEqual([]);
    expect(rowsOfTab(rows, 'futures').map((r) => r.ticker)).toEqual(['a50']);
  });
  it('外汇页签同时认 forex 与 fx，大宗商品只认 commodity', () => {
    const rows = [
      { ticker: 'EURUSD', type: 'forex' },
      { ticker: 'USDJPY', type: 'fx' },
      { ticker: 'GC', type: 'commodity' },
      { ticker: 'ES', type: 'futures' },
    ];
    expect(rowsOfTab(rows, 'forex').map((r) => r.ticker)).toEqual(['EURUSD', 'USDJPY']);
    expect(rowsOfTab(rows, 'commodities').map((r) => r.ticker)).toEqual(['GC']);
    expect(rowsOfTab(rows, 'futures').map((r) => r.ticker)).toEqual(['ES']);
    expect([...availableTabs(rows)].sort()).toEqual(['all', 'commodities', 'forex', 'futures']);
  });
  it('股票页签认腾讯的 equity/gp，加密页签认 Infoway 的 perp', () => {
    const rows = [
      { ticker: '600519', type: 'equity' },
      { ticker: '900901', type: 'gp' },
      { ticker: 'BTC/USDT', type: 'crypto' },
      { ticker: 'ETH/USDC:USDC', type: 'perp' },
      { ticker: 'IWM', type: 'etf' },
    ];
    expect(rowsOfTab(rows, 'stocks').map((r) => r.ticker)).toEqual(['600519', '900901']);
    expect(rowsOfTab(rows, 'crypto').map((r) => r.ticker)).toEqual(['BTC/USDT', 'ETH/USDC:USDC']);
    expect([...availableTabs(rows)].sort()).toEqual(['all', 'crypto', 'etfs', 'stocks']);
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

describe('分组', () => {
  const pool = [
    { ticker: 'ES', group: 'ES', type: 'futures', provider: 'cme' },
    { ticker: 'ES1!', group: 'ES', provider: 'cme' },
    { ticker: 'ES2!', group: 'ES', provider: 'cme', default: true },
    { ticker: 'NQ1!', group: 'NQ', provider: 'cme' },
  ];

  it('root 行是 ticker === group,成员不是', () => {
    expect(isGroupRow(pool[0]!)).toBe(true);
    expect(isGroupRow(pool[1]!)).toBe(false);
  });
  it('成员只在 group 行之下出现时被折起；没有 group 行的成员自成一列', () => {
    expect(foldGroups(pool).map((r) => r.ticker)).toEqual(['ES', 'NQ1!']);
    expect(foldGroups([pool[1]!, pool[0]!, pool[2]!]).map((r) => r.ticker)).toEqual(['ES1!', 'ES']);
  });
  it('成员按池内顺序；唯一 default 优先，多个/没有 default 时取第一个', () => {
    expect(groupMembers(pool, pool[0]!).map((r) => r.ticker)).toEqual(['ES1!', 'ES2!']);
    expect(defaultMemberOf(pool, pool[0]!)?.ticker).toBe('ES2!');
    const many = pool.map((r) => (r.ticker === 'ES1!' ? { ...r, default: true } : r));
    expect(defaultMemberOf(many, pool[0]!)?.ticker).toBe('ES1!');
    expect(defaultMemberOf([pool[0]!], pool[0]!)).toBeNull();
  });
  it('同名 root 分属两个场馆时互不串成员', () => {
    const two = [...pool, { ticker: 'ES', group: 'ES', provider: 'other' }, { ticker: 'ESX', group: 'ES', provider: 'other' }];
    expect(groupKeyOf(two[0]!)).toBe('cme:ES');
    expect(groupMembers(two, two[0]!).map((r) => r.ticker)).toEqual(['ES1!', 'ES2!']);
    expect(groupMembers(two, two[4]!).map((r) => r.ticker)).toEqual(['ESX']);
  });
});
