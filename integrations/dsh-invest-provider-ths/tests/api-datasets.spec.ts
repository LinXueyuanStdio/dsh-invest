import { expect, it, vi } from 'vitest';
import { ThsClient } from '../src/host/api-client.ts';
import { apiDatasets } from '../src/host/api-datasets.ts';

const providers = apiDatasets(new ThsClient(() => undefined, () => 'key'));
async function read(slug: string, params: Record<string, unknown>, data: unknown = { item: [] }) {
  const fetchJson = vi.fn(async (_url: string) => ({ status: 200, body: { code: 0, data } }));
  const d = providers.find(d => d.id === 'ths:api-' + slug)!;
  const result = await d.read({ params, signal: new AbortController().signal, port: { fetchJson } });
  return { result, url: new URL(fetchJson.mock.calls[0]![0]) };
}

it('keeps IPO subscription codes and issue IDs independent of traded tickers', async () => {
  const page = { item: [{ ticker: '600123', subscription_code: '730123', listing_date: null }] };
  expect((await read('ipo', { market: 'sh_sz', status: 'upcoming' }, page)).result).toEqual(page);
  expect((await read('hk-issue', { issue_code: '001' }, { issue_code: '001' })).url.searchParams.get('issue_code')).toBe('001');
  expect((await read('hk-applications', { page: 2 })).url.pathname).toBe('/api/hk-share/ipo/application-list');
  await expect(read('hk-ipo', { status: 'upcoming' })).rejects.toMatchObject({ code: 'bad-args' });
});

it('keeps batch groups distinct from omitted symbols and preserves nulls', async () => {
  const page = { item: [{ thscode: '600519.SH', timestamp: null, item: [] }] };
  expect((await read('balance-batch', { thscodes: '600519.SH,000001.SZ', period: 'annual' }, page)).result).toEqual(page);
  await expect(read('cash-flow', { thscode: '600519.SH', period: 'annual', start: 1, end: 2, limit: 2 })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('auction', { thscodes: '600519' })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('hot-history', { date: '2026-02-29' })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('ladder', {}, { count: 0 })).rejects.toMatchObject({ code: 'upstream-error' });
});

it('keeps fund NAVs separate from prices, preserves share classes and validates code modes', async () => {
  const payload = { item: [{ thscode: '000001.OF', nav: 1.003, date_ms: 1785462400000 }] };
  expect((await read('fund-nav', { thscode: '000001.OF', nav_type: 'unit' }, payload)).result).toEqual(payload);
  expect((await read('fund-snapshot', { thscode: '510300.SH,161725.SZ' })).url.searchParams.get('thscode')).toBe('510300.SH,161725.SZ');
  await expect(read('fund-returns', { thscode: '000001.OF', thscodes: '000001.OF' })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('fund-drawdowns', {})).rejects.toMatchObject({ code: 'bad-args' });
});

it('preserves QDII array results, manager IDs and opaque cursors', async () => {
  const data = [{ name: 'funds', total_limit: '110.00' }];
  expect((await read('qdii-list', { tab: '["all"]', buy: false }, data)).result).toEqual({ item: data });
  expect((await read('manager-performance', { manager_id: '001', range: 'year' })).url.searchParams.get('manager_id')).toBe('001');
  expect((await read('fund-news', { thscode: '510300.SH', offset: 'a+b/=' })).url.searchParams.get('offset')).toBe('a+b/=');
  await expect(read('qdii-summary', { tab: 'foo' })).rejects.toMatchObject({ code: 'bad-args' });
});
