import { expect, it } from 'vitest';
import { MARKET_SCENES } from '../../src/shared/scenes.ts';

it('沪深份额分开校验，不能错把缺失值当作零份额', () => {
  for (const suffix of ['sh', 'sz']) {
    const scene = MARKET_SCENES.find((one) => one.id === 'market:etf-shares-' + suffix);
    const row = { code: '510300', name: 'ETF', shares10k: 0 };
    const date = '2026-12-23';
    expect(scene?.validate({ date, rows: [row] })).toBe(true);
    expect(scene?.validate({ date, rows: [{ ...row, shares10k: null }] })).not.toBe(true);
    expect(scene?.validate({ date: '', rows: [row] })).not.toBe(true);
  }
  const calendar = MARKET_SCENES.find((one) => one.id === 'market:trading-calendar');
  expect(calendar?.validate({ days: [{ date: '2026-12-23', isOpen: true }] })).toBe(true);
  expect(calendar?.validate({ days: [{ date: '2026-12-23', isOpen: '0' }] })).not.toBe(true);
});
