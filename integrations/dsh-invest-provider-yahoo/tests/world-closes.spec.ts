import { expect, it, vi } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { worldCloses } from '../src/host/world-closes.ts';

const series = (symbol: string, close: unknown[]) => ({
  symbol, response: [{
    meta: { symbol, gmtoffset: 28800 },
    timestamp: ['2025-12-31', '2026-02-04', '2026-02-27', '2026-03-05', '2026-03-06'].map(day =>
      Date.parse(day + 'T00:00:00+08:00') / 1000),
    indicators: { quote: [{ close }] },
  }],
});
const read = (fetchJson: unknown) => worldCloses.read({ port: { fetchJson } } as DatasetReadContext);

it('交易地日期去空值，排除错配代码和只有单点的序列', async () => {
  const result = [series('^HSI', [20, 50, 80, null, 100]), series('^N225', [20]),
    series('^GDAXI', [10, null, null, 25, 50]), series('OTHER', [1, 2])];
  const fetchJson = vi.fn().mockResolvedValueOnce({ status: 200, body: { spark: { result } } })
    .mockResolvedValueOnce({ status: 503 });
  expect(await read(fetchJson)).toEqual({ rows: [
    { id: 'hsi', closes: [['2025-12-31',20], ['2026-02-04',50], ['2026-02-27',80], ['2026-03-06',100]] },
    { id: 'dax', closes: [['2025-12-31',10], ['2026-03-05',25], ['2026-03-06',50]] },
  ] });
  expect(fetchJson).toHaveBeenCalledTimes(2);
});

it('Yahoo 限流时停止后续批次', async () => {
  const fetchJson = vi.fn().mockResolvedValue({ status: 429 });
  await expect(read(fetchJson)).rejects.toThrow('429');
  expect(fetchJson).toHaveBeenCalledTimes(1);
});
