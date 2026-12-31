import { expect, it } from 'vitest';
import { momentum, relativePrices } from '../../src/client/signal-model.ts';

it('14 个涨跌值组成一期，平盘中性，上涨幅度按绝对变动加权', () => {
  const line = Array.from({ length: 15 }, (_, i) => ({ date: String(i), close: 20 }));
  expect(momentum(line.slice(1))).toEqual([]);
  expect(momentum(line)).toEqual([{ date: '14', value: 50, compare: 20 }]);
  line[1]!.close = 23;
  line[14]!.close = 24;
  expect(momentum(line)[0]?.value).toBe(70);
});

it('国债和上证按首个共同交易日对齐，指数缺失日不补点', () => {
  const points = [50, 100, 150, 200].map((close, i) => ({ date: String(i), close }));
  expect(relativePrices(points, [])).toEqual([]);
  expect(relativePrices(points, [{ date: '1', close: 120 }, { date: '3', close: 90 }])).toEqual([
    { date: '1', value: 0, compare: 0 }, { date: '2', value: 50, compare: null }, { date: '3', value: 100, compare: -25 },
  ]);
});
