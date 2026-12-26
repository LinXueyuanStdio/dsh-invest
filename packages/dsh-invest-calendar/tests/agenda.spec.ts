import { describe, expect, it } from 'vitest';
import type { InvestHostCtx, SceneDeclaration } from 'dsh-invest';
import { apply } from '../src/index.ts';
import { agenda, beijingDate, byDate, monthGrid, weekOf, weekStart } from '../src/client/agenda.ts';
import { copy } from '../src/client/copy.ts';

describe('投资日历', () => {
  it('月历从周一开始，补足整周，保留闰日与跨年周', () => {
    const grid = monthGrid('2028-02-29');
    expect(grid[0]).toBe('2028-01-31');
    expect(grid).toContain('2028-02-29');
    expect(grid.at(-1)).toBe('2028-03-05');
    expect(monthGrid('2027-02-01')).toHaveLength(28);
    expect(monthGrid('2026-11-01')).toHaveLength(42);
    expect(weekStart('2027-01-01', '2026-12-31')).toBe('2026-12-25');
    expect(weekStart('2027-01-01', '2027-01-08')).toBe('2027-01-08');
  });

  it('五种场景独立注册和撤销，拒绝无效日期、时刻与单位错误的数值', () => {
    const scenes = new Map<string, SceneDeclaration>();
    const stops: (() => void)[] = [];
    apply({
      invest: { provideScene(scene: SceneDeclaration) {
        scenes.set(scene.id, scene);
        return () => scenes.delete(scene.id);
      } },
      effect(fn: () => () => void) { stops.push(fn()); },
    } as unknown as InvestHostCtx);
    expect([...scenes.keys()].sort()).toEqual(['calendar:fund', 'calendar:hk-ipo', 'calendar:ipo', 'calendar:lockup', 'calendar:macro']);
    const stock = { name: '甲', ticker: '000001' };
    const day = '2028-02-29';
    for (const [id, good, bad] of [
      ['calendar:ipo', { ...stock, applyDate: day }, { ...stock, applyDate: day, listingDate: '2028-02-30' }],
      ['calendar:hk-ipo', { issueCode: 'HK1', name: '甲', closeDate: day }, { issueCode: 'HK1', name: '甲' }],
      ['calendar:fund', { code: '000001.OF', startDate: day, endDate: day },
        { code: '000001.OF', startDate: day, endDate: '2028-02-28' }],
      ['calendar:lockup', { ...stock, date: day, shares: 0 }, { ...stock, date: day, shares: '1万' }],
      ['calendar:macro', { date: day, event: 'CPI' }, { date: day, event: 'CPI', time: '24:00' }],
    ] as const) {
      const validate = scenes.get(id)!.validate;
      expect(validate({ rows: [good] })).toBe(true);
      expect(validate({ rows: [] })).toBe(true);
      expect(typeof validate({ rows: [bad] })).toBe('string');
    }
    stops.forEach(stop => stop());
    expect(scenes.size).toBe(0);
  });

  it('北京时间跨年，保留窗口内的中签、上市与同股不同批次，按时间排财经事件', () => {
    const now = Date.parse('2026-12-31T16:00:00Z');
    expect(beijingDate(now - 1)).toBe('2026-12-31');
    const date = beijingDate(now);
    expect(date).toBe('2027-01-01');
    const days = weekOf(date);
    const stock = { name: '甲', ticker: '600001' };
    const entries = agenda({
      ipo: { rows: [{ ...stock, applyDate: '2026-12-30', ballotDate: date, listingDate: '2027-01-07' }] },
      lockup: { rows: [{ ...stock, date, ratioPct: 0 }, { ...stock, date, ratioPct: 5 }] },
      macro: { rows: [
        { date, time: '19:00', event: 'CPI' }, { date, time: '08:00', event: 'PMI' },
        { date: '2027-01-08', event: '下周' },
      ] },
    }, copy('zh'), 'zh-CN');
    const grouped = byDate(entries, days, 'all', '');
    expect(grouped.get(date)?.map(item => item.time ?? item.label)).toEqual(['中签公布', '解禁', '解禁', '08:00', '19:00']);
    expect(grouped.get(date)?.[1]?.facts).toContain('占总股本 0%');
    expect(grouped.get('2027-01-07')?.[0]?.label).toBe('上市');
    expect(grouped.size).toBe(7);
    expect(byDate(entries, days, 'macro', ' cpi ').get(date)).toHaveLength(1);
    expect(byDate(entries, days, 'lockup', '600001').get(date)).toHaveLength(2);
  });
});
