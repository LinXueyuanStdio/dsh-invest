import { describe, expect, it } from 'vitest';
import { groupsOf, liveFunds, parseSnapshot, totals } from '../../src/client/etf/model.ts';

describe('ETF 看板口径', () => {
  it('份额按代码对齐，万份转亿份，零基期无变化率，深市与新基金不补历史', () => {
    const sh = { date: '2026-12-24', rows: [
      { code: '510300', name: '沪深300ETF', shares10k: 30000 },
      { code: '588000', name: '科创50ETF', shares10k: 10000 },
      { code: '518880', name: '黄金ETF', shares10k: 100 },
    ] };
    const base = { date: '2026-12-23', rows: [
      { code: '588000', name: '科创50ETF', shares10k: 0 },
      { code: '510300', name: '沪深300ETF', shares10k: 40000 },
    ] };
    const sz = { date: '2026-12-23', rows: [{ code: '159919', name: '沪深300ETF', shares10k: 25000 }] };
    const quotes = [{ code: '510300', name: '沪深300ETF', price: 4, amount: 300000000, changePct: 1 }];
    const rows = liveFunds(sh, sz, base, quotes, (key) => key);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ shares: 3, amount: 3, delta: -1, rate: -25 });
    expect(rows[1]?.rate).toBeUndefined();
    expect(rows[2]?.delta).toBeUndefined();
    expect(rows[3]?.delta).toBeUndefined();
    expect(totals(rows, 'delta')).toMatchObject({ count: 2, sum: 0, inc: 1, dec: 1 });
    expect(totals(rows, 'flow').sum).toBeUndefined();
    expect(totals(liveFunds(sh, sz, sh, [], (key) => key), 'delta').count).toBe(0);
    expect(groupsOf(rows, 'delta', false)).toMatchObject([
      { name: 'etf.theme.broad', sum: 0, count: 2, size: 3 },
      { name: 'etf.theme.resources', sum: undefined, count: 0 },
    ]);
  });

  it('保留快照区间、异动与折线缺口，拒绝重复代码和无效文件', () => {
    const fund = { code: '510300', name: '沪深300ETF', cat: '宽基市场', f1: null, f20: { flow: 0, ds: 0 } };
    const raw = {
      meta: { date: '2026-12-24' }, etfs: [fund],
      anomalies: [{ code: fund.code, type: '份额变化', detail: '连续三日' }],
      flowwin: { '1m': { dates: ['2026-12-23', '2026-12-24'], total: [null, 0], cats: { 科技: [1, 2] } } },
    };
    const snapshot = parseSnapshot(raw);
    expect(snapshot.funds[0]?.windows.f1?.flow).toBeUndefined();
    expect(snapshot.funds[0]?.windows.f20?.flow).toBe(0);
    expect(snapshot.funds[0]?.alert).toContain('连续三日');
    expect(snapshot.trends.get('1m')?.total).toEqual([null, 0]);
    expect(snapshot.trends.get('1m')?.cats.get('科技')).toEqual([1, 2]);
    expect(() => parseSnapshot({ ...raw, etfs: [fund, fund] })).toThrow();
    expect(() => parseSnapshot({})).toThrow();
  });
});
