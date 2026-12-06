import { describe, expect, it } from 'vitest';
import { instrumentQueryOf } from '../../../src/host/invest/http-input.ts';

describe('instrumentQueryOf', () => {
  it('结构化字段优先，市场键可缺省', () => {
    expect(instrumentQueryOf(new URLSearchParams('venue=Tencent&ticker=600519&market=stock')))
      .toEqual({ venue: 'Tencent', ticker: '600519', market: 'stock' });
    expect(instrumentQueryOf(new URLSearchParams('venue=Tencent&ticker=600519')))
      .toEqual({ venue: 'Tencent', ticker: '600519' });
  });

  it('只给 instrument 时在边界拆一次', () => {
    expect(instrumentQueryOf(new URLSearchParams('instrument=tencent%3Astock%3A600519')))
      .toEqual({ venue: 'tencent', market: 'stock', ticker: '600519' });
  });

  it('缺 venue 或 ticker 时 undefined', () => {
    expect(instrumentQueryOf(new URLSearchParams('ticker=600519'))).toBeUndefined();
    expect(instrumentQueryOf(new URLSearchParams('venue=tencent'))).toBeUndefined();
    expect(instrumentQueryOf(new URLSearchParams('instrument=600519'))).toBeUndefined();
  });
});
