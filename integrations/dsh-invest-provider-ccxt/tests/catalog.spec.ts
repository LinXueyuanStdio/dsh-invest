import { describe, expect, it } from 'vitest';
import { catalogSources, CURATED_IDS, NATIVE_VENUE_IDS } from '../src/shared/catalog.ts';
import { SOURCES } from '../src/shared/descriptor.ts';

/**
 * 声明面只收数组;这里刻意绕过它,把发现器可能给的任意形状喂进运行时守卫。
 */
function input(value: unknown): readonly unknown[] {
  return value as readonly unknown[];
}

describe('catalogSources', () => {
  it('curated 与原生 Binance id 被过滤,其余保留', () => {
    const sources = catalogSources([
      ...CURATED_IDS, ...NATIVE_VENUE_IDS, 'binanceus', 'coinbaseexchange', 'gate',
    ]);
    expect(sources.map((source) => source.id)).toEqual([
      'binanceus', 'coinbaseexchange', 'gate',
    ]);
  });

  it('原生 id 表覆盖 binance/binanceusdm/binancecoinm，但不误伤 binanceus', () => {
    expect(NATIVE_VENUE_IDS).toEqual(['binance', 'binanceusdm', 'binancecoinm']);
    expect(catalogSources(['binanceus']).map((source) => source.id)).toEqual(['binanceus']);
  });

  it('大小写与空白归一,并按首次出现去重', () => {
    expect(catalogSources(['Gate', ' gate ', 'mexc'])).toEqual([
      { id: 'gate', label: 'gate', description: 'gate public data (ccxt)', order: 100, market: 'any' },
      { id: 'mexc', label: 'mexc', description: 'mexc public data (ccxt)', order: 101, market: 'any' },
    ]);
  });

  it('非字符串元素被忽略,不抛也不占名次', () => {
    const sources = catalogSources([null, 42, {}, [], true, undefined, 'gate', 42]);
    expect(sources).toEqual([
      { id: 'gate', label: 'gate', description: 'gate public data (ccxt)', order: 100, market: 'any' },
    ]);
  });

  it('order 从 100 起按结果下标递增,被过滤的 id 不占位', () => {
    // okx 被丢掉,但它不消耗下标:mexc 仍是 101。
    const sources = catalogSources(['gate', 'okx', 'mexc', 'kraken', 'kucoin']);
    expect(sources.map((source) => [source.id, source.order])).toEqual([
      ['gate', 100],
      ['mexc', 101],
      ['kucoin', 102],
    ]);
    expect(sources.every((source) => source.label === source.id)).toBe(true);
    expect(sources.every((source) => source.description === `${source.id} public data (ccxt)`)).toBe(true);
  });

  it('输入不是数组时返回空数组,不抛', () => {
    expect(catalogSources(input(undefined))).toEqual([]);
    expect(catalogSources(input({}))).toEqual([]);
    expect(catalogSources(input(null))).toEqual([]);
    expect(catalogSources(input('gate'))).toEqual([]);
  });

  it('不修改入参,重复调用得到同一结果', () => {
    const ids = [' Gate ', 'gate', 'mexc'];
    const copy = [...ids];
    const first = catalogSources(ids);
    expect(ids).toEqual(copy);
    expect(catalogSources(ids)).toEqual(first);
  });
});

describe('CURATED_IDS', () => {
  it('与 descriptor 的 SOURCES id 一致', () => {
    expect(CURATED_IDS).toEqual(SOURCES.map((source) => source.id));
    expect(CURATED_IDS).toEqual(['coinbase', 'hyperliquid', 'okx', 'bybit', 'kraken']);
  });
});

describe('能力元数据', () => {
  it('ccxt timeframes 折成 Vela 写法,未知档位丢弃', () => {
    const [source] = catalogSources([{
      id: 'gate',
      timeframes: ['1m', '5m', '1h', '4h', '1d', '1w', '1M', '7m'],
      hasFetchOHLCV: true,
    }]);
    expect(source?.timeframes).toEqual(['1', '5', '60', '240', 'D', 'W', 'M']);
  });

  it('has.fetchOHLCV=false 仍注册,但周期表为空(取数会被明确拒绝)', () => {
    const [source] = catalogSources([{ id: 'no-ohlcv', timeframes: ['1h'], hasFetchOHLCV: false }]);
    expect(source?.id).toBe('no-ohlcv');
    expect(source?.timeframes).toEqual([]);
  });

  it('只给 id 时不带 timeframes 字段(交给 venue 的全集)', () => {
    const [source] = catalogSources(['gate']);
    expect(source).not.toHaveProperty('timeframes');
  });

  it('能力对象缺字段/类型不对时不抛', () => {
    expect(catalogSources([{ id: 'gate', timeframes: 'nope', hasFetchOHLCV: 'yes' }]))
      .toEqual([{ id: 'gate', label: 'gate', description: 'gate public data (ccxt)', order: 100, market: 'any' }]);
    expect(catalogSources([{ timeframes: ['1h'] }])).toEqual([]);
    expect(catalogSources([{ id: 42 }])).toEqual([]);
  });
});
