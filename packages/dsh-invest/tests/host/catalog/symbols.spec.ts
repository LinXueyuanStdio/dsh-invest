import { describe, expect, it } from 'vitest';
import { orderSymbolSearchRows } from '../../../src/host/catalog/symbols.ts';
import type { CatalogHitRow } from '../../../src/shared/invest/catalog.ts';
import type { SymbolSearchSource } from '../../../src/shared/invest/symbol-search.ts';

function source(id: string, zh: string, order: number): SymbolSearchSource {
  return {
    id,
    label: { zh, en: zh },
    assetClass: 'equity',
    marketType: 'stock',
    order,
    venue: { marketNames: [{ zh: '港股', en: 'Hong Kong stocks' }] },
  };
}

const SOURCES: Readonly<Record<string, SymbolSearchSource>> = {
  'eastmoney.hk.stock': source('eastmoney.hk.stock', '东方财富·港股', 10),
  'futu.hk': source('futu.hk', 'Futu 港股', 20),
  'tencent.hk': source('tencent.hk', '港股', 30),
  'yahoo.hk': source('yahoo.hk', 'Yahoo 港股', 40),
  longbridge: source('longbridge', '长桥 港股/美股', 50),
};

const sourceOf = (venue: string): SymbolSearchSource | undefined => SOURCES[venue];

function hkRow(venue: string, ticker: string, cap?: number): CatalogHitRow {
  return {
    venue,
    market: 'stock',
    ticker,
    base: ticker,
    name: '腾讯控股',
    assetClass: 'equity',
    type: 'stock',
    ...(cap === undefined ? {} : { marketCap: cap }),
  };
}

describe('跨源标的搜索排序', () => {
  it('同一只港股的不同场所行按组分在一起，第一页的组里就有全部场所', () => {
    const rows = [
      hkRow('eastmoney.hk.stock', '00700', 3e12),
      hkRow('futu.hk', '00700.HK'),
      hkRow('tencent.hk', 'hk00700'),
      hkRow('yahoo.hk', '0700.HK'),
      hkRow('longbridge', '700.HK'),
      { ...hkRow('eastmoney.hk.stock', '01398', 2.7e12), name: '工商银行' },
    ];
    const ordered = orderSymbolSearchRows(rows, '', sourceOf);
    expect(ordered.map((row) => row.groupKey)).toEqual([
      'hk:700', 'hk:700', 'hk:700', 'hk:700', 'hk:700', 'hk:1398',
    ]);
    // 组内代表条目按源声明顺序：东财在首行。
    expect(ordered.slice(0, 5).map((row) => row.venue)).toEqual([
      'eastmoney.hk.stock', 'futu.hk', 'tencent.hk', 'yahoo.hk', 'longbridge',
    ]);
  });

  it('组内取全部源的最大市值排序，不会因为只有东财有市值就把别的源排掉', () => {
    const rows = [
      { ...hkRow('eastmoney.hk.stock', '00005', 1e12), name: '汇丰控股' },
      { ...hkRow('eastmoney.hk.stock', '09988', 2e12), name: '阿里巴巴-W' },
      // 长桥有更高的市值；组排序应该用它。
      { ...hkRow('longbridge', '9988.HK', 9e12), name: '阿里巴巴-W' },
    ];
    const ordered = orderSymbolSearchRows(rows, '', sourceOf);
    expect(ordered.map((row) => row.ticker)).toEqual(['09988', '9988.HK', '00005']);
    expect(ordered.map((row) => row.groupKey)).toEqual(['hk:9988', 'hk:9988', 'hk:5']);
  });

  it('非空查询按组相关度排，名称命中会把该组的各个场所一起带出来', () => {
    const rows = [
      hkRow('eastmoney.hk.stock', '00700', 3e12),
      hkRow('futu.hk', '00700.HK'),
      { ...hkRow('eastmoney.hk.stock', '00001', 2e12), name: '长和' },
    ];
    const ordered = orderSymbolSearchRows(rows, '腾讯', sourceOf);
    expect(ordered.slice(0, 2).map((row) => row.venue)).toEqual(['eastmoney.hk.stock', 'futu.hk']);
    expect(ordered.every((row) => row.groupKey !== undefined)).toBe(true);
  });
});
