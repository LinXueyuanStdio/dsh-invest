import { describe, expect, it } from 'vitest';
import {
  lastProbabilityOf,
  predictionGroupOf,
  tickerOfChartSymbol,
} from '../../../src/client/chart/prediction-view.ts';

const rows = [
  { ticker: '561974.0', description: 'Will Vance win? · Yes', type: 'prediction' },
  { ticker: '561974.1', description: 'Will Vance win? · No', type: 'prediction' },
  { ticker: '999.0', description: 'Another market? · Yes', type: 'prediction' },
];

describe('predictionGroupOf', () => {
  it('只聚合同一 question 的 outcome，选中项置顶', () => {
    const group = predictionGroupOf('POLYMARKET:561974.1', rows);
    expect(group?.question).toBe('Will Vance win?');
    expect(group?.outcomes.map((outcome) => [outcome.ticker, outcome.label, outcome.selected])).toEqual([
      ['561974.1', 'No', true],
      ['561974.0', 'Yes', false],
    ]);
  });

  it('选中行不在目录里时返回 undefined', () => {
    expect(predictionGroupOf('POLYMARKET:404.0', rows)).toBeUndefined();
  });

  it('没有 question 分隔符的目录行不参与分组', () => {
    expect(predictionGroupOf('POLYMARKET:1.0', [
      { ticker: '1.0', description: 'BTCUSDT', type: 'prediction' },
    ])).toBeUndefined();
  });

  it('去重同一 ticker', () => {
    const group = predictionGroupOf('561974.0', [...rows, rows[0]!]);
    expect(group?.outcomes).toHaveLength(2);
  });
});

describe('tickerOfChartSymbol', () => {
  it('去掉 provider 前缀', () => {
    expect(tickerOfChartSymbol('POLYMARKET:561974.1')).toBe('561974.1');
    expect(tickerOfChartSymbol('561974.1')).toBe('561974.1');
  });
});

describe('lastProbabilityOf', () => {
  it('取最后一根 finite close', () => {
    expect(lastProbabilityOf([{ close: 0.4 }, { close: 0.6 }])).toBe(0.6);
    expect(lastProbabilityOf([])).toBeUndefined();
    expect(lastProbabilityOf([{ close: Number.NaN }])).toBeUndefined();
  });
});
