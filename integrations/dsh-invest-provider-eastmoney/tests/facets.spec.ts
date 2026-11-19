/** venue:请求 URL、列序、时间口径与"不在覆盖内"的判定。 */

import { describe, expect, it, vi } from 'vitest';
import type { FetchJson } from 'dsh-invest';
import {
  eastmoneyAccepts,
  eastmoneyCatalogFacet,
  eastmoneyHistoryFacet,
  eastmoneyMarkets,
  parseEastmoneyKline,
} from '../src/host/facets.ts';
import { eastmoneySymbolOf } from '../src/host/symbol.ts';
import { VENUES } from '../src/shared/descriptor.ts';

const KLINE = {
  rc: 0,
  data: {
    code: '510050',
    market: 1,
    name: '上证50ETF华夏',
    klines: [
      '2026-10-29,2.8600,2.8630,2.8700,2.8500,111,222.5',
      '2026-10-30,2.8630,2.8800,2.8850,2.8600,333,444.5',
    ],
  },
};

describe('venues', () => {
  it('交易所 × 品种 = 一个 venue', () => {
    expect(VENUES.map((v) => [v.id, v.exchange, v.market, v.marketType])).toEqual([
      ['eastmoney.sh.etf', 'sh', 1, 'etf'],
      ['eastmoney.sh.stock', 'sh', 1, 'stock'],
      ['eastmoney.sz.etf', 'sz', 0, 'etf'],
      ['eastmoney.sz.stock', 'sz', 0, 'stock'],
      ['eastmoney.bj.stock', 'bj', 0, 'stock'],
    ]);
  });
});

describe('symbol', () => {
  it('venue 决定 secid 市场号，品种决定代码段', () => {
    expect(eastmoneySymbolOf('eastmoney.sh.stock', '600519')).toEqual({ code: '600519', market: 1 });
    expect(eastmoneySymbolOf('eastmoney.sh.etf', '510050')).toEqual({ code: '510050', market: 1 });
    expect(eastmoneySymbolOf('eastmoney.sz.stock', '301348')).toEqual({ code: '301348', market: 0 });
    expect(eastmoneySymbolOf('eastmoney.sz.etf', '159915')).toEqual({ code: '159915', market: 0 });
    expect(eastmoneySymbolOf('eastmoney.bj.stock', '830799')).toEqual({ code: '830799', market: 0 });
  });

  it('错配品种拒绝', () => {
    expect(eastmoneySymbolOf('eastmoney.sh.etf', '600519')).toBeUndefined();
    expect(eastmoneySymbolOf('eastmoney.sh.stock', '510050')).toBeUndefined();
    expect(eastmoneySymbolOf('eastmoney.sz.etf', '301348')).toBeUndefined();
    expect(eastmoneySymbolOf('eastmoney.bj.stock', '301348')).toBeUndefined();
    expect(eastmoneySymbolOf('eastmoney.xx', '600519')).toBeUndefined();
  });

  it('显式前缀必须与市场一致', () => {
    expect(eastmoneySymbolOf('eastmoney.sh.stock', 'sh600519')).toEqual({ code: '600519', market: 1 });
    expect(eastmoneySymbolOf('eastmoney.sz.etf', 'SZ159915')).toEqual({ code: '159915', market: 0 });
    expect(eastmoneySymbolOf('eastmoney.sh.stock', 'sz600519')).toBeUndefined();
    expect(eastmoneySymbolOf('eastmoney.sz.stock', 'sh600519')).toBeUndefined();
  });
});

describe('交易时钟', () => {
  it('声明 A 股连续竞价（午休两段）', () => {
    expect(eastmoneyMarkets('eastmoney.sh.etf')[0]!.clock).toMatchObject({
      timezone: 'Asia/Shanghai',
      sessions: [
        { open: '09:30', close: '11:30' },
        { open: '13:00', close: '15:00' },
      ],
    });
    expect(eastmoneyMarkets('eastmoney.sh.etf')[0]!.clock?.holidays).toContain('2026-10-01');
  });
});
