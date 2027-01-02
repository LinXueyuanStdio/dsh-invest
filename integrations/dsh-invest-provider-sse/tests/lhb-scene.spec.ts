/**
 * `sse:dragon-tiger` → 行情页龙虎榜场景的映射。
 *
 * 交易所文本只有成交金额（万元），没有净买额，所以映射不写 `netBuy`。
 */

import { describe, expect, it } from 'vitest';
import { toLhbScene } from '../src/host/datasets.ts';

describe('toLhbScene', () => {
  it('code → ticker，万元 → 元，缺 netBuy', () => {
    const payload = toLhbScene({
      date: '2026-12-03',
      rows: [
        { code: '600212', name: '绿能慧充', reason: '日涨幅偏离值达到 7%', amountWan: 3577.92 },
        { code: 'sh600213', name: '坏代码', amountWan: 1 },
        { code: '600214', name: '缺金额', reason: '连续三个交易日' },
      ],
    });
    expect(payload.date).toBe('2026-12-03');
    expect(payload.rows).toEqual([
      { ticker: '600212', name: '绿能慧充', reason: '日涨幅偏离值达到 7%', amount: 35_779_200 },
      { ticker: '600214', name: '缺金额', reason: '连续三个交易日' },
    ]);
    expect(payload.rows[0]).not.toHaveProperty('netBuy');
  });

  it('只保留显式空榜，交易日随载荷传递', () => {
    expect(toLhbScene({ rows: [] })).toEqual({ rows: [] });
    const empty = { date: '2026-12-03', rows: [] };
    expect(toLhbScene(empty)).toEqual(empty);
  });

  it('缺列表、日期异常或非空页全部无效，交给场景换源', () => {
    for (const data of [
      null, { unrelated: true }, { rows: {} }, { date: '2026-02-30', rows: [] },
      { rows: [{ code: '600212' }, { code: '600213', name: '  ' }] },
    ]) expect(() => toLhbScene(data)).toThrow(TypeError);
  });
});
