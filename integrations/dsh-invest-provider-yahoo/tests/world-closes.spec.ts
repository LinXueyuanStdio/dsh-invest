import { expect, it, vi } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { tasiDays } from '../src/host/tasi.ts';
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
    .mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce({ status: 404 });
  expect(await read(fetchJson)).toEqual({ rows: [
    { id: 'hsi', closes: [['2025-12-31',20], ['2026-02-04',50], ['2026-02-27',80], ['2026-03-06',100]] },
    { id: 'dax', closes: [['2025-12-31',10], ['2026-03-05',25], ['2026-03-06',50]] },
  ] });
  expect(fetchJson).toHaveBeenCalledTimes(3);
});

it('Yahoo 限流时停止后续批次', async () => {
  const fetchJson = vi.fn().mockResolvedValue({ status: 429 });
  await expect(read(fetchJson)).rejects.toThrow('429');
  expect(fetchJson).toHaveBeenCalledTimes(1);
});

const hourly = {
  chart: { result: [{
    meta: { symbol: '^TASI.SR', dataGranularity: '1h', gmtoffset: 10800 },
    timestamp: ['2026-12-29T07:00Z','2026-12-29T08:00Z','2026-12-30T07:00Z','2026-12-31T07:00Z'].map(t => Date.parse(t) / 1000),
    indicators: { quote: [{ open: [10,12,null,13], high: [14,16,null,14], low: [8,11,null,12], close: [12,15,null,14] }] },
  }] },
};

it('TASI 日线缺失时按利雅得交易日合并小时 OHLC，空日不填值，排行带口径', async () => {
  const fetchJson = vi.fn().mockResolvedValue({ status: 200, body: hourly });
  expect(await tasiDays({ fetchJson })).toEqual([
    { eventTime: Date.parse('2026-12-29'), open: 10, high: 16, low: 8, close: 15 },
    { eventTime: Date.parse('2026-12-31'), open: 13, high: 14, low: 12, close: 14 },
  ]);
  const result = [series('^HSI', [20,50]), series('^TASI.SR', [40])];
  fetchJson.mockResolvedValueOnce({ status: 200, body: { spark: { result } } })
    .mockResolvedValueOnce({ status: 200, body: { spark: { result: [] } } });
  expect(await read(fetchJson)).toMatchObject({ rows: [
    { id: 'hsi' }, { id: 'tasi', hourly: true, closes: [['2026-12-29',15],['2026-12-31',14]] },
  ] });
  expect(fetchJson.mock.calls.at(-1)?.[0]).toContain('interval=1h');
});

it('TASI 有原生日线时不额外下载小时线', async () => {
  const fetchJson = vi.fn().mockResolvedValueOnce({ status: 200, body: { spark: { result: [] } } })
    .mockResolvedValueOnce({ status: 200, body: { spark: { result: [series('^TASI.SR', [10,20])] } } });
  expect(await read(fetchJson)).toEqual({ rows: [{ id: 'tasi', closes: [['2025-12-31',10],['2026-02-04',20]] }] });
  expect(fetchJson).toHaveBeenCalledTimes(2);
});
