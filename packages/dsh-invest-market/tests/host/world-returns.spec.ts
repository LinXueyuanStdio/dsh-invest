import { expect, it, vi } from 'vitest';
import type { InvestReadsService } from 'dsh-invest';
import { returnsDataset } from '../../src/host/world-returns.ts';
import { GLOBAL_SCENES, GLOBAL } from '../../src/shared/global-scenes.ts';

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
