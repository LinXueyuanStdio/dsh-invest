/**
 * 限售解禁日历场景：契约校验与候选来源顺序。
 *
 * @module dsh-invest-market/tests/host/lockup-scene
 */

import { describe, expect, it } from 'vitest';
import { LOCKUP_SCENES, SCENE_LOCKUP, validateLockup } from '../../src/shared/lockup-scene.ts';
import { MARKET_SCENES } from '../../src/shared/scenes.ts';

const VALID = {
  from: '2026-12-25',
  to: '2027-03-25',
  count: 1,
  rows: [{
    ticker: '688653', name: '康希通信', date: '2026-12-25', type: '首发原股东限售股份',
    shares: 108_068_400, ableShares: 108_068_400, marketCap: 1_261_158_263, ratioPct: 25.46,
    holders: 4, confirmed: true, batch: 1, annDate: '2026-12-01',
  }],
};

describe('market:a-share-lockup', () => {
  it('场景已注册，三家候选按东财 / 同花顺 / 新浪排', () => {
    expect(MARKET_SCENES.some((one) => one.id === SCENE_LOCKUP)).toBe(true);
    const scene = LOCKUP_SCENES[0];
    expect(scene?.id).toBe('market:a-share-lockup');
    expect(scene?.order).toEqual(['eastmoney:lockup', 'ths:lockup', 'sina:lockup']);
    expect(scene?.title.zh).toBe('行情 > A 股 > 限售解禁日历');
  });

  it('接受完整的批次载荷', () => {
    expect(validateLockup(VALID)).toBe(true);
  });

  it('可选字段缺失是合法的', () => {
    expect(validateLockup({ ...VALID, rows: [{ ticker: '688653', name: '康希通信', date: '2026-12-25' }] })).toBe(true);
  });

  it('挡掉坏窗口、坏代码与非有限数值', () => {
    expect(validateLockup({ ...VALID, from: '2026/12/25' })).not.toBe(true);
    expect(validateLockup({ ...VALID, count: '1' })).not.toBe(true);
    expect(validateLockup({ ...VALID, rows: [{ ...VALID.rows[0], ticker: '68865' }] })).not.toBe(true);
    expect(validateLockup({ ...VALID, rows: [{ ...VALID.rows[0], shares: Number.NaN }] })).not.toBe(true);
    expect(validateLockup({ ...VALID, rows: [{ ...VALID.rows[0], confirmed: 'yes' }] })).not.toBe(true);
  });
});
