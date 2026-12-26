import { expect, it, vi } from 'vitest';
import { describeVenue } from 'dsh-invest/testing';
import { ThsClient } from '../src/host/api-client.ts';
import { stockCode } from '../src/host/symbols.ts';
import { manifests } from '../src/host/catalog.ts';
import { apiDatasets } from '../src/host/api-datasets.ts';

const client = new ThsClient(() => undefined, () => 'key');
const venues = manifests(client);
for (const venue of venues) {
  for (const test of describeVenue(venue, { existing: [] })) it(venue.id + ' ' + test.name, test.run);
}

it('paginates and rejects rows from other markets', async () => {
  const row = { asset_type: 'a-share', exchange: 'SH', ticker: '600519', thscode: '600519.SH', name: 'A' };
  const fetchJson = vi.fn().mockResolvedValueOnce({ status: 200, body: { code: 0, data: { item: Array(1000).fill(row) } } })
    .mockResolvedValueOnce({ status: 200, body: { code: 0, data: { item: [
      { ...row, ticker: '600000', thscode: '600000.SH', end_date: '2020-03-01' },
      { ...row, ticker: '000001', thscode: '000001.SH' },
    ] } } });
  const list = await venues[0]!.facets.catalog!.list('stock', { fetchJson });
  expect(fetchJson.mock.calls[1]![0]).toContain('offset=1000');
  expect(list.map(row => row.ticker)).toEqual(['600519', '600000']);
  expect(list[1]!.status).toBe('delisted');
  expect(stockCode('920982')).toBe('920982.BJ');
  expect(stockCode('000001.SH')).toBeUndefined();
});

it('validates search and calendar parameters before sending a request', async () => {
  const fetchJson = vi.fn(async () => ({ status: 200, body: { code: 0, data: { item: [] } } }));
  const read = (id: string, params: Record<string, unknown>) => apiDatasets(client).find(d => d.id === 'ths:api-' + id)!
    .read({ params, port: { fetchJson }, signal: new AbortController().signal });
  await expect(read('search', { q: 'a', limit: 51 })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('trading-days', { date: '2025' })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('search', { q: '贵州' })).resolves.toEqual({ item: [] });
  expect(fetchJson).toHaveBeenCalledTimes(1);
});
