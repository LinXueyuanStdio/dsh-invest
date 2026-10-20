/**
 * 静态过滤条件:只允许受限表达式,不能执行模型给的任意 JS。
 */
import { describe, expect, it } from 'vitest';
import { compileFilter, filterCandidates, FilterError } from '../../src/host/filter.ts';

const rows = [
  { code: 'BTCUSDT', name: 'BTC', price: 80_000, pct: 2.5, amount: 1e8 },
  { code: 'ETHUSDT', name: 'ETH', price: 2_400, pct: -1, amount: 2e7 },
  { code: 'SOLUSDT', name: 'SOL', price: 100, pct: 5, amount: 6e7 },
];

describe('静态过滤条件', () => {
  it('比较、逻辑与优先级', () => {
    expect(filterCandidates('pct > 2 && amount > 50000000', rows).map((one) => one.code))
      .toEqual(['BTCUSDT', 'SOLUSDT']);
    expect(filterCandidates('pct < 0 || price > 10000', rows).map((one) => one.code))
      .toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(filterCandidates('(pct > 0 && amount > 50000000) || code == "ETHUSDT"', rows)
      .map((one) => one.code)).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']);
  });

  it('字符串、否定、括号', () => {
    expect(filterCandidates('code == "BTCUSDT"', rows)).toHaveLength(1);
    expect(filterCandidates('!(pct > 0)', rows).map((one) => one.code)).toEqual(['ETHUSDT']);
    expect(filterCandidates('name != "BTC"', rows)).toHaveLength(2);
  });

  it('拒绝函数、属性访问、赋值与未知字段', () => {
    for (const code of ['Math.max(pct) > 1', 'candidate.price > 1', 'pct = 1', 'volume > 1', 'pct >']) {
      expect(() => compileFilter(code)).toThrow(FilterError);
    }
  });

  it('空条件/超长条件拒绝', () => {
    expect(() => compileFilter('  ')).toThrow(/不能为空/);
    expect(() => compileFilter(`pct > ${'1'.repeat(600)}`)).toThrow(/500/);
  });
});
