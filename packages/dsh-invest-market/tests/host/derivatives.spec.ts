import { expect, it, vi } from 'vitest';
import type { InvestReadsService } from 'dsh-invest';
import { dailyDataset } from '../../src/host/derivatives.ts';
import { dailyScene, type DailyBoard } from '../../src/shared/derivatives.ts';

const date = '2026-12-31';
const base = { product: 'cu', symbol: 'cu2701', volume: 8, close: 102, prevSettle: 100, openInterest: 30 };
function report(rows: unknown[], day = date) {
  return { ok: true, data: { date: day, rows, total: rows.length } };
}

function setup(sources: Record<string, unknown>) {
  const dataset = vi.fn(async (id: string) => sources[id]);
  const reads = { hasDataset: (id: string) => id in sources, dataset } as unknown as InvestReadsService;
  const provider = dailyDataset(reads, 'market');
  const read = (kind: string, signal = new AbortController().signal) => provider.read({
    params: { kind }, signal, workspace: 'test', port: { fetchJson: vi.fn() },
  }) as Promise<DailyBoard>;
  return { read, dataset };
}

it('只合并同日的完整日报，按持仓量和成交量选合约，保留原始代码与负增仓', async () => {
  const { read } = setup({
    'shfe:futures-daily': report([base, { ...base, symbol: 'cu2702', openInterestChange: -31, volume: 9 },
      { ...base, symbol: 'cu2703', volume: 50, openInterest: 10 },
      { ...base, product: 'ag', prevSettle: 0 }, { ...base, product: 'au', volume: 0 }]),
    'cffex:futures-daily': report([base], '2026-12-30'),
    'gfex:futures-daily': { ...report([base]), stale: true },
    'ine:futures-daily': { ok: false, code: 'rate-limited' },
    'czce:futures-daily': { ok: true, data: { date, rows: [base], total: 9 } },
  });
  const board = await read('futures');
  expect(board.coverage).toEqual(['shfe']);
  expect(board.rows).toEqual([expect.objectContaining({ symbol: 'cu2702', pct: 2, change: 2, interestChange: -31 })]);
  expect(dailyScene.validate(board)).toBe(true);
  expect(dailyScene.validate({ ...board, rows: [{ ...board.rows[0], pct: NaN }] })).not.toBe(true);
});

it('广期所期权沿用最近期货交易日，按品种取样，不把股指或其他品种混入', async () => {
  const option = { ...base, symbol: 'lc2703-P-120000', product: 'lc', right: 'put', strike: 120000 };
  const { read, dataset } = setup({
    'gfex:futures-daily': report([base]),
    'gfex:option-daily': report([option, { ...option, product: 'ps' }]),
    'cffex:option-daily': report([{ ...option, symbol: 'HO2702-C-3150', product: 'HO', right: 'call', strike: 3150 }, base]),
  });
  expect((await read('commodity')).rows).toEqual([expect.objectContaining({ symbol: option.symbol, right: 'put' })]);
  expect(dataset).toHaveBeenCalledWith('gfex:option-daily', { date }, expect.objectContaining({ workspace: 'test' }));
  expect((await read('index')).rows.map(r => r.symbol)).toEqual(['HO2702-C-3150']);
});

it('没有日报或读取被取消时不产生虚假空榜', async () => {
  const { read } = setup({});
  await expect(read('futures')).rejects.toThrow();
  await expect(read('index', AbortSignal.abort())).rejects.toHaveProperty('name', 'AbortError');
});
