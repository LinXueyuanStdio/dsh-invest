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

it('rejects truncated batch groups and missing detail identities', async () => {
  await expect(read('income-batch', { thscodes: '600519.SH', period: 'annual' },
    { item: [{ thscode: '600519.SH' }] })).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(read('options-contract', { thscode: 'IO2601-C-4000.CFE' }, {})).rejects.toMatchObject({ code: 'upstream-error' });
});

it('keeps contract expiration, continuous symbols and night trading dates intact', async () => {
  const thscode = 'IO2601-C-4000.CFE';
  const contract = { thscode, end_date: '2026-01-16', strike_price: 4000, option_type: 'C' };
  expect((await read('options-contract', { thscode }, contract)).result).toEqual(contract);
  const continuous = { item: [{ thscode: 'CU.L8' }] };
  expect((await read('futures-continuous', {}, continuous)).result).toEqual(continuous);
  const night = { date: '2026-01-06', item: [{ timestamp: Date.parse('2026-01-05T21:00:00+08:00'), price: null }] };
  expect((await read('futures-intraday', { thscode: 'CU2601.SHF', trade_date: '0' }, night)).result).toEqual(night);
  await expect(read('options-intraday', { thscode, trade_date: '2026-01-05' })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('options-daily', { thscode, time_period: 'minute_1' })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('futures-daily', { thscode: 'CU2601.SHF', start: 1 })).rejects.toMatchObject({ code: 'bad-args' });
});

it('checks futures variety and preserves broker sides, signed basis and warehouse units', async () => {
  const thscode = 'CU2601.SHF';
  const date = '2026-01-05';
  const positions = { position_item: [{ company_id: '001', long: 45, short: 13 }], average_item: [] };
  expect((await read('futures-contract-positions', { thscode, date, variety: 'CU' }, positions)).result).toEqual(positions);
  await expect(read('futures-contract-positions', { thscode, date, variety: 'AU' })).rejects.toMatchObject({ code: 'bad-args' });
  for (const varieties of ['au', 'AU,CU,AL,RB,AG,ZN']) {
    await expect(read('futures-company-positions', { date, varieties })).rejects.toMatchObject({ code: 'bad-args' });
  }
  const basis = { item: [{ date, basis: -15, spot_price: null }] };
  expect((await read('futures-basis-history', { thscode }, basis)).result).toEqual(basis);
  const receipts = { item: [{ date, amount: 50, equivalent_lots: 10 }] };
  expect((await read('futures-warehouse', { thscode, start_date: date, end_date: date }, receipts)).result).toEqual(receipts);
  await expect(read('futures-warehouse', { thscode, start_date: date, end_date: '2026-01-01' })).rejects.toMatchObject({ code: 'bad-args' });
});

it('preserves an explicitly unresolved code without relabelling the record', async () => {
  const data = { item: [{ thscode: null, timestamp: null, item: [] }] };
  expect((await read('income-batch', { thscodes: '600519.SH', period: 'annual' }, data)).result).toEqual(data);
});

it('preserves long flash cursors and rejects out-of-range or imprecise refresh inputs', async () => {
  const params = { tag_id: 21103, seq: '9223372036854775807', create_time_ms: 1785462400000 };
  const result = await read('flash-refresh', params, { items: [] });
  expect(result.url.searchParams.get('seq')).toBe(params.seq);
  await expect(read('flash-refresh', { ...params, seq: '9223372036854775808' })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(read('flash-refresh', { ...params, create_time_ms: params.create_time_ms + 1 })).rejects.toMatchObject({ code: 'bad-args' });
});

it('keeps current index groups distinct and accepts only declared categories', async () => {
  for (const tag of ['cn_concept', 'region', 'tszs', 'industry']) {
    const result = await read('indices', { tag });
    expect(result.url.searchParams.get('tag')).toBe(tag);
  }
  await expect(read('indices', { tag: 'unknown' })).rejects.toMatchObject({ code: 'bad-args' });
});
