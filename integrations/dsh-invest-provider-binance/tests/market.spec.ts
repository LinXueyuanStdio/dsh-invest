import { describe, expect, it } from 'vitest';
import {
  INVERSE_MARKET,
  LINEAR_MARKET,
  SPOT_MARKET,
  binanceCoinmInstrument,
  binanceCoinmSymbol,
  marketOfSeries,
  tradingInstrumentOf,
} from '../src/shared/market.ts';

/*
 * 行情面 ticker → 交易面 instrumentId 的**唯一**一处推导。图表下单、风控白名单、
 * 持仓匹配都读它，所以这里钉的是三个市场的**形状**：
 *  · 现货 / USDⓈ-M：`BASE/QUOTE`（与线上执行器报的持仓一致，不带 `:SETTLE`）；
 *  · 反向永续：`BASE/USD:SETTLE`（结算币与计价币不同，必须自证）。
 */
describe('tradingInstrumentOf', () => {
  it('现货：连写 ticker 拆成 BASE/QUOTE', () => {
    expect(tradingInstrumentOf('BTCUSDT')).toBe('BTC/USDT');
    expect(tradingInstrumentOf('1000SHIBUSDT')).toBe('1000SHIB/USDT');
    expect(tradingInstrumentOf('ETHBTC')).toBe('ETH/BTC');
    expect(tradingInstrumentOf('BINANCE:ETHUSDT')).toBe('ETH/USDT');
    expect(tradingInstrumentOf('btcusdt')).toBe('BTC/USDT');
  });

  it('USDⓈ-M：摘掉市场键，形状带结算段（`BASE/QUOTE:QUOTE`）', () => {
    expect(tradingInstrumentOf('linear-usdt:BTCUSDT')).toBe('BTC/USDT:USDT');
    expect(tradingInstrumentOf('LINEAR-USDT:ETHUSDT')).toBe('ETH/USDT:USDT');
    expect(tradingInstrumentOf('linear-usdt:BTC/USDT:USDT')).toBe('BTC/USDT:USDT');
  });

  it('反向永续：ccxt 形式 BASE/USD:SETTLE', () => {
    expect(tradingInstrumentOf('BTCUSD_PERP')).toBe('BTC/USD:BTC');
    expect(tradingInstrumentOf('ETHUSD_261225')).toBe('ETH/USD:ETH-261225');
    expect(tradingInstrumentOf('btcusd_perp')).toBe('BTC/USD:BTC');
  });

  it('已经是交易面写法时原样返回', () => {
    expect(tradingInstrumentOf('BTC/USDT')).toBe('BTC/USDT');
    expect(tradingInstrumentOf('BTC/USD:BTC')).toBe('BTC/USD:BTC');
  });

  it('认不出 base/quote 时 undefined，不猜计价币', () => {
    expect(tradingInstrumentOf('')).toBeUndefined();
    expect(tradingInstrumentOf('FOOBAR')).toBeUndefined();
  });
});

describe('binanceCoinmSymbol / binanceCoinmInstrument', () => {
  it('ccxt 写法 ↔ DAPI 符号', () => {
    expect(binanceCoinmSymbol('BTC/USD:BTC')).toBe('BTCUSD_PERP');
    expect(binanceCoinmSymbol('BTC/USD:BTC-250328')).toBe('BTCUSD_250328');
    expect(binanceCoinmSymbol('BTCUSD_PERP')).toBe('BTCUSD_PERP');
    expect(binanceCoinmSymbol('BINANCE:BTCUSD_PERP')).toBe('BTCUSD_PERP');
    expect(binanceCoinmInstrument('BTCUSD_PERP')).toBe('BTC/USD:BTC');
    expect(binanceCoinmInstrument('BTCUSD_250328')).toBe('BTC/USD:BTC-250328');
  });

  it('认不出的符号不编造 base/quote', () => {
    expect(binanceCoinmInstrument('WEIRD')).toBe('WEIRD');
    expect(binanceCoinmSymbol('')).toBe('');
  });
});

describe('marketOfSeries', () => {
  /*
   * 结构化 family/contract 是调用方对「这次读哪个市场」的声明，ticker 形状不能顶掉
   * 它：现货与 USDⓈ-M 用同一个 `BTCUSDT`，按形状只会永远读成现货。
   */
  it('结构化 family/contract 优先于 ticker 形状', () => {
    expect(marketOfSeries({ family: 'perp', contract: { margin: 'linear' }, symbol: 'BTCUSDT' }))
      .toBe(LINEAR_MARKET);
    expect(marketOfSeries({ family: 'perp', contract: { margin: 'inverse' }, symbol: 'BTCUSDT' }))
      .toBe(INVERSE_MARKET);
    expect(marketOfSeries({ family: 'spot', symbol: 'BTCUSDT' })).toBe(SPOT_MARKET);
  });

  it('ticker 里的显式市场键最优先', () => {
    expect(marketOfSeries({ family: 'spot', symbol: 'linear-usdt:BTCUSDT' })).toBe(LINEAR_MARKET);
    expect(marketOfSeries({ family: 'spot', symbol: 'inverse-btc:BTC/USD:BTC' })).toBe(INVERSE_MARKET);
  });

  it('旧写法（无市场键、family 缺省 spot）才按形状兜底', () => {
    expect(marketOfSeries({ family: 'spot', symbol: 'BTCUSD_PERP' })).toBe(INVERSE_MARKET);
    expect(marketOfSeries({ family: 'spot', symbol: 'BTC/USD:BTC' })).toBe(INVERSE_MARKET);
    expect(marketOfSeries({ family: 'spot', symbol: 'BTC/USDT:USDT' })).toBe(LINEAR_MARKET);
  });
});
