import { describe, expect, it } from 'vitest';
import { timeframeOfVela, velaTimeframe } from '../../../src/shared/invest/timeframe.ts';

describe('velaTimeframe', () => {
  it('分钟用数字，日/周/月用大写字母', () => {
    expect(velaTimeframe('1m')).toBe('1');
    expect(velaTimeframe('1h')).toBe('60');
    expect(velaTimeframe('1d')).toBe('D');
    expect(velaTimeframe('1w')).toBe('W');
    expect(velaTimeframe('1M')).toBe('M');
  });
  it('Vela 认得秒、tick 与任意分钟；不认季/年', () => {
    expect(velaTimeframe('1s')).toBe('1s');
    expect(velaTimeframe('90m')).toBe('90');
    expect(velaTimeframe('3m')).toBe('3');
    expect(velaTimeframe('tick')).toBe('1t');
    expect(velaTimeframe('5t')).toBe('5t');
    expect(velaTimeframe('1q')).toBeUndefined();
    expect(velaTimeframe('1y')).toBeUndefined();
  });
});

describe('timeframeOfVela', () => {
  it('是 velaTimeframe 的反函数（在支持的子集上）', () => {
    for (const tf of ['1m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'] as const) {
      expect(timeframeOfVela(velaTimeframe(tf)!)).toBe(tf);
    }
  });
  it('Vela 的 240（4h）有契约层写法，双向可译', () => {
    expect(velaTimeframe('4h')).toBe('240');
    expect(timeframeOfVela('240')).toBe('4h');
  });
  it('ccxt 的 2h/6h/8h/12h 双向可译', () => {
    for (const [tf, vela] of [['2h', '120'], ['6h', '360'], ['8h', '480'], ['12h', '720']] as const) {
      expect(velaTimeframe(tf)).toBe(vela);
      expect(timeframeOfVela(vela)).toBe(tf);
    }
  });
  it('Vela 的裸数字、日/周/月与任意单位都能折回契约写法', () => {
    expect(timeframeOfVela('60')).toBe('1h');
    expect(timeframeOfVela('90')).toBe('90m');
    expect(timeframeOfVela('10s')).toBe('10s');
    expect(timeframeOfVela('1D')).toBe('1d');
    expect(timeframeOfVela('2D')).toBe('2d');
    expect(timeframeOfVela('12M')).toBe('12M');
    expect(timeframeOfVela('5t')).toBe('5t');
  });
  it('大小写敏感：D 与 d 不是一回事', () => {
    expect(timeframeOfVela('D')).toBe('1d');
    expect(timeframeOfVela('d')).toBeUndefined();
  });
});
