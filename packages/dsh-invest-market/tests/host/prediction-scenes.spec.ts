import { expect, it } from 'vitest';
import { PREDICTION_SCENES } from '../../src/shared/prediction-scenes.ts';

it('按市场校验概率和代币价格，空页合法，坏行、重复结果和无效日期拒绝', () => {
  const quote = { ticker: 'x', label: 'Yes', price: 0 };
  const row = { id: '1', question: 'Will it rain?', outcomes: [quote] };
  for (const scene of PREDICTION_SCENES) {
    const check = (patch: object) => scene.validate({ rows: [{ ...row, ...patch }] });
    expect(scene.validate({ rows: [] })).toBe(true);
    expect(check({})).toBe(true);
    expect(check({ topics: ['sports'] })).toBe(true);
    expect(check({ topics: ['sports', 2] })).not.toBe(true);
    expect(check({ endsAt: Infinity })).not.toBe(true);
    expect(check({ outcomes: [] })).not.toBe(true);
    expect(check({ outcomes: [quote, quote] })).not.toBe(true);
    expect(check({ outcomes: [{ ...quote, price: 1.5 }] }) === true).toBe(scene.id.endsWith('fortytwo'));
  }
});
