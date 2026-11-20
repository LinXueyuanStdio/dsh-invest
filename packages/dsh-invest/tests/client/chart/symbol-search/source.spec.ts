import { describe, expect, it } from 'vitest';
import { catalogIcons, catalogRows } from '../../../../src/client/chart/symbol-search/source.ts';

const binance = { resolveSymbolIcon: (row: { ticker: string }) => `https://icons/${row.ticker}.png` };

describe('目录适配', () => {
  it('原样返回索引（provider 由 Vela 聚合时盖上）', () => {
    const rows = [{ ticker: 'BTCUSDT', provider: 'binance' }];
    expect(catalogRows({ symbols: () => rows })).toBe(rows);
  });
  it('图标按行的 provider 路由到该 provider 自己的解析器', () => {
    const iconOf = catalogIcons((name) => (name === 'binance' ? binance : undefined));
    expect(iconOf({ ticker: 'BTCUSDT', provider: 'binance' })).toBe('https://icons/BTCUSDT.png');
    expect(iconOf({ ticker: 'BTCUSDT', provider: 'unknown' })).toBeUndefined();
    expect(iconOf({ ticker: 'BTCUSDT' })).toBeUndefined();
  });
  it('没有解析器、解析器抛错都退回首字母，不把整张表弄炸', () => {
    const iconOf = catalogIcons((name) => (name === 'bad'
      ? { resolveSymbolIcon: () => { throw new Error('boom'); } }
      : {}));
    expect(iconOf({ ticker: 'X', provider: 'plain' })).toBeUndefined();
    expect(iconOf({ ticker: 'X', provider: 'bad' })).toBeUndefined();
  });
});
