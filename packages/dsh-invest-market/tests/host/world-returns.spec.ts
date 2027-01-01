import { expect, it, vi } from 'vitest';
import type { InvestReadsService } from 'dsh-invest';
import { analysis, returnsDataset } from '../../src/host/world-returns.ts';
import { ASSET_IDS, GLOBAL_SCENES, GLOBAL } from '../../src/shared/global-scenes.ts';

it('同一算法按当地交易日取前收、7 日、30 日和上年末基准，缺失窗口不补零', async () => {
  const dataset = async (id: string, { symbol }: { symbol?: string }) => {
    if (id === 'yahoo:world-closes') return { ok: true, data: { rows: [
      { id: 'hsi', closes: [['2025-12-31',20], ['2026-02-04',50], ['2026-02-27',80], ['2026-03-06',100]] },
      { id: 'tasi', closes: [['2026-03-06',100]] },
    ] } };
    return { ok: true, stale: symbol !== 'sh000300', data: { rows: [
      { date: '2025-12-31', close: 10 }, { date: '2026-03-05', close: 25 }, { date: '2026-03-06', close: 50 },
    ] } };
  };
  const reads = { dataset, hasDataset: () => true } as unknown as InvestReadsService;
  const result = await returnsDataset(reads, 'market').read({
    params: {}, signal: new AbortController().signal, workspace: 'test', port: { fetchJson: vi.fn() },
  });
  expect(GLOBAL_SCENES.find(s => s.id === GLOBAL.returns)!.validate(result)).toBe(true);
  expect(result).toEqual({ rows: [
    { id: 'hsi', date: '2026-03-06', price: 100, day: 25, week: 25, month: 100, ytd: 400 },
    { id: 'csi300', date: '2026-03-06', price: 50, day: 100, ytd: 400 },
  ] });
});

it('按共同收盘日对齐窗口，周末不独立计入，缺样本和零方差不补值', () => {
  const points = Array.from({ length: 91 }, (_,i) => ({
    date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0,10), price: 100 + i,
  }));
  const data = new Map<string, typeof points>(ASSET_IDS.map(id => [id, points]));
  data.set('gold', points.map(p => ({ ...p, price: 2000 })));
  data.set('btc', points.filter((_,i) => i !== 70));
  const { correlations, ratios } = analysis(data);
  expect(correlations).toHaveLength(1);
  expect(correlations[0]).toMatchObject({ start: points[59]!.date, days: 30 });
  expect(correlations[0]!.matrix[0]![5]).toBeCloseTo(1);
  expect(correlations[0]!.matrix[0]![2]).toBeNull();
  expect(ratios.map(r => r.id)).toEqual(['goldOil']);
  data.set('btc', points);
  data.set('copper', points.slice(-2).map(p => ({ ...p, price: 4 })));
  data.set('silver', points.slice(-3,-1).map(p => ({ ...p, price: 20 })));
  const result = analysis(data);
  expect(result.correlations.map(r => r.days)).toEqual([30,90]);
  expect(result.ratios).toContainEqual({ id: 'copperGold', values: [2,2], date: points[90]!.date });
  expect(result.ratios).toContainEqual({ id: 'goldSilver', values: [100,100], date: points[89]!.date });
});
