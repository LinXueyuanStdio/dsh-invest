import { expect, it } from 'vitest';
import { PREDICTION_SCENES, TAKER_FLOW_SCENE } from '../../src/shared/prediction-scenes.ts';

it('按市场校验概率和代币价格，空页合法，坏行、重复结果和无效日期拒绝', () => {
  const quote = { ticker: 'x', label: 'Yes', price: 0 };
  const row = { id: '1', question: 'Will it rain?', outcomes: [quote] };
  for (const scene of PREDICTION_SCENES) {
    const check = (patch: object) => scene.validate({ rows: [{ ...row, ...patch }] });
    expect(scene.validate({ rows: [] })).toBe(true);
    expect(scene.validate({ rows: [], nextCursor: 'after' })).toBe(true);
    for (const nextCursor of ['', 123, 'a'.repeat(1025)]) {
      expect(scene.validate({ rows: [], nextCursor })).not.toBe(true);
    }
    expect(check({})).toBe(true);
    expect(check({ topics: ['sports'] })).toBe(true);
    expect(check({ topics: ['sports', 2] })).not.toBe(true);
    expect(check({ endsAt: Infinity })).not.toBe(true);
    expect(check({ outcomes: [] })).not.toBe(true);
    expect(check({ outcomes: [quote, quote] })).not.toBe(true);
    expect(check({ outcomes: [{ ...quote, price: 1.5 }] }) === true).toBe(scene.id.endsWith('fortytwo'));
  }
});

it('主动成交区分空样本、单边成交和非法窗口', () => {
  const sample = { count: 500, buy: 10, sell: 0, start: 1000, end: 2000 };
  const check = (data: unknown) => TAKER_FLOW_SCENE.validate(data);
  expect(check({ count: 0 })).toBe(true);
  expect(check(sample)).toBe(true);
  for (const patch of [{ end: 999 }, { buy: -1 }, { count: 501 }, { count: 0 }, { sell: null }]) {
    expect(check({ ...sample, ...patch })).not.toBe(true);
  }
});
