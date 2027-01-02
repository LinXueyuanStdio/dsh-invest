import { expect, it } from 'vitest';
import { intradayMomentum, momentum, relativePrices } from '../../src/client/signal-model.ts';

it('14 个涨跌值组成一期，平盘中性，上涨幅度按绝对变动加权', () => {
  const line = Array.from({ length: 15 }, (_, i) => ({ date: String(i), close: 20 }));
  expect(momentum(line.slice(1))).toEqual([]);
  expect(momentum(line)).toEqual([{ date: '14', value: 50, compare: 20 }]);
  line[1]!.close = 23;
  line[14]!.close = 24;
  expect(momentum(line)[0]?.value).toBe(70);
});

it('分时温度固定前 14 个完整收盘值，忽略当日和未来日线', () => {
  const prior = Array.from({ length: 14 }, (_, i) => ({ date: '2026-01-' + (10 + i), close: 20 }));
  const minutes = [{ date: '2026-01-24 09:31', value: 22 }, { date: '2026-01-24 09:32', value: 19 }];
  expect(intradayMomentum(prior.slice(1), minutes)).toEqual([]);
  expect(intradayMomentum([...prior, { date: '2026-01-24', close: 100 }], minutes)).toEqual([
    { date: minutes[0]!.date, value: 100, compare: 22 }, { date: minutes[1]!.date, value: 0, compare: 19 },
  ]);
});

it('国债和上证按首个共同交易日对齐，指数缺失日不补点', () => {
  const points = [50, 100, 150, 200].map((close, i) => ({ date: String(i), close }));
  expect(relativePrices(points, [])).toEqual([]);
  expect(relativePrices(points, [{ date: '1', close: 120 }, { date: '3', close: 90 }])).toEqual([
    { date: '1', value: 0, compare: 0 }, { date: '2', value: 50, compare: null }, { date: '3', value: 100, compare: -25 },
  ]);
});
