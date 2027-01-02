import { expect, it, vi } from 'vitest';
import { cnindexDatasetProviders } from '../src/host/datasets.ts';
import { percentile, valuationOf } from '../src/host/valuation.ts';

const dates = Array.from({ length: 2400 }, (_, i) =>
  new Date(Date.UTC(2026,11,31) - i * 86400000).toISOString().slice(0, 10).replaceAll('-', ''));
const name = { indexName: '沪深300', indexNameEn: 'CSI 300' };
const history = dates.map((tradeDate, i) => ({ ...name, tradeDate, peg: i % 2 ? 20 : 10 }));
const board = { tradeDate: '20261231', indexValuations: [
  { ...name, tradeDate: '20261231', peg: 10, pe: 11, pb: 1.2, dp: 2 },
] };

it('只取当前指数的交易日，按同口径滚动 PE 计算分位，休市和窗外点不参与', async () => {
  const curve = [...history, { ...name, tradeDate: '20170103', peg: 10 }];
  const load = vi.fn().mockResolvedValueOnce(board).mockResolvedValueOnce(['20161231', ...dates]).mockResolvedValueOnce(curve);
  expect(await valuationOf('000300', load)).toEqual({
    market: 'cn', index: '000300', asOf: '2026-12-31', peTotal: 11, peTtm: 10,
    pb: 1.2, dividendYieldTotalPercent: 2, peTtmPercentile10y: 50,
  });
  expect(await valuationOf('000001', async () => board)).toBeUndefined();
});

it('跳过缺失、重复、陈旧或错配的曲线，保留能核对的当期快照', async () => {
  for (const rows of [history.slice(1), [...history, history[4]], [], null,
    [{ ...history[0], peg: 9 }, ...history.slice(1)]]) {
    expect(percentile('000300', '20261231', 10, dates, rows)).toBeUndefined();
  }
  const load = vi.fn().mockResolvedValueOnce(board).mockResolvedValueOnce([]);
  const row = await valuationOf('000300', load);
  expect(row?.pb).toBe(1.2);
  expect(row?.peTtmPercentile10y).toBeUndefined();
});

it('估值日报被限流时不继续请求序列或 Excel', async () => {
  const provider = cnindexDatasetProviders().find(p => p.id === 'cnindex:index-valuation')!;
  const fetchJson = vi.fn().mockResolvedValue({ status: 429 });
  await expect(provider.read({ port: { fetchJson }, params: { index: '000300', percentiles: true },
    signal: new AbortController().signal })).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(1);
});
