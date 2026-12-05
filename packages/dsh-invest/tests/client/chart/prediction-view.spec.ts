import { describe, expect, it } from 'vitest';
import {
  lastProbabilityOf,
  predictionGroupOf,
  probabilityText,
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
    expect(tickerOfChartSymbol('polymarket:prediction:559652')).toBe('559652');
    expect(tickerOfChartSymbol('561974.1')).toBe('561974.1');
    expect(tickerOfChartSymbol('ccxt:binance:BTC/USDT:USDT', ['binance'])).toBe('BTC/USDT:USDT');
  });
});

describe('lastProbabilityOf', () => {
  it('取最后一根 finite close', () => {
    expect(lastProbabilityOf([{ close: 0.4 }, { close: 0.6 }])).toBe(0.6);
    expect(lastProbabilityOf([])).toBeUndefined();
    expect(lastProbabilityOf([{ close: Number.NaN }])).toBeUndefined();
  });
});

describe('predictionGroupOf：/events 多 outcome', () => {
  it('按 eventId 聚合候选市场，每个市场只取 Yes', () => {
    const rows = [
      { ticker: 'a', description: 'Candidate A? · Yes', type: 'prediction', eventId: 'e1', eventTitle: 'Who wins?', outcomeIndex: 0 },
      { ticker: 'a.1', description: 'Candidate A? · No', type: 'prediction', eventId: 'e1', eventTitle: 'Who wins?', outcomeIndex: 1 },
      { ticker: 'b', description: 'Candidate B? · Yes', type: 'prediction', eventId: 'e1', eventTitle: 'Who wins?', outcomeIndex: 0 },
      { ticker: 'b.1', description: 'Candidate B? · No', type: 'prediction', eventId: 'e1', eventTitle: 'Who wins?', outcomeIndex: 1 },
      { ticker: 'c', description: 'Candidate C? · Yes', type: 'prediction', eventId: 'e1', eventTitle: 'Who wins?', outcomeIndex: 0 },
    ];
    const group = predictionGroupOf('POLYMARKET:a', rows);
    expect(group?.question).toBe('Who wins?');
    expect(group?.outcomes.map((one) => one.ticker)).toEqual(['a', 'b', 'c']);
    expect(group?.outcomes[0]?.selected).toBe(true);
  });

  it('多市场事件用候选人名做 label，而不是整句问题', () => {
    const rows = [
      { ticker: 'a', description: 'Will Gavin Newsom win the 2028 Democratic presidential nomination? · Yes', type: 'prediction', eventId: 'e1', eventTitle: 'Democratic Presidential Nominee 2028', outcomeIndex: 0 },
      { ticker: 'b', description: 'Will Pete Buttigieg win the 2028 Democratic presidential nomination? · Yes', type: 'prediction', eventId: 'e1', eventTitle: 'Democratic Presidential Nominee 2028', outcomeIndex: 0 },
    ];
    const group = predictionGroupOf('POLYMARKET:a', rows);
    expect(group?.outcomes.map((one) => one.label)).toEqual(['Gavin Newsom', 'Pete Buttigieg']);
  });

  it('选中的 No 仍保留，不被 Yes 过滤掉', () => {
    const rows = [
      { ticker: 'a', description: 'Candidate A? · Yes', type: 'prediction', eventId: 'e1', eventTitle: 'Who wins?', outcomeIndex: 0 },
      { ticker: 'a.1', description: 'Candidate A? · No', type: 'prediction', eventId: 'e1', eventTitle: 'Who wins?', outcomeIndex: 1 },
      { ticker: 'b', description: 'Candidate B? · Yes', type: 'prediction', eventId: 'e1', eventTitle: 'Who wins?', outcomeIndex: 0 },
    ];
    const group = predictionGroupOf('POLYMARKET:a.1', rows);
    expect(group?.outcomes.map((one) => one.ticker)).toEqual(['a.1', 'a', 'b']);
    expect(group?.outcomes[0]?.selected).toBe(true);
  });
});

describe('probabilityText', () => {
  it('0–1 折成百分比；小概率保留一位小数', () => {
    expect(probabilityText(0.68)).toBe('68%');
    expect(probabilityText(0.005)).toBe('0.5%');
    expect(probabilityText(0)).toBe('0.0%');
    expect(probabilityText(undefined)).toBe('—');
    expect(probabilityText(Number.NaN)).toBe('—');
  });
});
