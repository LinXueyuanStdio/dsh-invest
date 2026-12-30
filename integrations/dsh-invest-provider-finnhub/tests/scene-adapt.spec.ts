/**
 * Finnhub `/etf/holdings` → `instrument:etf-holdings` 的映射。
 *
 * @module tests/scene-adapt
 */

import { describe, expect, it } from 'vitest';
import { finnhubEtfHoldingsOf } from '../src/host/scene-adapt.ts';

describe('finnhubEtfHoldingsOf', () => {
  it('把 holdings 映射成 code/name/weightPercent', () => {
    expect(finnhubEtfHoldingsOf({
      symbol: 'SPY',
      holdings: [
        { symbol: 'AAPL', name: 'Apple Inc', percent: 7.12 },
        { symbol: 'MSFT', name: 'Microsoft Corp', weightPercent: '6.4' },
      ],
    })).toEqual({
      rows: [
        { code: 'AAPL', name: 'Apple Inc', weightPercent: 7.12 },
        { code: 'MSFT', name: 'Microsoft Corp', weightPercent: 6.4 },
      ],
    });
  });

  it('合法空表可展示，缺容器或整表无法映射则拒绝', () => {
    expect(finnhubEtfHoldingsOf({ holdings: [] })).toEqual({ rows: [] });
    expect(() => finnhubEtfHoldingsOf({ holdings: [{ name: '缺代码' }, { symbol: 'X', name: '' }] })).toThrow();
    expect(() => finnhubEtfHoldingsOf({})).toThrow();
  });
});
