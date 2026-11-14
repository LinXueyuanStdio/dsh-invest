/**
 * TradingView 自选列表解析:BOM/CRLF、引号、注释、未知交易所与坏行。
 *
 * `skipped` 的语义在这里钉死:空行、`#` 注释与表头不计数(它们不携带标的),
 * 其余每种「这一行没变成新标的」都算一次 —— 未知交易所、坏行、重复行。
 * 界面上「Added N; skipped M」里的 M 就来自这个数,所以它必须等于文件里没被
 * 导进去的行数,不能因为重复是「已知的」就不说。
 */

import { describe, expect, it } from 'vitest';
import { parseTradingViewList } from '../../src/client/tradingview.ts';

describe('parseTradingViewList', () => {
  it('把四个受支持交易所映射成宿主能报价的 instrumentId', () => {
    const text = [
      'BINANCE:BTCUSDT',
      'COINBASE:ETH-USD',
      'HYPERLIQUID:BTC',
      'FX:EURUSD',
    ].join('\n');
    expect(parseTradingViewList(text)).toEqual({
      instrumentIds: ['binance:BTCUSDT', 'coinbase:ETH-USD', 'hyperliquid:BTC', 'fx:EURUSD'],
      skipped: 0,
    });
  });

  it('交易所大小写不敏感,ticker 统一大写', () => {
    expect(parseTradingViewList('binance:btcusdt\nCoinbase:eth-usd\nFx:eurusd')).toEqual({
      instrumentIds: ['binance:BTCUSDT', 'coinbase:ETH-USD', 'fx:EURUSD'],
      skipped: 0,
    });
  });

  it('兼容 UTF-8 BOM 与 CRLF', () => {
    expect(parseTradingViewList('\uFEFFBINANCE:BTCUSDT\r\nCOINBASE:ETH-USD\r\n')).toEqual({
      instrumentIds: ['binance:BTCUSDT', 'coinbase:ETH-USD'],
      skipped: 0,
    });
  });

  it('兼容单独 CR 的旧换行', () => {
    expect(parseTradingViewList('BINANCE:BTCUSDT\rHYPERLIQUID:BTC')).toEqual({
      instrumentIds: ['binance:BTCUSDT', 'hyperliquid:BTC'],
      skipped: 0,
    });
  });

  it('空输入与纯空白不抛错', () => {
    expect(parseTradingViewList('')).toEqual({ instrumentIds: [], skipped: 0 });
    expect(parseTradingViewList('\n\r\n \t \n')).toEqual({ instrumentIds: [], skipped: 0 });
  });

  it('空行、# 注释与表头都不算跳过', () => {
    const text = [
      '',
      '### My crypto list',
      '# 导出于 2026-10-19',
      '  # 缩进的注释也是注释',
      'BINANCE:BTCUSDT',
      '',
      '### Majors',
      'COINBASE:ETH-USD',
      '',
    ].join('\n');
    expect(parseTradingViewList(text)).toEqual({
      instrumentIds: ['binance:BTCUSDT', 'coinbase:ETH-USD'],
      skipped: 0,
    });
  });

  it('去掉整行的引号,也接受带名字的 CSV 行', () => {
    const text = [
      '"BINANCE:BTCUSDT"',
      "'COINBASE:ETH-USD'",
      '"HYPERLIQUID:BTC",BTC',
      'FX:EURUSD,Euro',
    ].join('\n');
    expect(parseTradingViewList(text)).toEqual({
      instrumentIds: ['binance:BTCUSDT', 'coinbase:ETH-USD', 'hyperliquid:BTC', 'fx:EURUSD'],
      skipped: 0,
    });
  });

  it('CSV 表头(首列 Symbol)被忽略,不计入跳过', () => {
    expect(parseTradingViewList('Symbol,Name\n"BINANCE:BTCUSDT",Bitcoin')).toEqual({
      instrumentIds: ['binance:BTCUSDT'],
      skipped: 0,
    });
  });

  it('保留文件里的顺序', () => {
    expect(parseTradingViewList('FX:EURUSD\nBINANCE:BTCUSDT\nCOINBASE:ETH-USD')).toEqual({
      instrumentIds: ['fx:EURUSD', 'binance:BTCUSDT', 'coinbase:ETH-USD'],
      skipped: 0,
    });
  });

  it('重复行只留第一条,多出来的每次计一次跳过', () => {
    expect(parseTradingViewList('BINANCE:BTCUSDT\nbinance:btcusdt\nBINANCE:BTCUSDT')).toEqual({
      instrumentIds: ['binance:BTCUSDT'],
      skipped: 2,
    });
  });

  it('未知交易所被跳过,而不是变成坏标的', () => {
    expect(parseTradingViewList('NASDAQ:AAPL\nBINANCE:BTCUSDT')).toEqual({
      instrumentIds: ['binance:BTCUSDT'],
      skipped: 1,
    });
  });

  it('坏行逐行计一次跳过', () => {
    const text = [
      'BINANCE', // 没有交易所前缀
      ':BTCUSDT', // 交易所为空
      'BINANCE:', // ticker 为空
      'BINANCE:BTC USDT', // ticker 里有空格
      'BINANCE:BTC:USDT', // 第二个冒号
      'UNKNOWN:BTCUSDT', // 未知交易所
      '"BINANCE:BTCUSDT', // 引号没闭合
      'BINANCE:BTC$USDT', // ticker 里有非法字符
    ].join('\n');
    expect(parseTradingViewList(text)).toEqual({ instrumentIds: [], skipped: 8 });
  });

  it('冒号与首尾的空白被忽略', () => {
    expect(parseTradingViewList('  BINANCE : BTCUSDT  \n\tCOINBASE:ETH-USD\t')).toEqual({
      instrumentIds: ['binance:BTCUSDT', 'coinbase:ETH-USD'],
      skipped: 0,
    });
  });

  it('TSV 行只读第一个单元格', () => {
    expect(parseTradingViewList('BINANCE:BTCUSDT\tBitcoin\nFX:EURUSD\tEuro')).toEqual({
      instrumentIds: ['binance:BTCUSDT', 'fx:EURUSD'],
      skipped: 0,
    });
  });
});

describe('A 股交易所', () => {
  it('SSE / SZSE / BSE 都映射到 tencent', () => {
    expect(parseTradingViewList('SSE:600519\nSZSE:000001\nBSE:430047')).toEqual({
      instrumentIds: ['tencent:600519', 'tencent:000001', 'tencent:430047'],
      skipped: 0,
    });
  });
});

describe('优先用 /sources 的 id/aliases 解析', () => {
  it('表外新 provider 只要在 /sources 里，就不再被跳过', () => {
    expect(parseTradingViewList('NASDAQ:AAPL\nFMP:MSFT', [
      { id: 'nasdaq' },
      { id: 'fmp' },
    ])).toEqual({
      instrumentIds: ['nasdaq:AAPL', 'fmp:MSFT'],
      skipped: 0,
    });
  });

  it('aliases 把 TradingView 前缀映射到宿主 venue id', () => {
    expect(parseTradingViewList('SSE:600519\nSZSE:000001\nBSE:430047', [
      { id: 'tencent', aliases: ['SSE', 'SZSE', 'BSE'] },
    ])).toEqual({
      instrumentIds: ['tencent:600519', 'tencent:000001', 'tencent:430047'],
      skipped: 0,
    });
  });

  it('动态源优先于静态缺省表；没命中的前缀仍退到缺省表', () => {
    expect(parseTradingViewList('BINANCE:BTCUSDT\nFX:EURUSD', [
      { id: 'mirror', aliases: ['BINANCE'] },
    ])).toEqual({
      instrumentIds: ['mirror:BTCUSDT', 'fx:EURUSD'],
      skipped: 0,
    });
  });

  it('精确 id 比别名优先；前缀大小写不敏感', () => {
    expect(parseTradingViewList('nasdaq:aapl', [
      { id: 'mega', aliases: ['NASDAQ'] },
      { id: 'nasdaq' },
    ])).toEqual({
      instrumentIds: ['nasdaq:AAPL'],
      skipped: 0,
    });
  });

  it('两边都不认的前缀照旧跳过', () => {
    expect(parseTradingViewList('UNKNOWN:AAPL', [{ id: 'nasdaq' }])).toEqual({
      instrumentIds: [],
      skipped: 1,
    });
  });
});
